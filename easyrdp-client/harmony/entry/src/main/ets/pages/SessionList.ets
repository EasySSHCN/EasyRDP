/* M3 会话页（方案 §5）：活跃会话卡片（快照缩略图 + 名称 + 时长/帧率 + 继续/断开），
 * 断线卡片置灰 + 原因文案 + 重连（ARC 失败后的手动入口）；上限 4 提示。
 * Tab 角标数由 Index 读取同一 rt.list。 */

import { Rt, RtSession } from '../common/session-runtime';
import { Store } from '../common/profile-store';
import { t } from '../common/i18n';
import { tp } from '../common/pending';
import { promptAction } from '@kit.ArkUI';
import { curTokens, SEM_BAD, SEM_OK, SZ_PAGE_PAD , ThemeTokens} from '../common/design-tokens';

@Component
export struct SessionList {
  @Consume('nav') navStack: NavPathStack;
  @StorageLink('rt.list') rtList: RtSession[] = [];
  @StorageProp('i18n.rev') rev: number = 0;

  private tk(): ThemeTokens {
    return curTokens();
  }

  private fmtDur(rt: RtSession): string {
    if (rt.firstFrameAt <= 0) {
      return '';
    }
    const s = Math.floor((Date.now() - rt.firstFrameAt) / 1000);
    const m = Math.floor(s / 60);
    const h = Math.floor(m / 60);
    if (h > 0) {
      return `${h}:${m % 60 < 10 ? '0' : ''}${m % 60}:${s % 60 < 10 ? '0' : ''}${s % 60}`;
    }
    return `${m}:${s % 60 < 10 ? '0' : ''}${s % 60}`;
  }

  private resume(rt: RtSession): void {
    Rt.setActive(rt.key);
    this.navStack.pushPathByName('SessionCanvas', rt.key);
  }

  private disconnect(rt: RtSession): void {
    // 断开必须二次确认（§3 硬规则）
    promptAction.showDialog({
      title: t('mob.session.disconnect'),
      message: t('mob.session.confirmDisconnect'),
      buttons: [
        { text: t('mob.action.cancel'), color: this.tk().sub },
        { text: t('mob.dock.disconnect'), color: SEM_BAD }
      ]
    }).then((res: promptAction.ShowDialogSuccessResponse) => {
      if (res.index === 1) {
        Rt.disconnect(rt.key, 'session list');
        Rt.close(rt.key);
      }
    }).catch(() => {
    });
  }

  private disconnectAll(): void {
    promptAction.showDialog({
      title: t('mob.session.disconnectAll'),
      message: t('mob.session.confirmDisconnect'),
      buttons: [
        { text: t('mob.action.cancel'), color: this.tk().sub },
        { text: t('mob.dock.disconnect'), color: SEM_BAD }
      ]
    }).then((res: promptAction.ShowDialogSuccessResponse) => {
      if (res.index === 1) {
        Rt.closeAll();
      }
    }).catch(() => {
    });
  }

  build() {
    Column({ space: 10 }) {
      Row({ space: 8 }) {
        Text(t('mob.session.count.all', [`${this.rtList.length}`]))
          .fontSize(17)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.tk().txt)
          .layoutWeight(1)
        if (this.rtList.length > 0) {
          Text(t('mob.session.disconnectAll'))
            .fontSize(13)
            .fontColor(SEM_BAD)
            .padding({ left: 10, right: 10, top: 6, bottom: 6 })
            .onClick(() => this.disconnectAll())
        }
      }
      .width('100%')
      .padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 12 })

      if (this.rtList.length === 0) {
        Column({ space: 8 }) {
          Text('🗂️').fontSize(42)
          Text(t('mob.session.empty'))
            .fontSize(15)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.tk().txt)
          Text(t('mob.session.emptyHint'))
            .fontSize(13)
            .fontColor(this.tk().sub)
        }
        .width('100%')
        .padding({ top: 90 })
      } else {
        List({ space: 10 }) {
          ForEach(this.rtList, (rt: RtSession) => {
            ListItem() {
              this.sessionCard(rt)
            }
          }, (rt: RtSession) => `${rt.key}:${rt.phase}:${rt.fpsText}`)
        }
        .width('100%')
        .layoutWeight(1)
        .padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD })
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.tk().bg)
  }

  @Builder
  private sessionCard(rt: RtSession) {
    Column({ space: 10 }) {
      Row({ space: 10 }) {
        // 快照缩略图（最近帧）
        Stack({ alignContent: Alignment.Center }) {
          if (rt.frameUrl.length > 0) {
            Image(rt.frameUrl)
              .objectFit(ImageFit.Cover)
              .width(96)
              .height(54)
              .borderRadius(8)
          } else {
            Text('🖥️').fontSize(22)
              .width(96)
              .height(54)
              .borderRadius(8)
              .backgroundColor(this.tk().panel2)
              .textAlign(TextAlign.Center)
          }
        }
        Column({ space: 3 }) {
          Row({ space: 6 }) {
            Circle({ width: 8, height: 8 })
              .fill(rt.phase === 'active' ? SEM_OK
                : (rt.phase === 'error' || rt.phase === 'closed' ? SEM_BAD : this.tk().warn))
            Text(rt.name)
              .fontSize(15)
              .fontWeight(FontWeight.Medium)
              .fontColor(rt.phase === 'closed' || rt.phase === 'error'
                ? this.tk().sub : this.tk().txt)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .layoutWeight(1)
          }
          .width('100%')
          Text(`${rt.host}:${rt.port}`)
            .fontSize(12)
            .fontColor(this.tk().sub)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(rt.phase === 'active'
            ? `${this.fmtDur(rt)} · ${t('mob.fps.badge', [rt.fpsText])}`
            : (rt.arcText.length > 0 ? rt.arcText
              : (rt.errText.length > 0 ? rt.errText : '')))
            .fontSize(11)
            .fontColor(rt.phase === 'active' ? this.tk().acc
              : (rt.phase === 'error' || rt.phase === 'closed' ? SEM_BAD : this.tk().warn))
            .maxLines(2)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)
      }
      .width('100%')

      Row({ space: 10 }) {
        Button() {
          Text(t('mob.session.resume'))
            .fontSize(14)
            .maxFontSize(14)
            .minFontSize(12)
            .maxLines(1)
            .fontColor('#ffffff')
        }
        .layoutWeight(1)
        .height(40)
        .backgroundColor(this.tk().acc)
        .onClick(() => this.resume(rt))
        if (rt.phase === 'closed' || rt.phase === 'error') {
          Button() {
            Text(t('mob.session.reconnect'))
              .fontSize(14)
              .maxFontSize(14)
              .minFontSize(12)
              .maxLines(1)
              .fontColor(this.tk().txt)
          }
          .layoutWeight(1)
          .height(40)
          .backgroundColor(this.tk().panel2)
          .onClick(() => {
              // §7-4：重连走认证读（bioCreds 关闭时等价同步读）
              if (rt.connId.length === 0) {
                Rt.connect(rt.key, '', false);
                return;
              }
              Store.connPassAuthed(getContext(this), rt.connId, t('mob.bio.hint'))
                .then((pass: string | null) => {
                  if (pass === null) {
                    promptAction.showToast({ message: tp('mob.bio.denied'), duration: 2000 });
                    return;
                  }
                  Rt.connect(rt.key, pass, false);
                }).catch(() => {
                });
            })
        }
        Button() {
          Text(t('mob.session.disconnect'))
            .fontSize(14)
            .maxFontSize(14)
            .minFontSize(12)
            .maxLines(1)
            .fontColor(SEM_BAD)
        }
        .layoutWeight(1)
        .height(40)
        .backgroundColor(this.tk().panel2)
        .onClick(() => this.disconnect(rt))
      }
      .width('100%')
    }
    .width('100%')
    .padding(12)
    .borderRadius(14)
    .backgroundColor(this.tk().panel)
    .border({ width: 1, color: rt.phase === 'active' ? this.tk().line : this.tk().line })
  }
}

/* 剪贴板面板（方案 §6.6 抽屉）：手动双向（默认手动，设置可开自动）——
 * 读取远端（s:clip 会话缓存展示）/ 写入远端（编辑框直发 CLIPRDR）/
 * 发送本地文件（引擎 FileContents 通道 UI 入口，移动端对接点占位）/
 * 最近内容预览（可编辑）。 */

import { Rt, RtSession } from '../common/session-runtime';
import { t } from '../common/i18n';
import { promptAction } from '@kit.ArkUI';
import { curTokens , ThemeTokens} from '../common/design-tokens';

@Component
export struct ClipSheet {
  @StorageLink('rt.list') rtList: RtSession[] = [];
  @StorageLink('rt.active') activeKey: number = -1;
  private rt(): RtSession {
    const r = this.rtList.find((x: RtSession): boolean => x.key === this.activeKey);
    return r !== undefined ? r : new RtSession();
  }

  @State clipText: string = '';
  @State lastResult: string = '';

  private tk(): ThemeTokens {
    return curTokens();
  }

  private readRemote(): void {
    this.clipText = Rt.recentClipText();
    this.lastResult = this.clipText.length > 0 ? t('mob.clip.readDone') : t('mob.clip.empty');
  }

  private writeRemote(): void {
    if (Rt.sendTextDirect(this.rt(), this.clipText)) {
      this.lastResult = t('mob.clip.writeDone');
    }
  }

  private sendFile(): void {
    // 对接点：CLIPRDR FileContents 上行（引擎已支持），移动端 picker + 通道 UI 后续开放
    promptAction.showToast({ message: t('mob.clip.fileTodo'), duration: 3000 });
  }

  build() {
    Column({ space: 10 }) {
      Row({ space: 10 }) {
        Button() {
          Text(t('mob.clip.readRemote'))
            .fontSize(14)
            .maxFontSize(14)
            .minFontSize(12)
            .maxLines(1)
            .fontColor('#ffffff')
        }
        .layoutWeight(1)
        .height(44)
        .backgroundColor(this.tk().acc)
        .onClick(() => this.readRemote())
        Button() {
          Text(t('mob.clip.writeRemote'))
            .fontSize(14)
            .maxFontSize(14)
            .minFontSize(12)
            .maxLines(1)
            .fontColor(this.tk().txt)
        }
        .layoutWeight(1)
        .height(44)
        .backgroundColor(this.tk().panel2)
        .onClick(() => this.writeRemote())
      }
      .width('100%')

      Text(t('mob.clip.preview.ph'))
        .fontSize(12)
        .fontColor(this.tk().sub)
        .width('100%')
      TextArea({ text: this.clipText, placeholder: t('mob.clip.empty') })
        .height(96)
        .fontSize(13)
        .backgroundColor(this.tk().panel2)
        .fontColor(this.tk().txt)
        .width('100%')
        .onChange((v: string) => {
          this.clipText = v;
        })

      if (this.lastResult.length > 0) {
        Text(this.lastResult)
          .fontSize(12)
          .fontColor(this.tk().ok)
          .maxLines(2)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .width('100%')
      }

      Button() {
        Text(t('mob.clip.sendFiles'))
          .fontSize(14)
          .maxFontSize(14)
          .minFontSize(12)
          .maxLines(1)
          .fontColor(this.tk().txt)
      }
      .width('100%')
      .height(44)
      .backgroundColor(this.tk().panel2)
      .onClick(() => this.sendFile())
      Text(t('mob.clip.dirHint'))
        .fontSize(11)
        .fontColor(this.tk().sub)
        .width('100%')
        .maxLines(2)
    }
    .width('100%')
    .padding(12)
  }
}

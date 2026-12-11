/* 会话 Tab chips（方案 M4 顶部薄条下；Legacy sessionTabs 迁移）。
 * 显示全部运行时会话：状态点 + 名称 + × 关闭；点击切 activeKey。
 * 非活动会话继续收帧与 ARC（RtSession 表语义保持）。 */

import { Rt, RtSession } from '../common/session-runtime';
import { t } from '../common/i18n';
import { promptAction } from '@kit.ArkUI';
import { SEM_BAD, SEM_OK, SEM_WARN } from '../common/design-tokens';

@Component
export struct SessionChip {
  @StorageLink('rt.list') rtList: RtSession[] = [];
  @StorageLink('rt.active') activeKey: number = -1;

  /** R-复审 P1：chip 上的 × 是「断开」语义，必须遵守 §3 硬规则（断开二次确认）。
   *  此前一点即 Rt.close()——画布顶部 11px 小热区误触即杀掉整条会话（列表页/dock
   *  都有确认层，唯独此处没有）。 */
  private confirmClose(rt: RtSession): void {
    promptAction.showDialog({
      title: t('mob.session.disconnect'),
      message: t('mob.session.confirmDisconnect'),
      buttons: [
        { text: t('mob.action.cancel'), color: '#9ca3af' },
        { text: t('mob.dock.disconnect'), color: SEM_BAD }
      ]
    }).then((res: promptAction.ShowDialogSuccessResponse) => {
      if (res.index === 1) {
        Rt.close(rt.key);
      }
    }).catch(() => {
    });
  }

  private phaseColor(phase: string): string {
    if (phase === 'active') {
      return SEM_OK;
    }
    if (phase === 'connecting' || phase === 'reconnecting') {
      return SEM_WARN;
    }
    if (phase === 'error') {
      return SEM_BAD;
    }
    return '#6b7280';
  }

  build() {
    if (this.rtList.length > 0) {
      Scroll() {
        Row({ space: 6 }) {
          ForEach(this.rtList, (rt: RtSession) => {
            Row({ space: 4 }) {
              Circle({ width: 7, height: 7 }).fill(this.phaseColor(rt.phase))
              Text(rt.name)
                .fontSize(11)
                .fontColor(rt.key === this.activeKey ? '#ffffff' : '#cbd5e1')
                .maxLines(1)
              Text('×')
                .fontSize(13)
                .fontColor(rt.id > 0 ? '#fca5a5' : '#6b7280')
                .padding({ left: 2, right: 2 })
                .onClick(() => {
                  this.confirmClose(rt);
                })
            }
            .padding({ left: 8, right: 4, top: 4, bottom: 4 })
            .borderRadius(14)
            .backgroundColor(rt.key === this.activeKey ? '#166534' : '#1f2937')
            .border({ width: 1, color: rt.key === this.activeKey ? SEM_OK : '#374151' })
            .onClick(() => {
              if (this.activeKey !== rt.key) {
                Rt.setActive(rt.key);
              }
            })
          }, (rt: RtSession) => `${rt.key}:${rt.phase}:${rt.key === this.activeKey}`)
        }
      }
      .scrollable(ScrollDirection.Horizontal)
      .width('100%')
    }
  }
}

/** 会话 Tab 角标数（Index Tabs 用；活跃会话数） */
@Component
export struct SessionBadgeText {
  @StorageLink('rt.list') rtList: RtSession[] = [];

  build() {
    Stack({ alignContent: Alignment.TopEnd }) {
      Text(t('mob.tab.sessions'))
        .fontSize(11)
        .maxLines(1)
        .maxFontSize(11)
        .minFontSize(10)
      if (this.rtList.length > 0) {
        Text(`${this.rtList.length}`)
          .fontSize(9)
          .fontColor('#ffffff')
          .backgroundColor(SEM_BAD)
          .borderRadius(8)
          .padding({ left: 4, right: 4, top: 1, bottom: 1 })
          .translate({ x: 10, y: -6 })
      }
    }
  }
}

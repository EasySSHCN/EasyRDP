/* 工具 dock（方案 §6.1 七键）：⌨ 软键盘 / ⊞ 组合键 / 📋 剪贴板 / 👆 触控模式
 * / ⛶ 适应屏幕 / 📷 截图 / ⏻ 断开（确认）。
 * 无文字标签（§4.6① 天然免疫长度差异），长按图标弹名称气泡（hover 替代）。 */

import { Rt, RtSession } from '../common/session-runtime';
import { t } from '../common/i18n';
import { promptAction } from '@kit.ArkUI';
import { curTokens , ThemeTokens} from '../common/design-tokens';

@Component
export struct ToolDock {
  @StorageLink('rt.list') rtList: RtSession[] = [];
  @StorageLink('rt.active') activeKey: number = -1;
  private rt(): RtSession {
    const r = this.rtList.find((x: RtSession): boolean => x.key === this.activeKey);
    return r !== undefined ? r : new RtSession();
  }

  @Prop kbOn: boolean = false;
  @Prop drawerOn: boolean = false;
  @Prop sheetKind: string = '';   // '' | combo | clip
  onToggleKb: () => void = () => {
  };
  onOpenCombo: () => void = () => {
  };
  onOpenClip: () => void = () => {
  };
  onDisconnect: () => void = () => {
  };

  private tk(): ThemeTokens {
    return curTokens();
  }

  build() {
    Row({ space: 8 }) {
      // ⌨ 软键盘
      Text('⌨')
        .fontSize(18)
        .fontColor(this.kbOn ? '#ffffff' : this.tk().txt)
        .width(44)
        .height(44)
        .textAlign(TextAlign.Center)
        .borderRadius(10)
        .backgroundColor(this.kbOn ? this.tk().acc : this.tk().panel)
        .gesture(LongPressGesture().onAction(() => {
          promptAction.showToast({ message: t('mob.dock.kbd'), duration: 1500 });
        }))
        .onClick(() => this.onToggleKb())
      // ⊞ 组合键
      Text('⊞')
        .fontSize(18)
        .fontColor(this.sheetKind === 'combo' ? '#ffffff' : this.tk().txt)
        .width(44)
        .height(44)
        .textAlign(TextAlign.Center)
        .borderRadius(10)
        .backgroundColor(this.sheetKind === 'combo' ? this.tk().acc : this.tk().panel)
        .gesture(LongPressGesture().onAction(() => {
          promptAction.showToast({ message: t('mob.dock.combo'), duration: 1500 });
        }))
        .onClick(() => this.onOpenCombo())
      // 📋 剪贴板
      Text('📋')
        .fontSize(17)
        .fontColor(this.tk().txt)
        .width(44)
        .height(44)
        .textAlign(TextAlign.Center)
        .borderRadius(10)
        .backgroundColor(this.sheetKind === 'clip' ? this.tk().acc : this.tk().panel)
        .gesture(LongPressGesture().onAction(() => {
          promptAction.showToast({ message: t('mob.dock.clip'), duration: 1500 });
        }))
        .onClick(() => this.onOpenClip())
      // 👆 触控模式（直接/触控板切换）
      Text(Rt.pointerMode ? '🖱️' : '👆')
        .fontSize(17)
        .fontColor(Rt.pointerMode ? '#ffffff' : this.tk().txt)
        .width(44)
        .height(44)
        .textAlign(TextAlign.Center)
        .borderRadius(10)
        .backgroundColor(Rt.pointerMode ? this.tk().acc : this.tk().panel)
        .gesture(LongPressGesture().onAction(() => {
          promptAction.showToast({
            message: Rt.pointerMode ? t('mob.touch.trackpad') : t('mob.touch.direct'),
            duration: 1500
          });
        }))
        .onClick(() => {
          Rt.pointerMode = !Rt.pointerMode;
          promptAction.showToast({
            message: Rt.pointerMode ? t('mob.touch.trackpad') : t('mob.touch.direct'),
            duration: 1200
          });
        })
      // ⛶ 适应屏幕
      Text('⛶')
        .fontSize(18)
        .fontColor(this.rt().zoomed ? '#ffffff' : this.tk().txt)
        .width(44)
        .height(44)
        .textAlign(TextAlign.Center)
        .borderRadius(10)
        .backgroundColor(this.rt().zoomed ? this.tk().acc : this.tk().panel)
        .gesture(LongPressGesture().onAction(() => {
          promptAction.showToast({ message: t('mob.dock.fit'), duration: 1500 });
        }))
        .onClick(() => Rt.resetView(this.rt()))
      // 📷 截图
      Text('📷')
        .fontSize(17)
        .fontColor(this.tk().txt)
        .width(44)
        .height(44)
        .textAlign(TextAlign.Center)
        .borderRadius(10)
        .backgroundColor(this.tk().panel)
        .gesture(LongPressGesture().onAction(() => {
          promptAction.showToast({ message: t('mob.dock.screenshot'), duration: 1500 });
        }))
        .onClick(() => {
          const p = Rt.snapshot(this.rt());
          if (p.length > 0) {
            promptAction.showToast({ message: t('mob.shot.saved', [p]), duration: 2500 });
          }
        })
      // ⏻ 断开（确认由 SessionCanvas 二次确认层处理）
      Text('⏻')
        .fontSize(18)
        .fontColor('#ffffff')
        .width(44)
        .height(44)
        .textAlign(TextAlign.Center)
        .borderRadius(10)
        .backgroundColor('#b91c1c')
        .gesture(LongPressGesture().onAction(() => {
          promptAction.showToast({ message: t('mob.dock.disconnect'), duration: 1500 });
        }))
        .onClick(() => this.onDisconnect())
    }
    .padding({ left: 10, right: 10, top: 6, bottom: 6 })
    .borderRadius(16)
    .backgroundColor('rgba(0,0,0,0.55)')
    .alignItems(VerticalAlign.Center)
  }
}

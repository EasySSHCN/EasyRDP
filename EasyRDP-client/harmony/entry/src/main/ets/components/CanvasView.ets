/* 画布组件（方案 §6：canvasLandscape/canvasPortrait 合并）。
 *
 * - 帧层 = 双层节点（内层 scale 绕中心 → 外层 translate），触点逆映射在
 *   Rt.mapToRemote（Legacy P4.5 已验证模型，原样保留）；
 * - onTouch 只挂帧层 Stack——工具条/dock 为兄弟节点，命中不进帧层链
 *   （Legacy P5 实测结论：父 Stack 挂 onTouch 会导致子按钮双发射）；
 * - 手势集全量走 Rt.handleTouch（单击/双击/长按右键/拖动/双指滚动/捏合 0.5~4x
 *   /双指平移/边缘右滑呼出/三指 SAS/触控板模式）；
 * - 横竖屏由 fill 参数控制：竖屏 letterbox 居中 16:9 圆角；横屏铺满无圆角。
 * - 底色恒黑（--rdp-stage 语义，不随主题翻转）；
 * - 会话定位走 AppStorage rt.active/rt.list（chips 切换驱动全组件刷新）。
 */

import { Rt, RtSession } from '../common/session-runtime';
import { Store } from '../common/profile-store';
import { t } from '../common/i18n';
import { SEM_WARN, RDP_STAGE } from '../common/design-tokens';

@Component
export struct CanvasView {
  @StorageLink('rt.list') rtList: RtSession[] = [];
  @StorageLink('rt.active') activeKey: number = -1;
  fill: boolean = false;          // true=横屏铺满；false=竖屏 letterbox
  @StorageProp('store.rev') storeRev: number = 0;
  // R-真机修复 P1（绘制定位确定性）：画布尺寸状态化消费——onAreaChange 晚于组件
  // 首建时，尺寸就绪即驱动 frameRect 分支重定位（此前 fr() 读 Rt 普通字段无 UI
  // 依赖，首建回退分支后永不更新 = 绘制停留在旧渲染位置）
  @StorageLink('canvas.w') canvasW: number = 0;
  @StorageLink('canvas.h') canvasH: number = 0;

  private rt(): RtSession {
    const r = this.rtList.find((x: RtSession): boolean => x.key === this.activeKey);
    return r !== undefined ? r : new RtSession();
  }

  /** 画面显示区（R-真机修复 P1 映射对齐）：与 mapToRemote 共用 Rt.frameRect 单一来源 */
  private fr(): number[] {
    return Rt.frameRect(this.rt());
  }

  build() {
    Stack({ alignContent: Alignment.Center }) {
      Stack({ alignContent: Alignment.Bottom }) {
        // 视图变换双层：内层 scale → 外层 translate（应用顺序固定）
        Stack({ alignContent: Alignment.Center }) {
          Stack({ alignContent: Alignment.Center }) {
            if (this.rt().frameUrl.length > 0) {
              // R-真机修复 P1（映射对齐·单一来源）：画面绘制 frameRect 显式定位/尺寸；
              // this.canvasW/canvasH（@StorageLink）出现在 build 表达式中 = 确定性重绘锚
              Image(this.rt().frameUrl)
                .objectFit(ImageFit.Contain)
                .width(this.canvasW > 0 && this.canvasH > 0 ? this.fr()[3] : '100%')
                .height(this.canvasW > 0 && this.canvasH > 0 ? this.fr()[4] : '100%')
                .position({
                  x: this.canvasW > 0 && this.canvasH > 0 ? this.fr()[0] : 0,
                  y: this.canvasW > 0 && this.canvasH > 0 ? this.fr()[1] : 0
                })
            } else {
              Column({ space: 8 }) {
                Text(this.rt().phase === 'connecting' ? '🟡 …'
                  : (this.rt().phase === 'reconnecting' ? `🟡 ${this.rt().arcText}` : '🖥️'))
                  .fontSize(14)
                  .fontColor('#6b7280')
                if (this.rt().phase === 'idle') {
                  Text(t('mob.err.disconnected'))
                    .fontSize(11)
                    .fontColor('#4b5563')
                }
              }
            }
          }
          .width('100%')
          .height('100%')
          .scale({ x: this.rt().vscale, y: this.rt().vscale })
        }
        .width('100%')
        .height('100%')
        .translate({ x: this.rt().vOffsetX, y: this.rt().vOffsetY })
        // R-真机排查：onTouch 原挂 translate 层，坐标基准与 onAreaChange（外层）存在
        // 跨层假设；移到同一组件上，保证 ev 坐标与 canvasW/H 严格同源同基准
      }
      .width('100%')
      .height('100%')
      .onTouch((ev: TouchEvent) => {
        const rt = this.rt();
        if (rt.id > 0) {
          Rt.handleTouch(rt, ev);
        }
      })
      .onAreaChange((_o: Area, n: Area) => {
        Rt.setCanvasSize(typeof n.width === 'number' ? n.width : 0,
          typeof n.height === 'number' ? n.height : 0);
        // R-真机排查：画布尺寸就绪打点（frameRect 绘制/映射共用参数即定）
        const f = Rt.frameRect(this.rt());
        Rt.log(`canvas-view onAreaChange ${typeof n.width === 'number' ? n.width : 0}x` +
          `${typeof n.height === 'number' ? n.height : 0}` +
          ` fr=(ox=${f[0].toFixed(1)},oy=${f[1].toFixed(1)},dw=${f[3].toFixed(1)},dh=${f[4].toFixed(1)})`);
      })
    }
    .width(this.fill ? '100%' : '96%')
    .height(this.fill ? '100%' : undefined)
    .aspectRatio(this.fill ? undefined : 16 / 9)
    .layoutWeight(this.fill ? 1 : 0)
    .backgroundColor(RDP_STAGE)
    .borderRadius(this.fill ? 0 : 8)
    .clip(true)
  }
}

/** 顶部薄条 fps 角标（设置可关；方案 §6.1） */
@Component
export struct FpsBadge {
  @StorageLink('rt.list') rtList: RtSession[] = [];
  @StorageLink('rt.active') activeKey: number = -1;
  @StorageProp('store.rev') storeRev: number = 0;

  build() {
    // R-复审 P1：真正消费 settings.fpsBadge —— 此前该开关只写 preferences 无人读取，
    // 「会话 → 帧率角标」开关点了没反应（角标恒显）。storeRev 依赖保证切换后即时刷新。
    if (Store.settings.fpsBadge && this.rt().phase === 'active'
      && this.rt().fpsText.length > 0 && this.rt().fpsText !== '-') {
      Text(t('mob.fps.badge', [this.rt().fpsText]))
        .fontSize(10)
        .fontColor(SEM_WARN)
        .padding({ left: 6, right: 6, top: 2, bottom: 2 })
        .borderRadius(6)
        .backgroundColor('rgba(0,0,0,0.45)')
    }
  }

  private rt(): RtSession {
    const r = this.rtList.find((x: RtSession): boolean => x.key === this.activeKey);
    return r !== undefined ? r : new RtSession();
  }
}

/* M4 会话画布（方案 §6，全屏沉浸层覆盖 Tab）：
 * - 顶部薄条：⤓ 退回会话页（会话保活）/ 会话名 / fps 角标 / ⋯ 会话信息；
 *   薄条与 dock 3s 无操作自动隐藏，点画布空白处唤出；
 * - 底部 ToolDock 七键；软键盘增强条（KbdBar）按需展开；
 * - 工具抽屉：dock / 边缘右滑（左缘 24dp 内）呼出，含组合键/剪贴板面板；
 * - 系统返回（onBackPressed §3 规则）：抽屉开 → 关抽屉；否则退会话列表
 *   （不杀会话）；断开必须二次确认；
 * - 手势全集在 CanvasView + Rt.handleTouch（直接/触控板双模式）；
 * - 多会话 chips（SessionChip）切 rt.active，画布/薄条/dock 全部跟随刷新。 */

import { Rt, RtSession } from '../common/session-runtime';
import { Store } from '../common/profile-store';
import { t } from '../common/i18n';
import { tp } from '../common/pending';
import { bytesText } from '../common/fmt';
import { promptAction } from '@kit.ArkUI';
import { curTokens, SEM_BAD, SZ_PAGE_PAD , ThemeTokens} from '../common/design-tokens';
import { CanvasView, FpsBadge } from '../components/CanvasView';
import { SessionChip } from '../components/SessionChip';
import { ToolDock } from '../components/ToolDock';
import { KbdBar } from '../components/KbdBar';
import { ComboSheet } from '../components/ComboSheet';
import { ClipSheet } from '../components/ClipSheet';

@Component
export struct SessionCanvas {
  @Consume('nav') navStack: NavPathStack;
  @StorageLink('rt.list') rtList: RtSession[] = [];
  @StorageLink('rt.active') activeKey: number = -1;
  @StorageProp('store.rev') storeRev: number = 0;
  @State chromeOn: boolean = true;   // 薄条+dock 可见
  @State kbOn: boolean = false;
  // 抽屉/断开确认走 AppStorage（Index NavDestination onBackPressed 回调读取消费）
  @StorageLink('canvas.drawer') drawerOn: number = 0;
  @StorageLink('canvas.confirm') confirmOff: number = 0;
  @State sheetKind: string = '';     // '' | combo | clip
  @State infoOpen: boolean = false;
  // 方案 §6.3：触控板模式下跟随指针的可视层（1.5s 淡出）
  @State ptrAlpha: number = 0;
  @State ptrX: number = 0;
  @State ptrY: number = 0;
  private hideTimer: number = -1;
  private ptrTimer: number = -1;

  private tk(): ThemeTokens {
    return curTokens();
  }

  /** 指针可视层刷新（120ms 轮询：pointerMode/指针位置/活跃时刻均为 Rt 普通字段） */
  private tickPointer(): void {
    const rt = this.rt();
    const pos = Rt.pointerScreen(rt);
    if (pos[2] === 0) {
      if (this.ptrAlpha !== 0) {
        this.ptrAlpha = 0;
      }
      return;
    }
    this.ptrX = pos[0];
    this.ptrY = pos[1];
    const age = Date.now() - Rt.ptrLastTs;
    let a = 0;
    if (age <= 1000) {
      a = 1;
    } else if (age < 1500) {
      a = (1500 - age) / 500;
    }
    if (Math.abs(a - this.ptrAlpha) > 0.02) {
      this.ptrAlpha = a;
    }
  }


  private rt(): RtSession {
    const r = this.rtList.find((x: RtSession): boolean => x.key === this.activeKey);
    return r !== undefined ? r : new RtSession();
  }

  aboutToAppear(): void {
    const p = this.navStack.getParamByName('SessionCanvas') as number | number[] | undefined;
    const k = Array.isArray(p) ? p[0] : p;
    const key = typeof k === 'number' ? k : parseInt(`${k ?? -1}`);
    if (Number.isFinite(key) && key > 0) {
      Rt.setActive(key);
    }
    // 边缘右滑呼出抽屉（§6.2 新增手势的 UI 承接）
    Rt.onEdgeSwipe = () => {
      this.drawerOn = 1;
      this.chromeOn = true;
    };
    Rt.onCanvasTap = () => {
      // 点画布空白处唤出/隐藏 chrome（3s 自动隐藏）
      this.chromeOn = !this.chromeOn;
      if (this.chromeOn) {
        this.armHide();
      }
    };
    this.armHide();
    // 方案 §6.3：指针可视层轮询（触控板模式才绘制，其余模式 alpha 恒 0）
    this.ptrTimer = setInterval(() => this.tickPointer(), 120);
  }

  aboutToDisappear(): void {
    if (this.hideTimer >= 0) {
      clearTimeout(this.hideTimer);
      this.hideTimer = -1;
    }
    if (this.ptrTimer >= 0) {
      clearInterval(this.ptrTimer);
      this.ptrTimer = -1;
    }
    Rt.onEdgeSwipe = null;
    Rt.onCanvasTap = null;
  }


  private armHide(): void {
    if (this.hideTimer >= 0) {
      clearTimeout(this.hideTimer);
    }
    this.hideTimer = setTimeout(() => {
      this.chromeOn = false;
    }, 3000);
  }

  private backToList(): void {
    // 退回会话列表：会话保活（不断开）
    this.navStack.pop();
  }

  private openDrawer(kind: string): void {
    this.sheetKind = kind;
    this.drawerOn = 1;
    this.armHide();
  }

  private doDisconnect(): void {
    Rt.disconnect(this.activeKey, 'canvas confirm');
    Rt.close(this.activeKey);
    this.confirmOff = 0;
    this.navStack.pop();
  }

  build() {
    Stack() {
      // 沉浸画布层（恒黑底）
      Column() {
        CanvasView({ fill: true })
      }
      .width('100%')
      .height('100%')
      .backgroundColor('#000000')

      // 方案 §6.3 指针可视层：触控板模式显示跟随指针（1.5s 淡出，不拦截触摸）
      if (this.ptrAlpha > 0.02) {
        Stack() {
          Circle({ width: 20, height: 20 })
            .fill('rgba(255,255,255,0.92)')
            .border({ width: 2, color: 'rgba(0,0,0,0.5)' })
        }
        .width(20)
        .height(20)
        .position({ x: this.ptrX - 10, y: this.ptrY - 10 })
        .opacity(this.ptrAlpha)
        .hitTestBehavior(HitTestMode.None)
      }

      // 顶部薄条
      if (this.chromeOn) {
        Column({ space: 4 }) {
          Row({ space: 8 }) {
            Text('⤓')
              .fontSize(18)
              .fontColor('#ffffff')
              .width(36)
              .height(36)
              .textAlign(TextAlign.Center)
              .onClick(() => this.backToList())
            Text(this.rt().name)
              .fontSize(14)
              .fontWeight(FontWeight.Medium)
              .fontColor('#ffffff')
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .layoutWeight(1)
            FpsBadge()
            Text('⋯')
              .fontSize(16)
              .fontColor('#ffffff')
              .width(36)
              .height(36)
              .textAlign(TextAlign.Center)
              .onClick(() => {
                this.infoOpen = !this.infoOpen;
              })
          }
          .width('100%')
          .padding({ left: 6, right: 6 })
          .backgroundColor('rgba(0,0,0,0.45)')

          // 会话信息展开层
          if (this.infoOpen) {
            Column({ space: 4 }) {
              this.infoRow(t('mob.canvas.infoRes'), this.rt().resInfoText)
              this.infoRow(t('mob.canvas.infoStats'), this.rt().engineStats)
              // 方案 §7-6：会话信息页显示累计流量估计（帧字节统计口径，见 RtSession.upBytes）
              Text(tp('mob.cell.traffic', [bytesText(this.rt().upBytes)]))
                .fontSize(11)
                .fontColor('#9ca3af')
                .width('100%')
              if (this.rt().arcText.length > 0) {
                this.infoRow('ARC', this.rt().arcText)
              }
              if (this.rt().errText.length > 0) {
                this.infoRow(t('mob.progress.failed'), this.rt().errText)
              }
              Row({ space: 10 }) {
                if (this.rt().phase === 'closed' || this.rt().phase === 'error') {
                  Button(t('mob.session.reconnect'))
                    .height(34)
                    .fontSize(12)
                    .backgroundColor(this.tk().acc)
                    .onClick(() => {
                      // §7-4：重连同样走认证读（bioCreds 关闭时等价同步读；开启时单次校验）
                      const connId = this.rt().connId;
                      if (connId.length === 0) {
                        Rt.connect(this.activeKey, '', false);
                        return;
                      }
                      Store.connPassAuthed(getContext(this), connId, t('mob.bio.hint'))
                        .then((pass: string | null) => {
                          if (pass === null) {
                            promptAction.showToast({ message: tp('mob.bio.denied'), duration: 2000 });
                            return;
                          }
                          Rt.connect(this.activeKey, pass, false);
                        }).catch(() => {
                        });
                    })
                }
                Button(t('mob.session.disconnect'))
                  .height(34)
                  .fontSize(12)
                  .backgroundColor(SEM_BAD)
                  .onClick(() => {
                    this.confirmOff = 1;
                  })
              }
            }
            .width('100%')
            .padding(10)
            .backgroundColor('rgba(0,0,0,0.6)')
          }

          // 会话 chips（多会话并行切换，Legacy sessionTabs 语义）
          SessionChip()
        }
        .width('100%')
      }

      // 底部：软键盘条 + dock
      if (this.chromeOn) {
        Column({ space: 6 }) {
          if (this.kbOn) {
            KbdBar()
              .margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD })
          }
          Row() {
            ToolDock({
              kbOn: this.kbOn,
              sheetKind: this.sheetKind,
              onToggleKb: (): void => {
                this.kbOn = !this.kbOn;
                this.armHide();
              },
              onOpenCombo: (): void => this.openDrawer('combo'),
              onOpenClip: (): void => this.openDrawer('clip'),
              onDisconnect: (): void => {
                this.confirmOff = 1;
              }
            })
          }
          .width('100%')
          .justifyContent(FlexAlign.Center)
        }
        .width('100%')
        .padding({ left: 8, right: 8, bottom: 10 })
      }

      // 工具抽屉（边缘右滑/dock 呼出）
      if (this.drawerOn === 1) {
        Row() {
          Blank()
            .layoutWeight(1)
            .onClick(() => {
              this.drawerOn = 0;
            })
          Column() {
            Row({ space: 8 }) {
              Text(t('mob.drawer.title'))
                .fontSize(15)
                .fontWeight(FontWeight.Medium)
                .fontColor(this.tk().txt)
                .layoutWeight(1)
              Text('✕')
                .fontSize(14)
                .fontColor(this.tk().sub)
                .width(32)
                .height(32)
                .textAlign(TextAlign.Center)
                .onClick(() => {
                  this.drawerOn = 0;
                })
            }
            .width('100%')
            if (this.sheetKind === 'combo') {
              ComboSheet()
            } else {
              ClipSheet()
            }
          }
          .width('86%')
          .height('100%')
          .backgroundColor(this.tk().panel)
          .padding({ top: 12 })
        }
        .width('100%')
        .height('100%')
        .backgroundColor('rgba(0,0,0,0.35)')
      }

      // 断开二次确认
      if (this.confirmOff === 1) {
        Column({ space: 14 }) {
          Text(t('mob.session.confirmDisconnect'))
            .fontSize(15)
            .fontColor(this.tk().txt)
            .textAlign(TextAlign.Center)
          Row({ space: 12 }) {
            Button(t('mob.action.cancel'))
              .layoutWeight(1)
              .height(44)
              .fontSize(14)
              .backgroundColor(this.tk().panel2)
              .fontColor(this.tk().txt)
              .onClick(() => {
                this.confirmOff = 0;
              })
            Button(t('mob.dock.disconnect'))
              .layoutWeight(1)
              .height(44)
              .fontSize(14)
              .backgroundColor(SEM_BAD)
              .onClick(() => this.doDisconnect())
          }
          .width('100%')
        }
        .width('80%')
        .padding(16)
        .borderRadius(14)
        .backgroundColor(this.tk().panel)
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor('#000000')
  }

  @Builder
  private infoRow(label: string, value: string) {
    if (value.length > 0) {
      Row({ space: 8 }) {
        Text(label)
          .fontSize(11)
          .fontColor('#9ca3af')
          .width(72)
        Text(value)
          .fontSize(11)
          .fontColor('#e5e7eb')
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1)
      }
      .width('100%')
    }
  }
}

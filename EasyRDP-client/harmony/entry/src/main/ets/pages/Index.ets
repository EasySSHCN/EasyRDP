/* 应用根（方案 §3 信息架构）：Navigation 栈 + 底部 4 Tab。
 * Tab：连接 ConnectHome / 会话 SessionList（角标）/ 工具 ToolsHome / 我的 ProfileHome。
 * NavDestination 子页：ConnectForm / ConnectProgress / SessionCanvas（全屏沉浸，
 * 覆盖 Tab）/ TemplatesPage / TransferPage / FeedbackPage / 设置子页集合。
 * 初始化链：Store.init（profile 数据 + 主题设置）→ I18n.init（语言，权威源 settings.lang）
 * → Rt.attach（引擎运行时）→ AppStorage 主题广播。
 *
 * 方案 §7-4 启动闸门：bioStart 开启时先渲染解锁层，未通过不进主界面（Tabs 不构建）。
 * 方案 §4.4 Tab 安全区：底部 Tab 高 56 + 手势条避免区（window.getWindowAvoidArea）。
 * 方案 §7-3 通知动作：EntryAbility 收到通知按钮 want（parameters['easyrdp.action']）
 * → AppStorage('rt.pendingAction') → 本页消费（回会话 / 断开全部）。
 */

import { common, ConfigurationConstant } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { I18n, t } from '../common/i18n';
import { Store } from '../common/profile-store';
import { Rt, RtSession } from '../common/session-runtime';
import { curTokens, SZ_TAB_ICON , ThemeTokens} from '../common/design-tokens';
import { setAssetAuthGate } from '../common/securestore';
import { BgTask } from '../common/bgtask';
import { ConnectHome } from './ConnectHome';
import { SessionList } from './SessionList';
import { ToolsHome } from './ToolsHome';
import { ProfileHome } from './ProfileHome';
import { ConnectForm } from './ConnectForm';
import { ConnectProgress } from './ConnectProgress';
import { SessionCanvas } from './SessionCanvas';
import { TemplatesPage } from './TemplatesPage';
import { TransferPage } from './TransferPage';
import { FeedbackPage } from './FeedbackPage';
import { SettingsAppearance, SettingsLanguage, SettingsCombo, SettingsGateway,
  SettingsFingerprint, SettingsBio, SettingsSession, SettingsUpdate, SettingsAdvanced,
  SettingsAbout } from './SettingsPages';

const TAG: string = 'index';

@Entry
@Component
struct Index {
  @Provide('nav') navStack: NavPathStack = new NavPathStack();
  @StorageLink('tab.idx') @Watch('onTabReq') tabIdx: number = 0;
  @StorageProp('i18n.rev') rev: number = 0;
  @StorageProp('rt.list') rtList: RtSession[] = [];
  // R-评审 P1-9：观测 store.rev —— 主题/强调色经 Store.updateSettings→bump 广播时，
  // 根页 tk()=curTokens() 随重算，Tab 栏与 Navigation 背景即时刷新（子页各自已观测）。
  @StorageProp('store.rev') storeRev: number = 0;
  // 方案 §7-3：通知动作（回会话 / 断开全部）经 AppStorage 转入 UI 线程消费
  @StorageProp('rt.pendingAction') @Watch('onNotifyAction') pendingAction: string = '';
  // 方案 §7-5：系统分享/打开方式（EntryAbility 复制到沙箱后置 share.rev）→ 跳导入向导
  @StorageProp('share.rev') @Watch('onShareIn') shareRev: number = 0;
  // 方案 §7-4：启动闸门状态（bioStart 开且未通过 → true，Tabs 不构建）
  @State lockOn: boolean = false;
  @State lockBusy: boolean = false;
  // 方案 §4.4：底部手势条避免区高度（vp；0 = 无手势条/查询失败）
  @State tabSafe: number = 0;

  onTabReq(): void {
    // tab.idx 被 ConnectHome ⚙ 等外部写入时同步 Tabs index（onChange 循环安全）
  }

  /** 通知动作消费：断开全部 → 关会话 + 撤常驻（回会话动作只需把 Tab 切到会话页） */
  onNotifyAction(): void {
    if (this.pendingAction === 'disconnectAll') {
      Rt.closeAll();
      BgTask.stop();
      this.tabIdx = 1;
      hilog.info(0, TAG, 'notify action: disconnectAll');
    } else if (this.pendingAction === 'sessions') {
      this.tabIdx = 1;
      hilog.info(0, TAG, 'notify action: back to sessions');
    }
    if (this.pendingAction.length > 0) {
      AppStorage.setOrCreate('rt.pendingAction', '');
    }
  }

  /** 方案 §7-5：分享/打开方式到达 → 进导入向导（TransferPage 读 share.file 预填） */
  onShareIn(): void {
    if (this.shareRev <= 0) {
      return;
    }
    if (this.lockOn) {
      // 启动闸门未通过前不跳转（分享内容已在沙箱，解锁后重进导入页）
      return;
    }
    this.navStack.pushPathByName('TransferPage', '');
    hilog.info(0, TAG, 'share import requested, rev=%{public}d', this.shareRev);
  }

  aboutToAppear(): void {
    const ctx = getContext(this);
    // R-真机修复 P1（持久化读回断裂）：Store.init 先行加载 settings.v1，语言单一
    // 权威源 = settings.lang 传入 I18n.init（ui.lang 键降级为旧装兼容回退）
    Store.init(ctx);
    I18n.init(ctx, Store.settings.lang);
    Rt.attach(ctx);
    // 方案 §7-3：常驻任务/通知需要 UIAbilityContext
    BgTask.attach(ctx);
    // 方案 §7-4：生物识别锁第二档 → Asset AUTH_TYPE 随设置切换（ANY/NONE）
    setAssetAuthGate(Store.settings.bioCreds);
    // 方案 §7-4 第一档：启动闸门（开启即进入锁定态，通过后才构建 Tabs）
    this.lockOn = Store.settings.bioStart;
    if (this.lockOn) {
      this.tryUnlock();
    }
    // 主题设置 → AppStorage 广播（design-tokens curTokens 读 ui.theme/ui.accent）
    AppStorage.setOrCreate('ui.theme', Store.settings.theme);
    AppStorage.setOrCreate('ui.accent', Store.settings.accent);
    // 系统深浅色探测（跟随系统档）：UIAbilityContext.config.colorMode
    try {
      const cfg = (ctx as common.UIAbilityContext).config;
      const dark = cfg !== undefined && cfg.colorMode === ConfigurationConstant.ColorMode.COLOR_MODE_DARK;
      AppStorage.setOrCreate('ui.sysDark', dark ? '1' : '0');
    } catch (e) {
      AppStorage.setOrCreate('ui.sysDark', '1');
    }
    this.measureTabSafe();
  }

  /** 方案 §4.4：底部 Tab 需让出手势条导航条区域（TYPE_NAVIGATION_INDICATOR 高度） */
  private measureTabSafe(): void {
    try {
      window.getLastWindow(getContext(this)).then((win: window.Window) => {
        const update = (): void => {
          try {
            const area: window.AvoidArea =
              win.getWindowAvoidArea(window.AvoidAreaType.TYPE_NAVIGATION_INDICATOR);
            const vp = px2vp(area.bottomRect.height);
            this.tabSafe = vp > 0 ? vp : 0;
            AppStorage.setOrCreate('ui.tabSafe', this.tabSafe);
          } catch (e) {
            this.tabSafe = 0;
          }
        };
        update();
        // 旋转/手势条显示隐藏时重算（avoidAreaChange）
        try {
          win.on('avoidAreaChange', () => update());
        } catch (e) {
        }
      }).catch(() => {
      });
    } catch (e) {
    }
  }

  /** 启动闸门：生物识别/锁屏密码校验，通过即解锁；失败可重试 */
  private tryUnlock(): void {
    if (this.lockBusy) {
      return;
    }
    this.lockBusy = true;
    Store.bioGate(t('mob.bio.title')).then((ok: boolean) => {
      this.lockBusy = false;
      if (ok) {
        this.lockOn = false;
      }
    }).catch(() => {
      this.lockBusy = false;
    });
  }

  private tk(): ThemeTokens {
    return curTokens();
  }

  @Builder
  private gateBody() {
    Column({ space: 16 }) {
      Blank()
      Text('🔒').fontSize(44)
      Text(t('mob.bio.title'))
        .fontSize(17)
        .fontWeight(FontWeight.Bold)
        .fontColor(this.tk().txt)
      Text(t('mob.bio.hint'))
        .fontSize(13)
        .fontColor(this.tk().sub)
        .textAlign(TextAlign.Center)
        .padding({ left: 32, right: 32 })
      Button(this.lockBusy ? '…' : t('mob.action.confirm'))
        .width(200)
        .height(46)
        .fontSize(15)
        .backgroundColor(this.tk().acc)
        .onClick(() => this.tryUnlock())
      Blank()
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.tk().bg)
  }

  @Builder
  tabItem(idx: number, icon: string, label: string) {
    Column({ space: 2 }) {
      Stack({ alignContent: Alignment.TopEnd }) {
        // 方案 §4.4/§4.7：Tab 图标 24（原 20 偏小，与桌面标题栏 24 网格一致）
        Text(icon).fontSize(SZ_TAB_ICON).fontColor(this.tabIdx === idx ? this.tk().acc : this.tk().sub)
        if (idx === 1 && this.rtList.length > 0) {
          Text(`${this.rtList.length}`)
            .fontSize(9)
            .fontColor('#ffffff')
            .backgroundColor(this.tk().bad)
            .borderRadius(8)
            .padding({ left: 4, right: 4 })
            .translate({ x: 8, y: -4 })
        }
      }
      Text(label)
        .fontSize(11)
        .fontWeight(FontWeight.Medium)
        .fontColor(this.tabIdx === idx ? this.tk().acc : this.tk().sub)
        .maxLines(1)
        .maxFontSize(11)
        .minFontSize(10)
    }
    .width('100%')
    .height(52)
    .justifyContent(FlexAlign.Center)
  }

  @Builder
  pageMap(name: string) {
    if (name === 'ConnectForm') {
      NavDestination() {
        ConnectForm()
      }.hideTitleBar(true)
    } else if (name === 'ConnectProgress') {
      NavDestination() {
        ConnectProgress()
      }.hideTitleBar(true)
    } else if (name === 'SessionCanvas') {
      NavDestination() {
        SessionCanvas()
      }
      .hideTitleBar(true)
      // §3 系统返回规则：抽屉开→关抽屉；确认层开→关确认层；否则默认 pop 回
      // 会话列表（会话保活，不断开）
      .onBackPressed((): boolean => {
        if (AppStorage.get<number>('canvas.drawer') === 1) {
          AppStorage.setOrCreate('canvas.drawer', 0);
          return true;
        }
        if (AppStorage.get<number>('canvas.confirm') === 1) {
          AppStorage.setOrCreate('canvas.confirm', 0);
          return true;
        }
        return false;
      })
    } else if (name === 'TemplatesPage') {
      NavDestination() {
        TemplatesPage()
      }.hideTitleBar(true)
    } else if (name === 'TransferPage') {
      NavDestination() {
        TransferPage()
      }.hideTitleBar(true)
    } else if (name === 'FeedbackPage') {
      NavDestination() {
        FeedbackPage()
      }.hideTitleBar(true)
    } else if (name === 'SettingsAppearance') {
      NavDestination() {
        SettingsAppearance()
      }.hideTitleBar(true)
    } else if (name === 'SettingsLanguage') {
      NavDestination() {
        SettingsLanguage()
      }.hideTitleBar(true)
    } else if (name === 'SettingsCombo') {
      NavDestination() {
        SettingsCombo()
      }.hideTitleBar(true)
    } else if (name === 'SettingsGateway') {
      NavDestination() {
        SettingsGateway()
      }.hideTitleBar(true)
    } else if (name === 'SettingsFingerprint') {
      NavDestination() {
        SettingsFingerprint()
      }.hideTitleBar(true)
    } else if (name === 'SettingsBio') {
      NavDestination() {
        SettingsBio()
      }.hideTitleBar(true)
    } else if (name === 'SettingsSession') {
      NavDestination() {
        SettingsSession()
      }.hideTitleBar(true)
    } else if (name === 'SettingsUpdate') {
      NavDestination() {
        SettingsUpdate()
      }.hideTitleBar(true)
    } else if (name === 'SettingsAdvanced') {
      NavDestination() {
        SettingsAdvanced()
      }.hideTitleBar(true)
    } else if (name === 'SettingsAbout') {
      NavDestination() {
        SettingsAbout()
      }.hideTitleBar(true)
    }
  }

  build() {
    Navigation(this.navStack) {
      // 方案 §7-4 启动闸门：lockOn 期间不构建 Tabs（未通过校验进不了主界面）
      if (this.lockOn) {
        this.gateBody()
      } else if ((this.rev + 2 * this.storeRev) % 2 === 0) {
        // R-真机修复 P1（语言切换无响应根因）：ArkUI V1 状态绑定只认「UI 描述中被消费的
        // 状态变量」——此前 i18n.rev / store.rev 仅 @StorageProp 声明、build 内零消费，
        // setLang 数据链（lang 切换 + preferences 持久化 + rev 广播）全部成功但渲染层
        // 零节点刷新，表象即语言页点击「无反应」。
        // 以「哨兵翻转 + 同体 @Builder 双分支」强制 Tabs 子树整体重建。权重 2：语言切换
        // 时 pick 同时 bump rev 与 storeRev，(rev+storeRev)%2 各 +1 奇偶不变恒不翻转
        // （真机「Tab 未刷新」复测盲区即此），rev+2*storeRev 使任一单 bump 集合必翻转。
        this.tabsBody()
      } else {
        this.tabsBody()
      }
    }
    .navDestination(this.pageMap)
    .hideTitleBar(true)
    .mode(NavigationMode.Stack)
    .backgroundColor(this.tk().bg)
    .width('100%')
    .height('100%')
  }

  /** Tab 主体（语言/主题哨兵翻转重建单元：Navigation 栈与 navStack 不参与重建） */
  @Builder
  tabsBody() {
    Column() {
      Tabs({ barPosition: BarPosition.End, index: this.tabIdx }) {
        TabContent() {
          ConnectHome()
        }
        .tabBar(this.tabItem(0, '🖥️', t('mob.tab.connections')))

        TabContent() {
          SessionList()
        }
        .tabBar(this.tabItem(1, '🗂️', t('mob.tab.sessions')))

        TabContent() {
          ToolsHome()
        }
        .tabBar(this.tabItem(2, '🧰', t('mob.tab.tools')))

        TabContent() {
          ProfileHome()
        }
        .tabBar(this.tabItem(3, '👤', t('mob.tab.profile')))
      }
      .barHeight(56)
      .layoutWeight(1)
      .onChange((i: number) => {
        this.tabIdx = i;
      })
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.tk().bg)
    // 方案 §4.4：底部 Tab 让出手势条安全区（height 由 avoidArea 实测），
    // expandSafeArea 让底色继续铺到屏幕物理底边（不留白带）
    .padding({ bottom: this.tabSafe })
    .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.BOTTOM])
  }
}

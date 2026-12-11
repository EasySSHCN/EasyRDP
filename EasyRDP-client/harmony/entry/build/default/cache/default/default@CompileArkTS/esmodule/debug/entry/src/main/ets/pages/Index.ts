if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface Index_Params {
    navStack?: NavPathStack;
    tabIdx?: number;
    rev?: number;
    rtList?: RtSession[];
    storeRev?: number;
    pendingAction?: string;
    shareRev?: number;
    lockOn?: boolean;
    lockBusy?: boolean;
    tabSafe?: number;
}
import type common from "@ohos:app.ability.common";
import ConfigurationConstant from "@ohos:app.ability.ConfigurationConstant";
import window from "@ohos:window";
import hilog from "@ohos:hilog";
import { I18n, t } from "@bundle:cn.easyrdp.client/entry/ets/common/i18n";
import { Store } from "@bundle:cn.easyrdp.client/entry/ets/common/profile-store";
import { Rt } from "@bundle:cn.easyrdp.client/entry/ets/common/session-runtime";
import type { RtSession } from "@bundle:cn.easyrdp.client/entry/ets/common/session-runtime";
import { curTokens, SZ_TAB_ICON } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
import type { ThemeTokens } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
import { setAssetAuthGate } from "@bundle:cn.easyrdp.client/entry/ets/common/securestore";
import { BgTask } from "@bundle:cn.easyrdp.client/entry/ets/common/bgtask";
import { ConnectHome } from "@bundle:cn.easyrdp.client/entry/ets/pages/ConnectHome";
import { SessionList } from "@bundle:cn.easyrdp.client/entry/ets/pages/SessionList";
import { ToolsHome } from "@bundle:cn.easyrdp.client/entry/ets/pages/ToolsHome";
import { ProfileHome } from "@bundle:cn.easyrdp.client/entry/ets/pages/ProfileHome";
import { ConnectForm } from "@bundle:cn.easyrdp.client/entry/ets/pages/ConnectForm";
import { ConnectProgress } from "@bundle:cn.easyrdp.client/entry/ets/pages/ConnectProgress";
import { SessionCanvas } from "@bundle:cn.easyrdp.client/entry/ets/pages/SessionCanvas";
import { TemplatesPage } from "@bundle:cn.easyrdp.client/entry/ets/pages/TemplatesPage";
import { TransferPage } from "@bundle:cn.easyrdp.client/entry/ets/pages/TransferPage";
import { FeedbackPage } from "@bundle:cn.easyrdp.client/entry/ets/pages/FeedbackPage";
import { SettingsAppearance, SettingsLanguage, SettingsCombo, SettingsGateway, SettingsFingerprint, SettingsBio, SettingsSession, SettingsUpdate, SettingsAdvanced, SettingsAbout } from "@bundle:cn.easyrdp.client/entry/ets/pages/SettingsPages";
const TAG: string = 'index';
class Index extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__navStack = new ObservedPropertyObjectPU(new NavPathStack(), this, "navStack");
        this.addProvidedVar("nav", this.__navStack, false);
        this.addProvidedVar("navStack", this.__navStack, false);
        this.__tabIdx = this.createStorageLink('tab.idx', 0, "tabIdx");
        this.__rev = this.createStorageProp('i18n.rev', 0, "rev");
        this.__rtList = this.createStorageProp('rt.list', [], "rtList");
        this.__storeRev = this.createStorageProp('store.rev', 0, "storeRev");
        this.__pendingAction = this.createStorageProp('rt.pendingAction', '', "pendingAction");
        this.__shareRev = this.createStorageProp('share.rev', 0, "shareRev");
        this.__lockOn = new ObservedPropertySimplePU(false, this, "lockOn");
        this.__lockBusy = new ObservedPropertySimplePU(false, this, "lockBusy");
        this.__tabSafe = new ObservedPropertySimplePU(0, this, "tabSafe");
        this.setInitiallyProvidedValue(params);
        this.declareWatch("tabIdx", this.onTabReq);
        this.declareWatch("pendingAction", this.onNotifyAction);
        this.declareWatch("shareRev", this.onShareIn);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: Index_Params) {
        if (params.navStack !== undefined) {
            this.navStack = params.navStack;
        }
        if (params.lockOn !== undefined) {
            this.lockOn = params.lockOn;
        }
        if (params.lockBusy !== undefined) {
            this.lockBusy = params.lockBusy;
        }
        if (params.tabSafe !== undefined) {
            this.tabSafe = params.tabSafe;
        }
    }
    updateStateVars(params: Index_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__navStack.purgeDependencyOnElmtId(rmElmtId);
        this.__tabIdx.purgeDependencyOnElmtId(rmElmtId);
        this.__rev.purgeDependencyOnElmtId(rmElmtId);
        this.__rtList.purgeDependencyOnElmtId(rmElmtId);
        this.__storeRev.purgeDependencyOnElmtId(rmElmtId);
        this.__pendingAction.purgeDependencyOnElmtId(rmElmtId);
        this.__shareRev.purgeDependencyOnElmtId(rmElmtId);
        this.__lockOn.purgeDependencyOnElmtId(rmElmtId);
        this.__lockBusy.purgeDependencyOnElmtId(rmElmtId);
        this.__tabSafe.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__navStack.aboutToBeDeleted();
        this.__tabIdx.aboutToBeDeleted();
        this.__rev.aboutToBeDeleted();
        this.__rtList.aboutToBeDeleted();
        this.__storeRev.aboutToBeDeleted();
        this.__pendingAction.aboutToBeDeleted();
        this.__shareRev.aboutToBeDeleted();
        this.__lockOn.aboutToBeDeleted();
        this.__lockBusy.aboutToBeDeleted();
        this.__tabSafe.aboutToBeDeleted();
        SubscriberManager.Get().delete(this.id__());
        this.aboutToBeDeletedInternal();
    }
    private __navStack: ObservedPropertyObjectPU<NavPathStack>;
    get navStack() {
        return this.__navStack.get();
    }
    set navStack(newValue: NavPathStack) {
        this.__navStack.set(newValue);
    }
    private __tabIdx: ObservedPropertyAbstractPU<number>;
    get tabIdx() {
        return this.__tabIdx.get();
    }
    set tabIdx(newValue: number) {
        this.__tabIdx.set(newValue);
    }
    private __rev: ObservedPropertyAbstractPU<number>;
    get rev() {
        return this.__rev.get();
    }
    set rev(newValue: number) {
        this.__rev.set(newValue);
    }
    private __rtList: ObservedPropertyAbstractPU<RtSession[]>;
    get rtList() {
        return this.__rtList.get();
    }
    set rtList(newValue: RtSession[]) {
        this.__rtList.set(newValue);
    }
    // R-评审 P1-9：观测 store.rev —— 主题/强调色经 Store.updateSettings→bump 广播时，
    // 根页 tk()=curTokens() 随重算，Tab 栏与 Navigation 背景即时刷新（子页各自已观测）。
    private __storeRev: ObservedPropertyAbstractPU<number>;
    get storeRev() {
        return this.__storeRev.get();
    }
    set storeRev(newValue: number) {
        this.__storeRev.set(newValue);
    }
    // 方案 §7-3：通知动作（回会话 / 断开全部）经 AppStorage 转入 UI 线程消费
    private __pendingAction: ObservedPropertyAbstractPU<string>;
    get pendingAction() {
        return this.__pendingAction.get();
    }
    set pendingAction(newValue: string) {
        this.__pendingAction.set(newValue);
    }
    // 方案 §7-5：系统分享/打开方式（EntryAbility 复制到沙箱后置 share.rev）→ 跳导入向导
    private __shareRev: ObservedPropertyAbstractPU<number>;
    get shareRev() {
        return this.__shareRev.get();
    }
    set shareRev(newValue: number) {
        this.__shareRev.set(newValue);
    }
    // 方案 §7-4：启动闸门状态（bioStart 开且未通过 → true，Tabs 不构建）
    private __lockOn: ObservedPropertySimplePU<boolean>;
    get lockOn() {
        return this.__lockOn.get();
    }
    set lockOn(newValue: boolean) {
        this.__lockOn.set(newValue);
    }
    private __lockBusy: ObservedPropertySimplePU<boolean>;
    get lockBusy() {
        return this.__lockBusy.get();
    }
    set lockBusy(newValue: boolean) {
        this.__lockBusy.set(newValue);
    }
    // 方案 §4.4：底部手势条避免区高度（vp；0 = 无手势条/查询失败）
    private __tabSafe: ObservedPropertySimplePU<number>;
    get tabSafe() {
        return this.__tabSafe.get();
    }
    set tabSafe(newValue: number) {
        this.__tabSafe.set(newValue);
    }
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
        }
        else if (this.pendingAction === 'sessions') {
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
        }
        catch (e) {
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
                        const area: window.AvoidArea = win.getWindowAvoidArea(window.AvoidAreaType.TYPE_NAVIGATION_INDICATOR);
                        const vp = px2vp(area.bottomRect.height);
                        this.tabSafe = vp > 0 ? vp : 0;
                        AppStorage.setOrCreate('ui.tabSafe', this.tabSafe);
                    }
                    catch (e) {
                        this.tabSafe = 0;
                    }
                };
                update();
                // 旋转/手势条显示隐藏时重算（avoidAreaChange）
                try {
                    win.on('avoidAreaChange', () => update());
                }
                catch (e) {
                }
            }).catch(() => {
            });
        }
        catch (e) {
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
    private gateBody(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 16 });
            Column.width('100%');
            Column.height('100%');
            Column.backgroundColor(this.tk().bg);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('🔒');
            Text.fontSize(44);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.bio.title'));
            Text.fontSize(17);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(this.tk().txt);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.bio.hint'));
            Text.fontSize(13);
            Text.fontColor(this.tk().sub);
            Text.textAlign(TextAlign.Center);
            Text.padding({ left: 32, right: 32 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel(this.lockBusy ? '…' : t('mob.action.confirm'));
            Button.width(200);
            Button.height(46);
            Button.fontSize(15);
            Button.backgroundColor(this.tk().acc);
            Button.onClick(() => this.tryUnlock());
        }, Button);
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        Column.pop();
    }
    tabItem(idx: number, icon: string, label: string, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 2 });
            Column.width('100%');
            Column.height(52);
            Column.justifyContent(FlexAlign.Center);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create({ alignContent: Alignment.TopEnd });
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 方案 §4.4/§4.7：Tab 图标 24（原 20 偏小，与桌面标题栏 24 网格一致）
            Text.create(icon);
            // 方案 §4.4/§4.7：Tab 图标 24（原 20 偏小，与桌面标题栏 24 网格一致）
            Text.fontSize(SZ_TAB_ICON);
            // 方案 §4.4/§4.7：Tab 图标 24（原 20 偏小，与桌面标题栏 24 网格一致）
            Text.fontColor(this.tabIdx === idx ? this.tk().acc : this.tk().sub);
        }, Text);
        // 方案 §4.4/§4.7：Tab 图标 24（原 20 偏小，与桌面标题栏 24 网格一致）
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (idx === 1 && this.rtList.length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(`${this.rtList.length}`);
                        Text.fontSize(9);
                        Text.fontColor('#ffffff');
                        Text.backgroundColor(this.tk().bad);
                        Text.borderRadius(8);
                        Text.padding({ left: 4, right: 4 });
                        Text.translate({ x: 8, y: -4 });
                    }, Text);
                    Text.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        Stack.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(label);
            Text.fontSize(11);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor(this.tabIdx === idx ? this.tk().acc : this.tk().sub);
            Text.maxLines(1);
            Text.maxFontSize(11);
            Text.minFontSize(10);
        }, Text);
        Text.pop();
        Column.pop();
    }
    pageMap(name: string, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (name === 'ConnectForm') {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        NavDestination.create(() => {
                            {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    if (isInitialRender) {
                                        let componentCall = new ConnectForm(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 229, col: 9 });
                                        ViewPU.create(componentCall);
                                        let paramsLambda = () => {
                                            return {};
                                        };
                                        componentCall.paramsGenerator_ = paramsLambda;
                                    }
                                    else {
                                        this.updateStateVarsOfChildByElmtId(elmtId, {});
                                    }
                                }, { name: "ConnectForm" });
                            }
                        }, { moduleName: "entry", pagePath: "entry/src/main/ets/pages/Index" });
                        NavDestination.hideTitleBar(true);
                    }, NavDestination);
                    NavDestination.pop();
                });
            }
            else if (name === 'ConnectProgress') {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        NavDestination.create(() => {
                            {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    if (isInitialRender) {
                                        let componentCall = new ConnectProgress(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 233, col: 9 });
                                        ViewPU.create(componentCall);
                                        let paramsLambda = () => {
                                            return {};
                                        };
                                        componentCall.paramsGenerator_ = paramsLambda;
                                    }
                                    else {
                                        this.updateStateVarsOfChildByElmtId(elmtId, {});
                                    }
                                }, { name: "ConnectProgress" });
                            }
                        }, { moduleName: "entry", pagePath: "entry/src/main/ets/pages/Index" });
                        NavDestination.hideTitleBar(true);
                    }, NavDestination);
                    NavDestination.pop();
                });
            }
            else if (name === 'SessionCanvas') {
                this.ifElseBranchUpdateFunction(2, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        NavDestination.create(() => {
                            {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    if (isInitialRender) {
                                        let componentCall = new SessionCanvas(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 237, col: 9 });
                                        ViewPU.create(componentCall);
                                        let paramsLambda = () => {
                                            return {};
                                        };
                                        componentCall.paramsGenerator_ = paramsLambda;
                                    }
                                    else {
                                        this.updateStateVarsOfChildByElmtId(elmtId, {});
                                    }
                                }, { name: "SessionCanvas" });
                            }
                        }, { moduleName: "entry", pagePath: "entry/src/main/ets/pages/Index" });
                        NavDestination.hideTitleBar(true);
                        NavDestination.onBackPressed((): boolean => {
                            if (AppStorage.get<number>('canvas.drawer') === 1) {
                                AppStorage.setOrCreate('canvas.drawer', 0);
                                return true;
                            }
                            if (AppStorage.get<number>('canvas.confirm') === 1) {
                                AppStorage.setOrCreate('canvas.confirm', 0);
                                return true;
                            }
                            return false;
                        });
                    }, NavDestination);
                    NavDestination.pop();
                });
            }
            else if (name === 'TemplatesPage') {
                this.ifElseBranchUpdateFunction(3, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        NavDestination.create(() => {
                            {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    if (isInitialRender) {
                                        let componentCall = new TemplatesPage(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 255, col: 9 });
                                        ViewPU.create(componentCall);
                                        let paramsLambda = () => {
                                            return {};
                                        };
                                        componentCall.paramsGenerator_ = paramsLambda;
                                    }
                                    else {
                                        this.updateStateVarsOfChildByElmtId(elmtId, {});
                                    }
                                }, { name: "TemplatesPage" });
                            }
                        }, { moduleName: "entry", pagePath: "entry/src/main/ets/pages/Index" });
                        NavDestination.hideTitleBar(true);
                    }, NavDestination);
                    NavDestination.pop();
                });
            }
            else if (name === 'TransferPage') {
                this.ifElseBranchUpdateFunction(4, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        NavDestination.create(() => {
                            {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    if (isInitialRender) {
                                        let componentCall = new TransferPage(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 259, col: 9 });
                                        ViewPU.create(componentCall);
                                        let paramsLambda = () => {
                                            return {};
                                        };
                                        componentCall.paramsGenerator_ = paramsLambda;
                                    }
                                    else {
                                        this.updateStateVarsOfChildByElmtId(elmtId, {});
                                    }
                                }, { name: "TransferPage" });
                            }
                        }, { moduleName: "entry", pagePath: "entry/src/main/ets/pages/Index" });
                        NavDestination.hideTitleBar(true);
                    }, NavDestination);
                    NavDestination.pop();
                });
            }
            else if (name === 'FeedbackPage') {
                this.ifElseBranchUpdateFunction(5, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        NavDestination.create(() => {
                            {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    if (isInitialRender) {
                                        let componentCall = new FeedbackPage(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 263, col: 9 });
                                        ViewPU.create(componentCall);
                                        let paramsLambda = () => {
                                            return {};
                                        };
                                        componentCall.paramsGenerator_ = paramsLambda;
                                    }
                                    else {
                                        this.updateStateVarsOfChildByElmtId(elmtId, {});
                                    }
                                }, { name: "FeedbackPage" });
                            }
                        }, { moduleName: "entry", pagePath: "entry/src/main/ets/pages/Index" });
                        NavDestination.hideTitleBar(true);
                    }, NavDestination);
                    NavDestination.pop();
                });
            }
            else if (name === 'SettingsAppearance') {
                this.ifElseBranchUpdateFunction(6, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        NavDestination.create(() => {
                            {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    if (isInitialRender) {
                                        let componentCall = new SettingsAppearance(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 267, col: 9 });
                                        ViewPU.create(componentCall);
                                        let paramsLambda = () => {
                                            return {};
                                        };
                                        componentCall.paramsGenerator_ = paramsLambda;
                                    }
                                    else {
                                        this.updateStateVarsOfChildByElmtId(elmtId, {});
                                    }
                                }, { name: "SettingsAppearance" });
                            }
                        }, { moduleName: "entry", pagePath: "entry/src/main/ets/pages/Index" });
                        NavDestination.hideTitleBar(true);
                    }, NavDestination);
                    NavDestination.pop();
                });
            }
            else if (name === 'SettingsLanguage') {
                this.ifElseBranchUpdateFunction(7, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        NavDestination.create(() => {
                            {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    if (isInitialRender) {
                                        let componentCall = new SettingsLanguage(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 271, col: 9 });
                                        ViewPU.create(componentCall);
                                        let paramsLambda = () => {
                                            return {};
                                        };
                                        componentCall.paramsGenerator_ = paramsLambda;
                                    }
                                    else {
                                        this.updateStateVarsOfChildByElmtId(elmtId, {});
                                    }
                                }, { name: "SettingsLanguage" });
                            }
                        }, { moduleName: "entry", pagePath: "entry/src/main/ets/pages/Index" });
                        NavDestination.hideTitleBar(true);
                    }, NavDestination);
                    NavDestination.pop();
                });
            }
            else if (name === 'SettingsCombo') {
                this.ifElseBranchUpdateFunction(8, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        NavDestination.create(() => {
                            {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    if (isInitialRender) {
                                        let componentCall = new SettingsCombo(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 275, col: 9 });
                                        ViewPU.create(componentCall);
                                        let paramsLambda = () => {
                                            return {};
                                        };
                                        componentCall.paramsGenerator_ = paramsLambda;
                                    }
                                    else {
                                        this.updateStateVarsOfChildByElmtId(elmtId, {});
                                    }
                                }, { name: "SettingsCombo" });
                            }
                        }, { moduleName: "entry", pagePath: "entry/src/main/ets/pages/Index" });
                        NavDestination.hideTitleBar(true);
                    }, NavDestination);
                    NavDestination.pop();
                });
            }
            else if (name === 'SettingsGateway') {
                this.ifElseBranchUpdateFunction(9, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        NavDestination.create(() => {
                            {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    if (isInitialRender) {
                                        let componentCall = new SettingsGateway(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 279, col: 9 });
                                        ViewPU.create(componentCall);
                                        let paramsLambda = () => {
                                            return {};
                                        };
                                        componentCall.paramsGenerator_ = paramsLambda;
                                    }
                                    else {
                                        this.updateStateVarsOfChildByElmtId(elmtId, {});
                                    }
                                }, { name: "SettingsGateway" });
                            }
                        }, { moduleName: "entry", pagePath: "entry/src/main/ets/pages/Index" });
                        NavDestination.hideTitleBar(true);
                    }, NavDestination);
                    NavDestination.pop();
                });
            }
            else if (name === 'SettingsFingerprint') {
                this.ifElseBranchUpdateFunction(10, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        NavDestination.create(() => {
                            {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    if (isInitialRender) {
                                        let componentCall = new SettingsFingerprint(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 283, col: 9 });
                                        ViewPU.create(componentCall);
                                        let paramsLambda = () => {
                                            return {};
                                        };
                                        componentCall.paramsGenerator_ = paramsLambda;
                                    }
                                    else {
                                        this.updateStateVarsOfChildByElmtId(elmtId, {});
                                    }
                                }, { name: "SettingsFingerprint" });
                            }
                        }, { moduleName: "entry", pagePath: "entry/src/main/ets/pages/Index" });
                        NavDestination.hideTitleBar(true);
                    }, NavDestination);
                    NavDestination.pop();
                });
            }
            else if (name === 'SettingsBio') {
                this.ifElseBranchUpdateFunction(11, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        NavDestination.create(() => {
                            {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    if (isInitialRender) {
                                        let componentCall = new SettingsBio(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 287, col: 9 });
                                        ViewPU.create(componentCall);
                                        let paramsLambda = () => {
                                            return {};
                                        };
                                        componentCall.paramsGenerator_ = paramsLambda;
                                    }
                                    else {
                                        this.updateStateVarsOfChildByElmtId(elmtId, {});
                                    }
                                }, { name: "SettingsBio" });
                            }
                        }, { moduleName: "entry", pagePath: "entry/src/main/ets/pages/Index" });
                        NavDestination.hideTitleBar(true);
                    }, NavDestination);
                    NavDestination.pop();
                });
            }
            else if (name === 'SettingsSession') {
                this.ifElseBranchUpdateFunction(12, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        NavDestination.create(() => {
                            {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    if (isInitialRender) {
                                        let componentCall = new SettingsSession(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 291, col: 9 });
                                        ViewPU.create(componentCall);
                                        let paramsLambda = () => {
                                            return {};
                                        };
                                        componentCall.paramsGenerator_ = paramsLambda;
                                    }
                                    else {
                                        this.updateStateVarsOfChildByElmtId(elmtId, {});
                                    }
                                }, { name: "SettingsSession" });
                            }
                        }, { moduleName: "entry", pagePath: "entry/src/main/ets/pages/Index" });
                        NavDestination.hideTitleBar(true);
                    }, NavDestination);
                    NavDestination.pop();
                });
            }
            else if (name === 'SettingsUpdate') {
                this.ifElseBranchUpdateFunction(13, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        NavDestination.create(() => {
                            {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    if (isInitialRender) {
                                        let componentCall = new SettingsUpdate(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 295, col: 9 });
                                        ViewPU.create(componentCall);
                                        let paramsLambda = () => {
                                            return {};
                                        };
                                        componentCall.paramsGenerator_ = paramsLambda;
                                    }
                                    else {
                                        this.updateStateVarsOfChildByElmtId(elmtId, {});
                                    }
                                }, { name: "SettingsUpdate" });
                            }
                        }, { moduleName: "entry", pagePath: "entry/src/main/ets/pages/Index" });
                        NavDestination.hideTitleBar(true);
                    }, NavDestination);
                    NavDestination.pop();
                });
            }
            else if (name === 'SettingsAdvanced') {
                this.ifElseBranchUpdateFunction(14, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        NavDestination.create(() => {
                            {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    if (isInitialRender) {
                                        let componentCall = new SettingsAdvanced(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 299, col: 9 });
                                        ViewPU.create(componentCall);
                                        let paramsLambda = () => {
                                            return {};
                                        };
                                        componentCall.paramsGenerator_ = paramsLambda;
                                    }
                                    else {
                                        this.updateStateVarsOfChildByElmtId(elmtId, {});
                                    }
                                }, { name: "SettingsAdvanced" });
                            }
                        }, { moduleName: "entry", pagePath: "entry/src/main/ets/pages/Index" });
                        NavDestination.hideTitleBar(true);
                    }, NavDestination);
                    NavDestination.pop();
                });
            }
            else if (name === 'SettingsAbout') {
                this.ifElseBranchUpdateFunction(15, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        NavDestination.create(() => {
                            {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    if (isInitialRender) {
                                        let componentCall = new SettingsAbout(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 303, col: 9 });
                                        ViewPU.create(componentCall);
                                        let paramsLambda = () => {
                                            return {};
                                        };
                                        componentCall.paramsGenerator_ = paramsLambda;
                                    }
                                    else {
                                        this.updateStateVarsOfChildByElmtId(elmtId, {});
                                    }
                                }, { name: "SettingsAbout" });
                            }
                        }, { moduleName: "entry", pagePath: "entry/src/main/ets/pages/Index" });
                        NavDestination.hideTitleBar(true);
                    }, NavDestination);
                    NavDestination.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(16, () => {
                });
            }
        }, If);
        If.pop();
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Navigation.create(this.navStack, { moduleName: "entry", pagePath: "entry/src/main/ets/pages/Index", isUserCreateStack: true });
            Navigation.navDestination({ builder: this.pageMap.bind(this) });
            Navigation.hideTitleBar(true);
            Navigation.mode(NavigationMode.Stack);
            Navigation.backgroundColor(this.tk().bg);
            Navigation.width('100%');
            Navigation.height('100%');
        }, Navigation);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            // 方案 §7-4 启动闸门：lockOn 期间不构建 Tabs（未通过校验进不了主界面）
            if (this.lockOn) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.gateBody.bind(this)();
                });
            }
            else if ((this.rev + 2 * this.storeRev) % 2 === 0) {
                this.ifElseBranchUpdateFunction(1, () => {
                    // R-真机修复 P1（语言切换无响应根因）：ArkUI V1 状态绑定只认「UI 描述中被消费的
                    // 状态变量」——此前 i18n.rev / store.rev 仅 @StorageProp 声明、build 内零消费，
                    // setLang 数据链（lang 切换 + preferences 持久化 + rev 广播）全部成功但渲染层
                    // 零节点刷新，表象即语言页点击「无反应」。
                    // 以「哨兵翻转 + 同体 @Builder 双分支」强制 Tabs 子树整体重建。权重 2：语言切换
                    // 时 pick 同时 bump rev 与 storeRev，(rev+storeRev)%2 各 +1 奇偶不变恒不翻转
                    // （真机「Tab 未刷新」复测盲区即此），rev+2*storeRev 使任一单 bump 集合必翻转。
                    this.tabsBody.bind(this)();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(2, () => {
                    this.tabsBody.bind(this)();
                });
            }
        }, If);
        If.pop();
        Navigation.pop();
    }
    /** Tab 主体（语言/主题哨兵翻转重建单元：Navigation 栈与 navStack 不参与重建） */
    tabsBody(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.height('100%');
            Column.backgroundColor(this.tk().bg);
            Column.padding({ bottom: this.tabSafe });
            Column.expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.BOTTOM]);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Tabs.create({ barPosition: BarPosition.End, index: this.tabIdx });
            Tabs.barHeight(56);
            Tabs.layoutWeight(1);
            Tabs.onChange((i: number) => {
                this.tabIdx = i;
            });
        }, Tabs);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            TabContent.create(() => {
                {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        if (isInitialRender) {
                            let componentCall = new ConnectHome(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 340, col: 11 });
                            ViewPU.create(componentCall);
                            let paramsLambda = () => {
                                return {};
                            };
                            componentCall.paramsGenerator_ = paramsLambda;
                        }
                        else {
                            this.updateStateVarsOfChildByElmtId(elmtId, {});
                        }
                    }, { name: "ConnectHome" });
                }
            });
            TabContent.tabBar({ builder: () => {
                    this.tabItem.call(this, 0, '🖥️', t('mob.tab.connections'));
                } });
        }, TabContent);
        TabContent.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            TabContent.create(() => {
                {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        if (isInitialRender) {
                            let componentCall = new SessionList(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 345, col: 11 });
                            ViewPU.create(componentCall);
                            let paramsLambda = () => {
                                return {};
                            };
                            componentCall.paramsGenerator_ = paramsLambda;
                        }
                        else {
                            this.updateStateVarsOfChildByElmtId(elmtId, {});
                        }
                    }, { name: "SessionList" });
                }
            });
            TabContent.tabBar({ builder: () => {
                    this.tabItem.call(this, 1, '🗂️', t('mob.tab.sessions'));
                } });
        }, TabContent);
        TabContent.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            TabContent.create(() => {
                {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        if (isInitialRender) {
                            let componentCall = new ToolsHome(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 350, col: 11 });
                            ViewPU.create(componentCall);
                            let paramsLambda = () => {
                                return {};
                            };
                            componentCall.paramsGenerator_ = paramsLambda;
                        }
                        else {
                            this.updateStateVarsOfChildByElmtId(elmtId, {});
                        }
                    }, { name: "ToolsHome" });
                }
            });
            TabContent.tabBar({ builder: () => {
                    this.tabItem.call(this, 2, '🧰', t('mob.tab.tools'));
                } });
        }, TabContent);
        TabContent.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            TabContent.create(() => {
                {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        if (isInitialRender) {
                            let componentCall = new ProfileHome(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 355, col: 11 });
                            ViewPU.create(componentCall);
                            let paramsLambda = () => {
                                return {};
                            };
                            componentCall.paramsGenerator_ = paramsLambda;
                        }
                        else {
                            this.updateStateVarsOfChildByElmtId(elmtId, {});
                        }
                    }, { name: "ProfileHome" });
                }
            });
            TabContent.tabBar({ builder: () => {
                    this.tabItem.call(this, 3, '👤', t('mob.tab.profile'));
                } });
        }, TabContent);
        TabContent.pop();
        Tabs.pop();
        Column.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
        this.__rev.resetSource();
        this.__rtList.resetSource();
        this.__storeRev.resetSource();
        this.__pendingAction.resetSource();
        this.__shareRev.resetSource();
    }
    static getEntryName(): string {
        return "Index";
    }
}
registerNamedRoute(() => new Index(undefined, {}), "", { bundleName: "cn.easyrdp.client", moduleName: "entry", pagePath: "pages/Index", pageFullPath: "entry/src/main/ets/pages/Index", integratedHsp: "false", moduleType: "followWithHap" });

if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface SessionCanvas_Params {
    navStack?: NavPathStack;
    rtList?: RtSession[];
    activeKey?: number;
    storeRev?: number;
    chromeOn?: boolean;
    kbOn?: boolean;
    drawerOn?: number;
    confirmOff?: number;
    sheetKind?: string;
    infoOpen?: boolean;
    ptrAlpha?: number;
    ptrX?: number;
    ptrY?: number;
    hideTimer?: number;
    ptrTimer?: number;
}
import { Rt, RtSession } from "@bundle:cn.easyrdp.client/entry/ets/common/session-runtime";
import { Store } from "@bundle:cn.easyrdp.client/entry/ets/common/profile-store";
import { t } from "@bundle:cn.easyrdp.client/entry/ets/common/i18n";
import { tp } from "@bundle:cn.easyrdp.client/entry/ets/common/pending";
import { bytesText } from "@bundle:cn.easyrdp.client/entry/ets/common/fmt";
import promptAction from "@ohos:promptAction";
import { curTokens, SEM_BAD, SZ_PAGE_PAD } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
import type { ThemeTokens } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
import { CanvasView, FpsBadge } from "@bundle:cn.easyrdp.client/entry/ets/components/CanvasView";
import { SessionChip } from "@bundle:cn.easyrdp.client/entry/ets/components/SessionChip";
import { ToolDock } from "@bundle:cn.easyrdp.client/entry/ets/components/ToolDock";
import { KbdBar } from "@bundle:cn.easyrdp.client/entry/ets/components/KbdBar";
import { ComboSheet } from "@bundle:cn.easyrdp.client/entry/ets/components/ComboSheet";
import { ClipSheet } from "@bundle:cn.easyrdp.client/entry/ets/components/ClipSheet";
export class SessionCanvas extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__navStack = this.initializeConsume('nav', "navStack");
        this.__rtList = this.createStorageLink('rt.list', [], "rtList");
        this.__activeKey = this.createStorageLink('rt.active', -1, "activeKey");
        this.__storeRev = this.createStorageProp('store.rev', 0, "storeRev");
        this.__chromeOn = new ObservedPropertySimplePU(true, this, "chromeOn");
        this.__kbOn = new ObservedPropertySimplePU(false, this, "kbOn");
        this.__drawerOn = this.createStorageLink('canvas.drawer', 0, "drawerOn");
        this.__confirmOff = this.createStorageLink('canvas.confirm', 0, "confirmOff");
        this.__sheetKind = new ObservedPropertySimplePU('', this, "sheetKind");
        this.__infoOpen = new ObservedPropertySimplePU(false, this, "infoOpen");
        this.__ptrAlpha = new ObservedPropertySimplePU(0, this, "ptrAlpha");
        this.__ptrX = new ObservedPropertySimplePU(0, this, "ptrX");
        this.__ptrY = new ObservedPropertySimplePU(0, this, "ptrY");
        this.hideTimer = -1;
        this.ptrTimer = -1;
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: SessionCanvas_Params) {
        if (params.chromeOn !== undefined) {
            this.chromeOn = params.chromeOn;
        }
        if (params.kbOn !== undefined) {
            this.kbOn = params.kbOn;
        }
        if (params.sheetKind !== undefined) {
            this.sheetKind = params.sheetKind;
        }
        if (params.infoOpen !== undefined) {
            this.infoOpen = params.infoOpen;
        }
        if (params.ptrAlpha !== undefined) {
            this.ptrAlpha = params.ptrAlpha;
        }
        if (params.ptrX !== undefined) {
            this.ptrX = params.ptrX;
        }
        if (params.ptrY !== undefined) {
            this.ptrY = params.ptrY;
        }
        if (params.hideTimer !== undefined) {
            this.hideTimer = params.hideTimer;
        }
        if (params.ptrTimer !== undefined) {
            this.ptrTimer = params.ptrTimer;
        }
    }
    updateStateVars(params: SessionCanvas_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__navStack.purgeDependencyOnElmtId(rmElmtId);
        this.__rtList.purgeDependencyOnElmtId(rmElmtId);
        this.__activeKey.purgeDependencyOnElmtId(rmElmtId);
        this.__storeRev.purgeDependencyOnElmtId(rmElmtId);
        this.__chromeOn.purgeDependencyOnElmtId(rmElmtId);
        this.__kbOn.purgeDependencyOnElmtId(rmElmtId);
        this.__drawerOn.purgeDependencyOnElmtId(rmElmtId);
        this.__confirmOff.purgeDependencyOnElmtId(rmElmtId);
        this.__sheetKind.purgeDependencyOnElmtId(rmElmtId);
        this.__infoOpen.purgeDependencyOnElmtId(rmElmtId);
        this.__ptrAlpha.purgeDependencyOnElmtId(rmElmtId);
        this.__ptrX.purgeDependencyOnElmtId(rmElmtId);
        this.__ptrY.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__navStack.aboutToBeDeleted();
        this.__rtList.aboutToBeDeleted();
        this.__activeKey.aboutToBeDeleted();
        this.__storeRev.aboutToBeDeleted();
        this.__chromeOn.aboutToBeDeleted();
        this.__kbOn.aboutToBeDeleted();
        this.__drawerOn.aboutToBeDeleted();
        this.__confirmOff.aboutToBeDeleted();
        this.__sheetKind.aboutToBeDeleted();
        this.__infoOpen.aboutToBeDeleted();
        this.__ptrAlpha.aboutToBeDeleted();
        this.__ptrX.aboutToBeDeleted();
        this.__ptrY.aboutToBeDeleted();
        SubscriberManager.Get().delete(this.id__());
        this.aboutToBeDeletedInternal();
    }
    private __navStack: ObservedPropertyAbstractPU<NavPathStack>;
    get navStack() {
        return this.__navStack.get();
    }
    set navStack(newValue: NavPathStack) {
        this.__navStack.set(newValue);
    }
    private __rtList: ObservedPropertyAbstractPU<RtSession[]>;
    get rtList() {
        return this.__rtList.get();
    }
    set rtList(newValue: RtSession[]) {
        this.__rtList.set(newValue);
    }
    private __activeKey: ObservedPropertyAbstractPU<number>;
    get activeKey() {
        return this.__activeKey.get();
    }
    set activeKey(newValue: number) {
        this.__activeKey.set(newValue);
    }
    private __storeRev: ObservedPropertyAbstractPU<number>;
    get storeRev() {
        return this.__storeRev.get();
    }
    set storeRev(newValue: number) {
        this.__storeRev.set(newValue);
    }
    private __chromeOn: ObservedPropertySimplePU<boolean>; // 薄条+dock 可见
    get chromeOn() {
        return this.__chromeOn.get();
    }
    set chromeOn(newValue: boolean) {
        this.__chromeOn.set(newValue);
    }
    private __kbOn: ObservedPropertySimplePU<boolean>;
    get kbOn() {
        return this.__kbOn.get();
    }
    set kbOn(newValue: boolean) {
        this.__kbOn.set(newValue);
    }
    // 抽屉/断开确认走 AppStorage（Index NavDestination onBackPressed 回调读取消费）
    private __drawerOn: ObservedPropertyAbstractPU<number>;
    get drawerOn() {
        return this.__drawerOn.get();
    }
    set drawerOn(newValue: number) {
        this.__drawerOn.set(newValue);
    }
    private __confirmOff: ObservedPropertyAbstractPU<number>;
    get confirmOff() {
        return this.__confirmOff.get();
    }
    set confirmOff(newValue: number) {
        this.__confirmOff.set(newValue);
    }
    private __sheetKind: ObservedPropertySimplePU<string>; // '' | combo | clip
    get sheetKind() {
        return this.__sheetKind.get();
    }
    set sheetKind(newValue: string) {
        this.__sheetKind.set(newValue);
    }
    private __infoOpen: ObservedPropertySimplePU<boolean>;
    get infoOpen() {
        return this.__infoOpen.get();
    }
    set infoOpen(newValue: boolean) {
        this.__infoOpen.set(newValue);
    }
    // 方案 §6.3：触控板模式下跟随指针的可视层（1.5s 淡出）
    private __ptrAlpha: ObservedPropertySimplePU<number>;
    get ptrAlpha() {
        return this.__ptrAlpha.get();
    }
    set ptrAlpha(newValue: number) {
        this.__ptrAlpha.set(newValue);
    }
    private __ptrX: ObservedPropertySimplePU<number>;
    get ptrX() {
        return this.__ptrX.get();
    }
    set ptrX(newValue: number) {
        this.__ptrX.set(newValue);
    }
    private __ptrY: ObservedPropertySimplePU<number>;
    get ptrY() {
        return this.__ptrY.get();
    }
    set ptrY(newValue: number) {
        this.__ptrY.set(newValue);
    }
    private hideTimer: number;
    private ptrTimer: number;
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
        }
        else if (age < 1500) {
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
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create();
            Stack.width('100%');
            Stack.height('100%');
            Stack.backgroundColor('#000000');
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 沉浸画布层（恒黑底）
            Column.create();
            // 沉浸画布层（恒黑底）
            Column.width('100%');
            // 沉浸画布层（恒黑底）
            Column.height('100%');
            // 沉浸画布层（恒黑底）
            Column.backgroundColor('#000000');
        }, Column);
        {
            this.observeComponentCreation2((elmtId, isInitialRender) => {
                if (isInitialRender) {
                    let componentCall = new CanvasView(this, { fill: true }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/SessionCanvas.ets", line: 148, col: 9 });
                    ViewPU.create(componentCall);
                    let paramsLambda = () => {
                        return {
                            fill: true
                        };
                    };
                    componentCall.paramsGenerator_ = paramsLambda;
                }
                else {
                    this.updateStateVarsOfChildByElmtId(elmtId, {});
                }
            }, { name: "CanvasView" });
        }
        // 沉浸画布层（恒黑底）
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            // 方案 §6.3 指针可视层：触控板模式显示跟随指针（1.5s 淡出，不拦截触摸）
            if (this.ptrAlpha > 0.02) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Stack.create();
                        Stack.width(20);
                        Stack.height(20);
                        Stack.position({ x: this.ptrX - 10, y: this.ptrY - 10 });
                        Stack.opacity(this.ptrAlpha);
                        Stack.hitTestBehavior(HitTestMode.None);
                    }, Stack);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Circle.create({ width: 20, height: 20 });
                        Circle.fill('rgba(255,255,255,0.92)');
                        Circle.border({ width: 2, color: 'rgba(0,0,0,0.5)' });
                    }, Circle);
                    Stack.pop();
                });
            }
            // 顶部薄条
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            // 顶部薄条
            if (this.chromeOn) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Column.create({ space: 4 });
                        Column.width('100%');
                    }, Column);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create({ space: 8 });
                        Row.width('100%');
                        Row.padding({ left: 6, right: 6 });
                        Row.backgroundColor('rgba(0,0,0,0.45)');
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('⤓');
                        Text.fontSize(18);
                        Text.fontColor('#ffffff');
                        Text.width(36);
                        Text.height(36);
                        Text.textAlign(TextAlign.Center);
                        Text.onClick(() => this.backToList());
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(this.rt().name);
                        Text.fontSize(14);
                        Text.fontWeight(FontWeight.Medium);
                        Text.fontColor('#ffffff');
                        Text.maxLines(1);
                        Text.textOverflow({ overflow: TextOverflow.Ellipsis });
                        Text.layoutWeight(1);
                    }, Text);
                    Text.pop();
                    {
                        this.observeComponentCreation2((elmtId, isInitialRender) => {
                            if (isInitialRender) {
                                let componentCall = new FpsBadge(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/SessionCanvas.ets", line: 186, col: 13 });
                                ViewPU.create(componentCall);
                                let paramsLambda = () => {
                                    return {};
                                };
                                componentCall.paramsGenerator_ = paramsLambda;
                            }
                            else {
                                this.updateStateVarsOfChildByElmtId(elmtId, {});
                            }
                        }, { name: "FpsBadge" });
                    }
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('⋯');
                        Text.fontSize(16);
                        Text.fontColor('#ffffff');
                        Text.width(36);
                        Text.height(36);
                        Text.textAlign(TextAlign.Center);
                        Text.onClick(() => {
                            this.infoOpen = !this.infoOpen;
                        });
                    }, Text);
                    Text.pop();
                    Row.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        If.create();
                        // 会话信息展开层
                        if (this.infoOpen) {
                            this.ifElseBranchUpdateFunction(0, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Column.create({ space: 4 });
                                    Column.width('100%');
                                    Column.padding(10);
                                    Column.backgroundColor('rgba(0,0,0,0.6)');
                                }, Column);
                                this.infoRow.bind(this)(t('mob.canvas.infoRes'), this.rt().resInfoText);
                                this.infoRow.bind(this)(t('mob.canvas.infoStats'), this.rt().engineStats);
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    // 方案 §7-6：会话信息页显示累计流量估计（帧字节统计口径，见 RtSession.upBytes）
                                    Text.create(tp('mob.cell.traffic', [bytesText(this.rt().upBytes)]));
                                    // 方案 §7-6：会话信息页显示累计流量估计（帧字节统计口径，见 RtSession.upBytes）
                                    Text.fontSize(11);
                                    // 方案 §7-6：会话信息页显示累计流量估计（帧字节统计口径，见 RtSession.upBytes）
                                    Text.fontColor('#9ca3af');
                                    // 方案 §7-6：会话信息页显示累计流量估计（帧字节统计口径，见 RtSession.upBytes）
                                    Text.width('100%');
                                }, Text);
                                // 方案 §7-6：会话信息页显示累计流量估计（帧字节统计口径，见 RtSession.upBytes）
                                Text.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    If.create();
                                    if (this.rt().arcText.length > 0) {
                                        this.ifElseBranchUpdateFunction(0, () => {
                                            this.infoRow.bind(this)('ARC', this.rt().arcText);
                                        });
                                    }
                                    else {
                                        this.ifElseBranchUpdateFunction(1, () => {
                                        });
                                    }
                                }, If);
                                If.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    If.create();
                                    if (this.rt().errText.length > 0) {
                                        this.ifElseBranchUpdateFunction(0, () => {
                                            this.infoRow.bind(this)(t('mob.progress.failed'), this.rt().errText);
                                        });
                                    }
                                    else {
                                        this.ifElseBranchUpdateFunction(1, () => {
                                        });
                                    }
                                }, If);
                                If.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Row.create({ space: 10 });
                                }, Row);
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    If.create();
                                    if (this.rt().phase === 'closed' || this.rt().phase === 'error') {
                                        this.ifElseBranchUpdateFunction(0, () => {
                                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                                Button.createWithLabel(t('mob.session.reconnect'));
                                                Button.height(34);
                                                Button.fontSize(12);
                                                Button.backgroundColor(this.tk().acc);
                                                Button.onClick(() => {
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
                                                });
                                            }, Button);
                                            Button.pop();
                                        });
                                    }
                                    else {
                                        this.ifElseBranchUpdateFunction(1, () => {
                                        });
                                    }
                                }, If);
                                If.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Button.createWithLabel(t('mob.session.disconnect'));
                                    Button.height(34);
                                    Button.fontSize(12);
                                    Button.backgroundColor(SEM_BAD);
                                    Button.onClick(() => {
                                        this.confirmOff = 1;
                                    });
                                }, Button);
                                Button.pop();
                                Row.pop();
                                Column.pop();
                            });
                        }
                        // 会话 chips（多会话并行切换，Legacy sessionTabs 语义）
                        else {
                            this.ifElseBranchUpdateFunction(1, () => {
                            });
                        }
                    }, If);
                    If.pop();
                    {
                        this.observeComponentCreation2((elmtId, isInitialRender) => {
                            if (isInitialRender) {
                                let componentCall = new 
                                // 会话 chips（多会话并行切换，Legacy sessionTabs 语义）
                                SessionChip(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/SessionCanvas.ets", line: 256, col: 11 });
                                ViewPU.create(componentCall);
                                let paramsLambda = () => {
                                    return {};
                                };
                                componentCall.paramsGenerator_ = paramsLambda;
                            }
                            else {
                                this.updateStateVarsOfChildByElmtId(elmtId, {});
                            }
                        }, { name: "SessionChip" });
                    }
                    Column.pop();
                });
            }
            // 底部：软键盘条 + dock
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            // 底部：软键盘条 + dock
            if (this.chromeOn) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Column.create({ space: 6 });
                        Column.width('100%');
                        Column.padding({ left: 8, right: 8, bottom: 10 });
                    }, Column);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        If.create();
                        if (this.kbOn) {
                            this.ifElseBranchUpdateFunction(0, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    __Common__.create();
                                    __Common__.margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD });
                                }, __Common__);
                                {
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        if (isInitialRender) {
                                            let componentCall = new KbdBar(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/SessionCanvas.ets", line: 265, col: 13 });
                                            ViewPU.create(componentCall);
                                            let paramsLambda = () => {
                                                return {};
                                            };
                                            componentCall.paramsGenerator_ = paramsLambda;
                                        }
                                        else {
                                            this.updateStateVarsOfChildByElmtId(elmtId, {});
                                        }
                                    }, { name: "KbdBar" });
                                }
                                __Common__.pop();
                            });
                        }
                        else {
                            this.ifElseBranchUpdateFunction(1, () => {
                            });
                        }
                    }, If);
                    If.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create();
                        Row.width('100%');
                        Row.justifyContent(FlexAlign.Center);
                    }, Row);
                    {
                        this.observeComponentCreation2((elmtId, isInitialRender) => {
                            if (isInitialRender) {
                                let componentCall = new ToolDock(this, {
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
                                }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/SessionCanvas.ets", line: 269, col: 13 });
                                ViewPU.create(componentCall);
                                let paramsLambda = () => {
                                    return {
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
                                    };
                                };
                                componentCall.paramsGenerator_ = paramsLambda;
                            }
                            else {
                                this.updateStateVarsOfChildByElmtId(elmtId, {
                                    kbOn: this.kbOn,
                                    sheetKind: this.sheetKind
                                });
                            }
                        }, { name: "ToolDock" });
                    }
                    Row.pop();
                    Column.pop();
                });
            }
            // 工具抽屉（边缘右滑/dock 呼出）
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            // 工具抽屉（边缘右滑/dock 呼出）
            if (this.drawerOn === 1) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create();
                        Row.width('100%');
                        Row.height('100%');
                        Row.backgroundColor('rgba(0,0,0,0.35)');
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Blank.create();
                        Blank.layoutWeight(1);
                        Blank.onClick(() => {
                            this.drawerOn = 0;
                        });
                    }, Blank);
                    Blank.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Column.create();
                        Column.width('86%');
                        Column.height('100%');
                        Column.backgroundColor(this.tk().panel);
                        Column.padding({ top: 12 });
                    }, Column);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create({ space: 8 });
                        Row.width('100%');
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.drawer.title'));
                        Text.fontSize(15);
                        Text.fontWeight(FontWeight.Medium);
                        Text.fontColor(this.tk().txt);
                        Text.layoutWeight(1);
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('✕');
                        Text.fontSize(14);
                        Text.fontColor(this.tk().sub);
                        Text.width(32);
                        Text.height(32);
                        Text.textAlign(TextAlign.Center);
                        Text.onClick(() => {
                            this.drawerOn = 0;
                        });
                    }, Text);
                    Text.pop();
                    Row.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        If.create();
                        if (this.sheetKind === 'combo') {
                            this.ifElseBranchUpdateFunction(0, () => {
                                {
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        if (isInitialRender) {
                                            let componentCall = new ComboSheet(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/SessionCanvas.ets", line: 317, col: 15 });
                                            ViewPU.create(componentCall);
                                            let paramsLambda = () => {
                                                return {};
                                            };
                                            componentCall.paramsGenerator_ = paramsLambda;
                                        }
                                        else {
                                            this.updateStateVarsOfChildByElmtId(elmtId, {});
                                        }
                                    }, { name: "ComboSheet" });
                                }
                            });
                        }
                        else {
                            this.ifElseBranchUpdateFunction(1, () => {
                                {
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        if (isInitialRender) {
                                            let componentCall = new ClipSheet(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/SessionCanvas.ets", line: 319, col: 15 });
                                            ViewPU.create(componentCall);
                                            let paramsLambda = () => {
                                                return {};
                                            };
                                            componentCall.paramsGenerator_ = paramsLambda;
                                        }
                                        else {
                                            this.updateStateVarsOfChildByElmtId(elmtId, {});
                                        }
                                    }, { name: "ClipSheet" });
                                }
                            });
                        }
                    }, If);
                    If.pop();
                    Column.pop();
                    Row.pop();
                });
            }
            // 断开二次确认
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            // 断开二次确认
            if (this.confirmOff === 1) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Column.create({ space: 14 });
                        Column.width('80%');
                        Column.padding(16);
                        Column.borderRadius(14);
                        Column.backgroundColor(this.tk().panel);
                    }, Column);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.session.confirmDisconnect'));
                        Text.fontSize(15);
                        Text.fontColor(this.tk().txt);
                        Text.textAlign(TextAlign.Center);
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create({ space: 12 });
                        Row.width('100%');
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Button.createWithLabel(t('mob.action.cancel'));
                        Button.layoutWeight(1);
                        Button.height(44);
                        Button.fontSize(14);
                        Button.backgroundColor(this.tk().panel2);
                        Button.fontColor(this.tk().txt);
                        Button.onClick(() => {
                            this.confirmOff = 0;
                        });
                    }, Button);
                    Button.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Button.createWithLabel(t('mob.dock.disconnect'));
                        Button.layoutWeight(1);
                        Button.height(44);
                        Button.fontSize(14);
                        Button.backgroundColor(SEM_BAD);
                        Button.onClick(() => this.doDisconnect());
                    }, Button);
                    Button.pop();
                    Row.pop();
                    Column.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        Stack.pop();
    }
    private infoRow(label: string, value: string, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (value.length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create({ space: 8 });
                        Row.width('100%');
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(label);
                        Text.fontSize(11);
                        Text.fontColor('#9ca3af');
                        Text.width(72);
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(value);
                        Text.fontSize(11);
                        Text.fontColor('#e5e7eb');
                        Text.maxLines(1);
                        Text.textOverflow({ overflow: TextOverflow.Ellipsis });
                        Text.layoutWeight(1);
                    }, Text);
                    Text.pop();
                    Row.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
        this.__reInitializeConsume__Internal('nav', "navStack");
        this.__storeRev.resetSource();
    }
}

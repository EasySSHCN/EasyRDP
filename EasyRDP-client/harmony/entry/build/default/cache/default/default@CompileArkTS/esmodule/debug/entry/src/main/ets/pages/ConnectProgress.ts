if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface ConnectProgress_Params {
    navStack?: NavPathStack;
    rtList?: RtSession[];
    rev?: number;
    rtKey?: number;
    showLog?: boolean;
    credLayer?: boolean;
    credUser?: string;
    credPass?: string;
    credSave?: boolean;
    tick?: number;
    entered?: boolean;
}
import { Rt, RtSession } from "@bundle:cn.easyrdp.client/entry/ets/common/session-runtime";
import { Store } from "@bundle:cn.easyrdp.client/entry/ets/common/profile-store";
import { failedStepOf, ERR_NLA, ERR_NETWORK } from "@bundle:cn.easyrdp.client/entry/ets/common/errormap";
import { t } from "@bundle:cn.easyrdp.client/entry/ets/common/i18n";
import { curTokens, SEM_BAD, SEM_OK, SZ_PAGE_PAD } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
import type { ThemeTokens } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
export class ConnectProgress extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__navStack = this.initializeConsume('nav', "navStack");
        this.__rtList = this.createStorageLink('rt.list', [], "rtList");
        this.__rev = this.createStorageProp('i18n.rev', 0, "rev");
        this.__rtKey = new ObservedPropertySimplePU(-1, this, "rtKey");
        this.__showLog = new ObservedPropertySimplePU(false, this, "showLog");
        this.__credLayer = new ObservedPropertySimplePU(false, this, "credLayer");
        this.__credUser = new ObservedPropertySimplePU('', this, "credUser");
        this.__credPass = new ObservedPropertySimplePU('', this, "credPass");
        this.__credSave = new ObservedPropertySimplePU(true, this, "credSave");
        this.__tick = new ObservedPropertySimplePU(0, this, "tick");
        this.entered = false;
        this.setInitiallyProvidedValue(params);
        this.declareWatch("rtList", this.onRtList);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: ConnectProgress_Params) {
        if (params.rtKey !== undefined) {
            this.rtKey = params.rtKey;
        }
        if (params.showLog !== undefined) {
            this.showLog = params.showLog;
        }
        if (params.credLayer !== undefined) {
            this.credLayer = params.credLayer;
        }
        if (params.credUser !== undefined) {
            this.credUser = params.credUser;
        }
        if (params.credPass !== undefined) {
            this.credPass = params.credPass;
        }
        if (params.credSave !== undefined) {
            this.credSave = params.credSave;
        }
        if (params.tick !== undefined) {
            this.tick = params.tick;
        }
        if (params.entered !== undefined) {
            this.entered = params.entered;
        }
    }
    updateStateVars(params: ConnectProgress_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__navStack.purgeDependencyOnElmtId(rmElmtId);
        this.__rtList.purgeDependencyOnElmtId(rmElmtId);
        this.__rev.purgeDependencyOnElmtId(rmElmtId);
        this.__rtKey.purgeDependencyOnElmtId(rmElmtId);
        this.__showLog.purgeDependencyOnElmtId(rmElmtId);
        this.__credLayer.purgeDependencyOnElmtId(rmElmtId);
        this.__credUser.purgeDependencyOnElmtId(rmElmtId);
        this.__credPass.purgeDependencyOnElmtId(rmElmtId);
        this.__credSave.purgeDependencyOnElmtId(rmElmtId);
        this.__tick.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__navStack.aboutToBeDeleted();
        this.__rtList.aboutToBeDeleted();
        this.__rev.aboutToBeDeleted();
        this.__rtKey.aboutToBeDeleted();
        this.__showLog.aboutToBeDeleted();
        this.__credLayer.aboutToBeDeleted();
        this.__credUser.aboutToBeDeleted();
        this.__credPass.aboutToBeDeleted();
        this.__credSave.aboutToBeDeleted();
        this.__tick.aboutToBeDeleted();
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
    private __rev: ObservedPropertyAbstractPU<number>;
    get rev() {
        return this.__rev.get();
    }
    set rev(newValue: number) {
        this.__rev.set(newValue);
    }
    private __rtKey: ObservedPropertySimplePU<number>;
    get rtKey() {
        return this.__rtKey.get();
    }
    set rtKey(newValue: number) {
        this.__rtKey.set(newValue);
    }
    private __showLog: ObservedPropertySimplePU<boolean>;
    get showLog() {
        return this.__showLog.get();
    }
    set showLog(newValue: boolean) {
        this.__showLog.set(newValue);
    }
    private __credLayer: ObservedPropertySimplePU<boolean>;
    get credLayer() {
        return this.__credLayer.get();
    }
    set credLayer(newValue: boolean) {
        this.__credLayer.set(newValue);
    }
    private __credUser: ObservedPropertySimplePU<string>;
    get credUser() {
        return this.__credUser.get();
    }
    set credUser(newValue: string) {
        this.__credUser.set(newValue);
    }
    private __credPass: ObservedPropertySimplePU<string>;
    get credPass() {
        return this.__credPass.get();
    }
    set credPass(newValue: string) {
        this.__credPass.set(newValue);
    }
    private __credSave: ObservedPropertySimplePU<boolean>;
    get credSave() {
        return this.__credSave.get();
    }
    set credSave(newValue: boolean) {
        this.__credSave.set(newValue);
    }
    private __tick: ObservedPropertySimplePU<number>;
    get tick() {
        return this.__tick.get();
    }
    set tick(newValue: number) {
        this.__tick.set(newValue);
    }
    private entered: boolean;
    /** R-真机修复（进度页冻结根因）：@StorageLink('rt.list') 在 build 内零消费 →
     *  ArkUI V1 不建立渲染依赖，ARC 循环期间页面冻结在首帧（恒显「网关握手 ●」）。
     *  onRtList 由 @Watch 保证回调（独立于 UI 绑定），tick 落为 @State 并在步骤
     *  ForEach key 中消费 → 每次会话事件强制步骤树重建、stepState 重算。 */
    onRtList(): void {
        this.tick = this.tick + 1;
        if (this.entered) {
            return;
        }
        const rt = Rt.rt(this.rtKey);
        if (rt !== null && rt.phase === 'active' && rt.frameCount > 0) {
            this.entered = true;
            this.navStack.replacePathByName('SessionCanvas', this.rtKey);
        }
    }
    private tk(): ThemeTokens {
        return curTokens();
    }
    aboutToAppear(): void {
        const p = this.navStack.getParamByName('ConnectProgress') as number | number[] | undefined;
        const k = Array.isArray(p) ? p[0] : p;
        this.rtKey = typeof k === 'number' ? k : parseInt(`${k ?? -1}`);
        const rt = Rt.rt(this.rtKey);
        if (rt !== null) {
            this.credUser = rt.user;
        }
    }
    private rt(): RtSession {
        const r = Rt.rt(this.rtKey);
        return r !== null ? r : new RtSession();
    }
    /** 当前推进到的步骤（0..6；6=完成）：由 phase/配置/错误推断 */
    private currentStep(): number {
        const rt = this.rt();
        if (rt.phase === 'active' && rt.frameCount > 0) {
            return 6;
        }
        if (rt.phase === 'error' || rt.phase === 'closed') {
            return failedStepOf(rt.errKey) >= 0 ? failedStepOf(rt.errKey) : 2;
        }
        if (rt.phase === 'connecting' || rt.phase === 'reconnecting') {
            const c = rt.connId.length > 0 ? Store.connById(rt.connId) : null;
            if (c !== null && c.gw.enabled && c.gw.addr.length > 0) {
                return 2; // 网关握手中
            }
            if (c !== null && (c.knock.preCmd.length > 0 || c.knock.knockd.length > 0
                || c.knock.spaKey.length > 0)) {
                return 1; // 敲门进行中
            }
            // R-真机修复：直连（无网关/敲门配置）不应标「网关握手」——引擎直连路径
            // TCP 之后即进入 TLS/NLA 阶段，推进到 NLA 步（0/1/2 由 stepState 视为已完成）
            return 3;
        }
        return 0;
    }
    private stepLabel(i: number): string {
        switch (i) {
            case 0:
                return t('mob.progress.step.resolve');
            case 1:
                return t('mob.progress.step.knock');
            case 2:
                return t('mob.progress.step.gateway');
            case 3:
                return t('mob.progress.step.nla');
            case 4:
                return t('mob.progress.step.negotiate');
            default:
                return t('mob.progress.step.firstFrame');
        }
    }
    private stepState(i: number): string {
        // done | active | pending | failed
        const cur = this.currentStep();
        const rt = this.rt();
        if (rt.phase === 'error' || rt.phase === 'closed') {
            if (i === cur && failedStepOf(rt.errKey) === i) {
                return 'failed';
            }
            return i < cur ? 'done' : 'pending';
        }
        if (i < cur) {
            return 'done';
        }
        if (i === cur) {
            return cur >= 6 ? 'done' : 'active';
        }
        return 'pending';
    }
    private stepDetail(i: number): string {
        const rt = this.rt();
        if (i === 0) {
            return `${rt.host}:${rt.port}`;
        }
        if (i === 2) {
            const c = rt.connId.length > 0 ? Store.connById(rt.connId) : null;
            return c !== null && c.gw.enabled && c.gw.addr.length > 0 ? c.gw.addr : '';
        }
        return '';
    }
    private retry(): void {
        const rt = Rt.rt(this.rtKey);
        if (rt === null) {
            return;
        }
        const pass = Store.connPass(getContext(this), rt.connId);
        Rt.stopArc(this.rtKey);
        Rt.connect(this.rtKey, pass, false);
    }
    private cancel(): void {
        Rt.stopArc(this.rtKey);
        Rt.disconnect(this.rtKey, 'progress cancel');
        this.navStack.pop();
    }
    private backToEdit(): void {
        const rt = Rt.rt(this.rtKey);
        if (rt !== null) {
            Rt.stopArc(this.rtKey);
            Rt.disconnect(this.rtKey, 'back to edit');
            if (rt.connId.length > 0) {
                this.navStack.replacePathByName('ConnectForm', rt.connId);
                return;
            }
        }
        this.navStack.pop();
    }
    private saveCred(): void {
        const rt = Rt.rt(this.rtKey);
        if (rt === null) {
            return;
        }
        if (this.credSave && rt.connId.length > 0) {
            const c = Store.connById(rt.connId);
            if (c !== null) {
                c.user = this.credUser;
                Store.upsertConn(c);
                Store.saveConnPass(getContext(this), rt.connId, this.credPass);
            }
        }
        this.credLayer = false;
        // 更新会话用户名后重试
        rt.user = this.credUser;
        this.retry();
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create();
            Stack.width('100%');
            Stack.height('100%');
            Stack.backgroundColor(this.tk().bg);
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.height('100%');
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 顶栏
            Row.create({ space: 8 });
            // 顶栏
            Row.width('100%');
            // 顶栏
            Row.padding({ left: 8, right: 8, top: 8 });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('←');
            Text.fontSize(20);
            Text.fontColor(this.tk().txt);
            Text.width(40);
            Text.height(40);
            Text.textAlign(TextAlign.Center);
            Text.onClick(() => this.cancel());
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.progress.connecting', [this.rt().name.length > 0 ? this.rt().name : this.rt().host]));
            Text.fontSize(17);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(this.tk().txt);
            Text.layoutWeight(1);
            Text.maxLines(1);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.progress.cancel'));
            Text.fontSize(14);
            Text.fontColor(this.tk().bad);
            Text.padding({ left: 12, right: 12, top: 8, bottom: 8 });
            Text.onClick(() => this.cancel());
        }, Text);
        Text.pop();
        // 顶栏
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 步骤列表
            Column.create({ space: 14 });
            // 步骤列表
            Column.width('100%');
            // 步骤列表
            Column.padding(SZ_PAGE_PAD);
            // 步骤列表
            Column.borderRadius(14);
            // 步骤列表
            Column.backgroundColor(this.tk().panel);
            // 步骤列表
            Column.margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 20 });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            ForEach.create();
            const forEachItemGenFunction = _item => {
                const i = _item;
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Row.create({ space: 12 });
                    Row.width('100%');
                }, Row);
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    If.create();
                    // 状态图标
                    if (this.stepState(i) === 'done') {
                        this.ifElseBranchUpdateFunction(0, () => {
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Text.create('✓');
                                Text.fontSize(16);
                                Text.fontColor(SEM_OK);
                                Text.width(26);
                                Text.textAlign(TextAlign.Center);
                            }, Text);
                            Text.pop();
                        });
                    }
                    else if (this.stepState(i) === 'failed') {
                        this.ifElseBranchUpdateFunction(1, () => {
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Text.create('✕');
                                Text.fontSize(16);
                                Text.fontColor(SEM_BAD);
                                Text.width(26);
                                Text.textAlign(TextAlign.Center);
                            }, Text);
                            Text.pop();
                        });
                    }
                    else if (this.stepState(i) === 'active') {
                        this.ifElseBranchUpdateFunction(2, () => {
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Text.create('●');
                                Text.fontSize(16);
                                Text.fontColor(this.tk().acc);
                                Text.width(26);
                                Text.textAlign(TextAlign.Center);
                            }, Text);
                            Text.pop();
                        });
                    }
                    else {
                        this.ifElseBranchUpdateFunction(3, () => {
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Text.create('○');
                                Text.fontSize(16);
                                Text.fontColor(this.tk().sub);
                                Text.width(26);
                                Text.textAlign(TextAlign.Center);
                            }, Text);
                            Text.pop();
                        });
                    }
                }, If);
                If.pop();
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Column.create({ space: 2 });
                    Column.alignItems(HorizontalAlign.Start);
                    Column.layoutWeight(1);
                }, Column);
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Text.create(this.stepLabel(i));
                    Text.fontSize(15);
                    Text.fontColor(this.stepState(i) === 'failed' ? SEM_BAD
                        : (this.stepState(i) === 'pending' ? this.tk().sub : this.tk().txt));
                    Text.maxLines(2);
                }, Text);
                Text.pop();
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    If.create();
                    if (this.stepDetail(i).length > 0) {
                        this.ifElseBranchUpdateFunction(0, () => {
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Text.create(this.stepDetail(i));
                                Text.fontSize(12);
                                Text.fontColor(this.tk().sub);
                                Text.maxLines(1);
                                Text.textOverflow({ overflow: TextOverflow.Ellipsis });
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
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    If.create();
                    if (this.stepState(i) === 'failed' && this.rt().errText.length > 0) {
                        this.ifElseBranchUpdateFunction(0, () => {
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Text.create(this.rt().errText);
                                Text.fontSize(12);
                                Text.fontColor(SEM_BAD);
                                Text.width('100%');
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
                Column.pop();
                Row.pop();
            };
            this.forEachUpdateFunction(elmtId, [0, 1, 2, 3, 4, 5], forEachItemGenFunction, (i: number) => `${i}:${this.stepState(i)}:${this.tick}`, false, false);
        }, ForEach);
        ForEach.pop();
        // 步骤列表
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            // 状态/错误区（R-真机修复：ARC 重连循环 phase=reconnecting 也呈现失败区，
            // 此前仅在 error/closed 显示——引擎快速失败 + ARC 轮转时失败 UI 永不出现）
            if (this.rt().phase === 'error' || this.rt().phase === 'closed'
                || (this.rt().phase === 'reconnecting' && this.rt().arcAttempt > 0)) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Column.create({ space: 10 });
                        Column.width('100%');
                        Column.padding(SZ_PAGE_PAD);
                    }, Column);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.progress.failed'));
                        Text.fontSize(14);
                        Text.fontWeight(FontWeight.Medium);
                        Text.fontColor(SEM_BAD);
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        If.create();
                        // R-真机排查：引擎 s:closed 原始 reason（含 FreeRDP last_error 码）直显取证
                        if (this.rt().errRaw.length > 0) {
                            this.ifElseBranchUpdateFunction(0, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create(this.rt().errRaw);
                                    Text.fontSize(11);
                                    Text.fontColor(this.tk().sub);
                                    Text.width('100%');
                                    Text.maxLines(3);
                                    Text.textOverflow({ overflow: TextOverflow.Ellipsis });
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
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create({ space: 10 });
                        Row.width('100%');
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Button.createWithChild();
                        Button.layoutWeight(1);
                        Button.height(44);
                        Button.backgroundColor(this.tk().acc);
                        Button.onClick(() => this.retry());
                    }, Button);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.progress.retry'));
                        Text.fontSize(14);
                        Text.maxFontSize(14);
                        Text.minFontSize(12);
                        Text.maxLines(1);
                        Text.fontColor('#ffffff');
                    }, Text);
                    Text.pop();
                    Button.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Button.createWithChild();
                        Button.layoutWeight(1);
                        Button.height(44);
                        Button.backgroundColor(this.tk().panel2);
                        Button.onClick(() => {
                            this.showLog = !this.showLog;
                        });
                    }, Button);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.progress.viewLog'));
                        Text.fontSize(14);
                        Text.maxFontSize(14);
                        Text.minFontSize(12);
                        Text.maxLines(1);
                        Text.fontColor(this.tk().txt);
                    }, Text);
                    Text.pop();
                    Button.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Button.createWithChild();
                        Button.layoutWeight(1.4);
                        Button.height(44);
                        Button.backgroundColor(this.tk().panel2);
                        Button.onClick(() => this.backToEdit());
                    }, Button);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.progress.backEdit'));
                        Text.fontSize(14);
                        Text.maxFontSize(14);
                        Text.minFontSize(12);
                        Text.maxLines(1);
                        Text.fontColor(this.tk().txt);
                    }, Text);
                    Text.pop();
                    Button.pop();
                    Row.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        If.create();
                        // NLA 凭据缺失 → 补填层入口
                        if (this.rt().errKey === ERR_NLA || this.rt().errKey === ERR_NETWORK) {
                            this.ifElseBranchUpdateFunction(0, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Button.createWithLabel(t('mob.creds.title'));
                                    Button.width('100%');
                                    Button.height(44);
                                    Button.fontSize(14);
                                    Button.backgroundColor(this.tk().panel);
                                    Button.fontColor(this.tk().txt);
                                    Button.border({ width: 1, color: this.tk().line });
                                    Button.onClick(() => {
                                        this.credLayer = true;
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
                    Column.pop();
                });
            }
            else if (this.rt().phase === 'active') {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.progress.ok'));
                        Text.fontSize(14);
                        Text.fontColor(SEM_OK);
                        Text.margin({ top: 24 });
                    }, Text);
                    Text.pop();
                });
            }
            // 日志区
            else {
                this.ifElseBranchUpdateFunction(2, () => {
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            // 日志区
            if (this.showLog) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        List.create({ space: 1 });
                        List.width('92%');
                        List.height(160);
                        List.backgroundColor(this.tk().panel);
                        List.borderRadius(10);
                        List.padding(8);
                        List.margin({ top: 12 });
                    }, List);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        ForEach.create();
                        const forEachItemGenFunction = (_item, idx: number) => {
                            const line = _item;
                            {
                                const itemCreation = (elmtId, isInitialRender) => {
                                    ViewStackProcessor.StartGetAccessRecordingFor(elmtId);
                                    ListItem.create(deepRenderFunction, true);
                                    if (!isInitialRender) {
                                        ListItem.pop();
                                    }
                                    ViewStackProcessor.StopGetAccessRecording();
                                };
                                const itemCreation2 = (elmtId, isInitialRender) => {
                                    ListItem.create(deepRenderFunction, true);
                                };
                                const deepRenderFunction = (elmtId, isInitialRender) => {
                                    itemCreation(elmtId, isInitialRender);
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        Text.create(line);
                                        Text.fontSize(10);
                                        Text.fontColor(this.tk().sub);
                                    }, Text);
                                    Text.pop();
                                    ListItem.pop();
                                };
                                this.observeComponentCreation2(itemCreation2, ListItem);
                                ListItem.pop();
                            }
                        };
                        this.forEachUpdateFunction(elmtId, Rt.logLines.slice(-60), forEachItemGenFunction, (line: string, idx: number) => `${idx}-${line.substring(0, 20)}`, true, true);
                    }, ForEach);
                    ForEach.pop();
                    List.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            // 凭据补填层（M9 NLA 层）
            if (this.credLayer) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Column.create();
                        Column.width('100%');
                        Column.height('100%');
                    }, Column);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Blank.create();
                        Blank.opacity(0.5);
                        Blank.backgroundColor('#000000');
                        Blank.onClick(() => {
                            this.credLayer = false;
                        });
                    }, Blank);
                    Blank.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Column.create({ space: 12 });
                        Column.width('100%');
                        Column.padding(16);
                        Column.borderRadius({ topLeft: 16, topRight: 16 });
                        Column.backgroundColor(this.tk().panel);
                    }, Column);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.creds.title'));
                        Text.fontSize(16);
                        Text.fontWeight(FontWeight.Medium);
                        Text.fontColor(this.tk().txt);
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        TextInput.create({ text: this.credUser, placeholder: t('form.label.username') });
                        TextInput.height(44);
                        TextInput.fontSize(14);
                        TextInput.backgroundColor(this.tk().panel2);
                        TextInput.fontColor(this.tk().txt);
                        TextInput.onChange((v: string) => {
                            this.credUser = v;
                        });
                    }, TextInput);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        TextInput.create({ text: this.credPass, placeholder: t('form.label.password') });
                        TextInput.height(44);
                        TextInput.fontSize(14);
                        TextInput.type(InputType.Password);
                        TextInput.backgroundColor(this.tk().panel2);
                        TextInput.fontColor(this.tk().txt);
                        TextInput.onChange((v: string) => {
                            this.credPass = v;
                        });
                    }, TextInput);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create({ space: 8 });
                        Row.width('100%');
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Checkbox.create();
                        Checkbox.select(this.credSave);
                        Checkbox.selectedColor(this.tk().acc);
                        Checkbox.onChange((on: boolean) => {
                            this.credSave = on;
                        });
                    }, Checkbox);
                    Checkbox.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.creds.save'));
                        Text.fontSize(13);
                        Text.fontColor(this.tk().txt);
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Blank.create();
                    }, Blank);
                    Blank.pop();
                    Row.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Button.createWithLabel(t('mob.progress.retry'));
                        Button.width('100%');
                        Button.height(46);
                        Button.fontSize(15);
                        Button.backgroundColor(this.tk().acc);
                        Button.onClick(() => this.saveCred());
                    }, Button);
                    Button.pop();
                    Column.pop();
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
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
        this.__reInitializeConsume__Internal('nav', "navStack");
        this.__rev.resetSource();
    }
}

if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface FpsBadge_Params {
    rtList?: RtSession[];
    activeKey?: number;
    storeRev?: number;
}
interface CanvasView_Params {
    rtList?: RtSession[];
    activeKey?: number;
    fill?: boolean;
    storeRev?: number;
    canvasW?: number;
    canvasH?: number;
}
import { Rt, RtSession } from "@bundle:cn.easyrdp.client/entry/ets/common/session-runtime";
import { Store } from "@bundle:cn.easyrdp.client/entry/ets/common/profile-store";
import { t } from "@bundle:cn.easyrdp.client/entry/ets/common/i18n";
import { SEM_WARN, RDP_STAGE } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
export class CanvasView extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__rtList = this.createStorageLink('rt.list', [], "rtList");
        this.__activeKey = this.createStorageLink('rt.active', -1, "activeKey");
        this.fill = false;
        this.__storeRev = this.createStorageProp('store.rev', 0, "storeRev");
        this.__canvasW = this.createStorageLink('canvas.w', 0, "canvasW");
        this.__canvasH = this.createStorageLink('canvas.h', 0, "canvasH");
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: CanvasView_Params) {
        if (params.fill !== undefined) {
            this.fill = params.fill;
        }
    }
    updateStateVars(params: CanvasView_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__rtList.purgeDependencyOnElmtId(rmElmtId);
        this.__activeKey.purgeDependencyOnElmtId(rmElmtId);
        this.__storeRev.purgeDependencyOnElmtId(rmElmtId);
        this.__canvasW.purgeDependencyOnElmtId(rmElmtId);
        this.__canvasH.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__rtList.aboutToBeDeleted();
        this.__activeKey.aboutToBeDeleted();
        this.__storeRev.aboutToBeDeleted();
        this.__canvasW.aboutToBeDeleted();
        this.__canvasH.aboutToBeDeleted();
        SubscriberManager.Get().delete(this.id__());
        this.aboutToBeDeletedInternal();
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
    private fill: boolean; // true=横屏铺满；false=竖屏 letterbox
    private __storeRev: ObservedPropertyAbstractPU<number>;
    get storeRev() {
        return this.__storeRev.get();
    }
    set storeRev(newValue: number) {
        this.__storeRev.set(newValue);
    }
    // R-真机修复 P1（绘制定位确定性）：画布尺寸状态化消费——onAreaChange 晚于组件
    // 首建时，尺寸就绪即驱动 frameRect 分支重定位（此前 fr() 读 Rt 普通字段无 UI
    // 依赖，首建回退分支后永不更新 = 绘制停留在旧渲染位置）
    private __canvasW: ObservedPropertyAbstractPU<number>;
    get canvasW() {
        return this.__canvasW.get();
    }
    set canvasW(newValue: number) {
        this.__canvasW.set(newValue);
    }
    private __canvasH: ObservedPropertyAbstractPU<number>;
    get canvasH() {
        return this.__canvasH.get();
    }
    set canvasH(newValue: number) {
        this.__canvasH.set(newValue);
    }
    private rt(): RtSession {
        const r = this.rtList.find((x: RtSession): boolean => x.key === this.activeKey);
        return r !== undefined ? r : new RtSession();
    }
    /** 画面显示区（R-真机修复 P1 映射对齐）：与 mapToRemote 共用 Rt.frameRect 单一来源 */
    private fr(): number[] {
        return Rt.frameRect(this.rt());
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create({ alignContent: Alignment.Center });
            Stack.width(this.fill ? '100%' : '96%');
            Stack.height(this.fill ? '100%' : undefined);
            Stack.aspectRatio(this.fill ? undefined : 16 / 9);
            Stack.layoutWeight(this.fill ? 1 : 0);
            Stack.backgroundColor(RDP_STAGE);
            Stack.borderRadius(this.fill ? 0 : 8);
            Stack.clip(true);
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create({ alignContent: Alignment.Bottom });
            Stack.width('100%');
            Stack.height('100%');
            Stack.onTouch((ev: TouchEvent) => {
                const rt = this.rt();
                if (rt.id > 0) {
                    Rt.handleTouch(rt, ev);
                }
            });
            Stack.onAreaChange((_o: Area, n: Area) => {
                Rt.setCanvasSize(typeof n.width === 'number' ? n.width : 0, typeof n.height === 'number' ? n.height : 0);
                // R-真机排查：画布尺寸就绪打点（frameRect 绘制/映射共用参数即定）
                const f = Rt.frameRect(this.rt());
                Rt.log(`canvas-view onAreaChange ${typeof n.width === 'number' ? n.width : 0}x` +
                    `${typeof n.height === 'number' ? n.height : 0}` +
                    ` fr=(ox=${f[0].toFixed(1)},oy=${f[1].toFixed(1)},dw=${f[3].toFixed(1)},dh=${f[4].toFixed(1)})`);
            });
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 视图变换双层：内层 scale → 外层 translate（应用顺序固定）
            Stack.create({ alignContent: Alignment.Center });
            // 视图变换双层：内层 scale → 外层 translate（应用顺序固定）
            Stack.width('100%');
            // 视图变换双层：内层 scale → 外层 translate（应用顺序固定）
            Stack.height('100%');
            // 视图变换双层：内层 scale → 外层 translate（应用顺序固定）
            Stack.translate({ x: this.rt().vOffsetX, y: this.rt().vOffsetY });
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create({ alignContent: Alignment.Center });
            Stack.width('100%');
            Stack.height('100%');
            Stack.scale({ x: this.rt().vscale, y: this.rt().vscale });
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.rt().frameUrl.length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        // R-真机修复 P1（映射对齐·单一来源）：画面绘制 frameRect 显式定位/尺寸；
                        // this.canvasW/canvasH（@StorageLink）出现在 build 表达式中 = 确定性重绘锚
                        Image.create(this.rt().frameUrl);
                        // R-真机修复 P1（映射对齐·单一来源）：画面绘制 frameRect 显式定位/尺寸；
                        // this.canvasW/canvasH（@StorageLink）出现在 build 表达式中 = 确定性重绘锚
                        Image.objectFit(ImageFit.Contain);
                        // R-真机修复 P1（映射对齐·单一来源）：画面绘制 frameRect 显式定位/尺寸；
                        // this.canvasW/canvasH（@StorageLink）出现在 build 表达式中 = 确定性重绘锚
                        Image.width(this.canvasW > 0 && this.canvasH > 0 ? this.fr()[3] : '100%');
                        // R-真机修复 P1（映射对齐·单一来源）：画面绘制 frameRect 显式定位/尺寸；
                        // this.canvasW/canvasH（@StorageLink）出现在 build 表达式中 = 确定性重绘锚
                        Image.height(this.canvasW > 0 && this.canvasH > 0 ? this.fr()[4] : '100%');
                        // R-真机修复 P1（映射对齐·单一来源）：画面绘制 frameRect 显式定位/尺寸；
                        // this.canvasW/canvasH（@StorageLink）出现在 build 表达式中 = 确定性重绘锚
                        Image.position({
                            x: this.canvasW > 0 && this.canvasH > 0 ? this.fr()[0] : 0,
                            y: this.canvasW > 0 && this.canvasH > 0 ? this.fr()[1] : 0
                        });
                    }, Image);
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Column.create({ space: 8 });
                    }, Column);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(this.rt().phase === 'connecting' ? '🟡 …'
                            : (this.rt().phase === 'reconnecting' ? `🟡 ${this.rt().arcText}` : '🖥️'));
                        Text.fontSize(14);
                        Text.fontColor('#6b7280');
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        If.create();
                        if (this.rt().phase === 'idle') {
                            this.ifElseBranchUpdateFunction(0, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create(t('mob.err.disconnected'));
                                    Text.fontSize(11);
                                    Text.fontColor('#4b5563');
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
                });
            }
        }, If);
        If.pop();
        Stack.pop();
        // 视图变换双层：内层 scale → 外层 translate（应用顺序固定）
        Stack.pop();
        Stack.pop();
        Stack.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
        this.__storeRev.resetSource();
    }
}
export class FpsBadge extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__rtList = this.createStorageLink('rt.list', [], "rtList");
        this.__activeKey = this.createStorageLink('rt.active', -1, "activeKey");
        this.__storeRev = this.createStorageProp('store.rev', 0, "storeRev");
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: FpsBadge_Params) {
    }
    updateStateVars(params: FpsBadge_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__rtList.purgeDependencyOnElmtId(rmElmtId);
        this.__activeKey.purgeDependencyOnElmtId(rmElmtId);
        this.__storeRev.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__rtList.aboutToBeDeleted();
        this.__activeKey.aboutToBeDeleted();
        this.__storeRev.aboutToBeDeleted();
        SubscriberManager.Get().delete(this.id__());
        this.aboutToBeDeletedInternal();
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
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            // R-复审 P1：真正消费 settings.fpsBadge —— 此前该开关只写 preferences 无人读取，
            // 「会话 → 帧率角标」开关点了没反应（角标恒显）。storeRev 依赖保证切换后即时刷新。
            if (Store.settings.fpsBadge && this.rt().phase === 'active'
                && this.rt().fpsText.length > 0 && this.rt().fpsText !== '-') {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.fps.badge', [this.rt().fpsText]));
                        Text.fontSize(10);
                        Text.fontColor(SEM_WARN);
                        Text.padding({ left: 6, right: 6, top: 2, bottom: 2 });
                        Text.borderRadius(6);
                        Text.backgroundColor('rgba(0,0,0,0.45)');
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
    }
    private rt(): RtSession {
        const r = this.rtList.find((x: RtSession): boolean => x.key === this.activeKey);
        return r !== undefined ? r : new RtSession();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
        this.__storeRev.resetSource();
    }
}

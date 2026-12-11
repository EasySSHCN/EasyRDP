if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface ToolDock_Params {
    rtList?: RtSession[];
    activeKey?: number;
    kbOn?: boolean;
    drawerOn?: boolean;
    sheetKind?: string;
    onToggleKb?: () => void;
    onOpenCombo?: () => void;
    onOpenClip?: () => void;
    onDisconnect?: () => void;
}
import { Rt, RtSession } from "@bundle:cn.easyrdp.client/entry/ets/common/session-runtime";
import { t } from "@bundle:cn.easyrdp.client/entry/ets/common/i18n";
import promptAction from "@ohos:promptAction";
import { curTokens } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
import type { ThemeTokens } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
export class ToolDock extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__rtList = this.createStorageLink('rt.list', [], "rtList");
        this.__activeKey = this.createStorageLink('rt.active', -1, "activeKey");
        this.__kbOn = new SynchedPropertySimpleOneWayPU(params.kbOn, this, "kbOn");
        this.__drawerOn = new SynchedPropertySimpleOneWayPU(params.drawerOn, this, "drawerOn");
        this.__sheetKind = new SynchedPropertySimpleOneWayPU(params.sheetKind, this, "sheetKind");
        this.onToggleKb = () => {
        };
        this.onOpenCombo = () => {
        };
        this.onOpenClip = () => {
        };
        this.onDisconnect = () => {
        };
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: ToolDock_Params) {
        if (params.kbOn === undefined) {
            this.__kbOn.set(false);
        }
        if (params.drawerOn === undefined) {
            this.__drawerOn.set(false);
        }
        if (params.sheetKind === undefined) {
            this.__sheetKind.set('');
        }
        if (params.onToggleKb !== undefined) {
            this.onToggleKb = params.onToggleKb;
        }
        if (params.onOpenCombo !== undefined) {
            this.onOpenCombo = params.onOpenCombo;
        }
        if (params.onOpenClip !== undefined) {
            this.onOpenClip = params.onOpenClip;
        }
        if (params.onDisconnect !== undefined) {
            this.onDisconnect = params.onDisconnect;
        }
    }
    updateStateVars(params: ToolDock_Params) {
        this.__kbOn.reset(params.kbOn);
        this.__drawerOn.reset(params.drawerOn);
        this.__sheetKind.reset(params.sheetKind);
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__rtList.purgeDependencyOnElmtId(rmElmtId);
        this.__activeKey.purgeDependencyOnElmtId(rmElmtId);
        this.__kbOn.purgeDependencyOnElmtId(rmElmtId);
        this.__drawerOn.purgeDependencyOnElmtId(rmElmtId);
        this.__sheetKind.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__rtList.aboutToBeDeleted();
        this.__activeKey.aboutToBeDeleted();
        this.__kbOn.aboutToBeDeleted();
        this.__drawerOn.aboutToBeDeleted();
        this.__sheetKind.aboutToBeDeleted();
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
    private rt(): RtSession {
        const r = this.rtList.find((x: RtSession): boolean => x.key === this.activeKey);
        return r !== undefined ? r : new RtSession();
    }
    private __kbOn: SynchedPropertySimpleOneWayPU<boolean>;
    get kbOn() {
        return this.__kbOn.get();
    }
    set kbOn(newValue: boolean) {
        this.__kbOn.set(newValue);
    }
    private __drawerOn: SynchedPropertySimpleOneWayPU<boolean>;
    get drawerOn() {
        return this.__drawerOn.get();
    }
    set drawerOn(newValue: boolean) {
        this.__drawerOn.set(newValue);
    }
    private __sheetKind: SynchedPropertySimpleOneWayPU<string>; // '' | combo | clip
    get sheetKind() {
        return this.__sheetKind.get();
    }
    set sheetKind(newValue: string) {
        this.__sheetKind.set(newValue);
    }
    private onToggleKb: () => void;
    private onOpenCombo: () => void;
    private onOpenClip: () => void;
    private onDisconnect: () => void;
    private tk(): ThemeTokens {
        return curTokens();
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 8 });
            Row.padding({ left: 10, right: 10, top: 6, bottom: 6 });
            Row.borderRadius(16);
            Row.backgroundColor('rgba(0,0,0,0.55)');
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // ⌨ 软键盘
            Text.create('⌨');
            // ⌨ 软键盘
            Text.fontSize(18);
            // ⌨ 软键盘
            Text.fontColor(this.kbOn ? '#ffffff' : this.tk().txt);
            // ⌨ 软键盘
            Text.width(44);
            // ⌨ 软键盘
            Text.height(44);
            // ⌨ 软键盘
            Text.textAlign(TextAlign.Center);
            // ⌨ 软键盘
            Text.borderRadius(10);
            // ⌨ 软键盘
            Text.backgroundColor(this.kbOn ? this.tk().acc : this.tk().panel);
            globalThis.Gesture.create(GesturePriority.Low);
            LongPressGesture.create();
            LongPressGesture.onAction(() => {
                promptAction.showToast({ message: t('mob.dock.kbd'), duration: 1500 });
            });
            LongPressGesture.pop();
            globalThis.Gesture.pop();
            // ⌨ 软键盘
            Text.onClick(() => this.onToggleKb());
        }, Text);
        // ⌨ 软键盘
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // ⊞ 组合键
            Text.create('⊞');
            // ⊞ 组合键
            Text.fontSize(18);
            // ⊞ 组合键
            Text.fontColor(this.sheetKind === 'combo' ? '#ffffff' : this.tk().txt);
            // ⊞ 组合键
            Text.width(44);
            // ⊞ 组合键
            Text.height(44);
            // ⊞ 组合键
            Text.textAlign(TextAlign.Center);
            // ⊞ 组合键
            Text.borderRadius(10);
            // ⊞ 组合键
            Text.backgroundColor(this.sheetKind === 'combo' ? this.tk().acc : this.tk().panel);
            globalThis.Gesture.create(GesturePriority.Low);
            LongPressGesture.create();
            LongPressGesture.onAction(() => {
                promptAction.showToast({ message: t('mob.dock.combo'), duration: 1500 });
            });
            LongPressGesture.pop();
            globalThis.Gesture.pop();
            // ⊞ 组合键
            Text.onClick(() => this.onOpenCombo());
        }, Text);
        // ⊞ 组合键
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 📋 剪贴板
            Text.create('📋');
            // 📋 剪贴板
            Text.fontSize(17);
            // 📋 剪贴板
            Text.fontColor(this.tk().txt);
            // 📋 剪贴板
            Text.width(44);
            // 📋 剪贴板
            Text.height(44);
            // 📋 剪贴板
            Text.textAlign(TextAlign.Center);
            // 📋 剪贴板
            Text.borderRadius(10);
            // 📋 剪贴板
            Text.backgroundColor(this.sheetKind === 'clip' ? this.tk().acc : this.tk().panel);
            globalThis.Gesture.create(GesturePriority.Low);
            LongPressGesture.create();
            LongPressGesture.onAction(() => {
                promptAction.showToast({ message: t('mob.dock.clip'), duration: 1500 });
            });
            LongPressGesture.pop();
            globalThis.Gesture.pop();
            // 📋 剪贴板
            Text.onClick(() => this.onOpenClip());
        }, Text);
        // 📋 剪贴板
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 👆 触控模式（直接/触控板切换）
            Text.create(Rt.pointerMode ? '🖱️' : '👆');
            // 👆 触控模式（直接/触控板切换）
            Text.fontSize(17);
            // 👆 触控模式（直接/触控板切换）
            Text.fontColor(Rt.pointerMode ? '#ffffff' : this.tk().txt);
            // 👆 触控模式（直接/触控板切换）
            Text.width(44);
            // 👆 触控模式（直接/触控板切换）
            Text.height(44);
            // 👆 触控模式（直接/触控板切换）
            Text.textAlign(TextAlign.Center);
            // 👆 触控模式（直接/触控板切换）
            Text.borderRadius(10);
            // 👆 触控模式（直接/触控板切换）
            Text.backgroundColor(Rt.pointerMode ? this.tk().acc : this.tk().panel);
            globalThis.Gesture.create(GesturePriority.Low);
            LongPressGesture.create();
            LongPressGesture.onAction(() => {
                promptAction.showToast({
                    message: Rt.pointerMode ? t('mob.touch.trackpad') : t('mob.touch.direct'),
                    duration: 1500
                });
            });
            LongPressGesture.pop();
            globalThis.Gesture.pop();
            // 👆 触控模式（直接/触控板切换）
            Text.onClick(() => {
                Rt.pointerMode = !Rt.pointerMode;
                promptAction.showToast({
                    message: Rt.pointerMode ? t('mob.touch.trackpad') : t('mob.touch.direct'),
                    duration: 1200
                });
            });
        }, Text);
        // 👆 触控模式（直接/触控板切换）
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // ⛶ 适应屏幕
            Text.create('⛶');
            // ⛶ 适应屏幕
            Text.fontSize(18);
            // ⛶ 适应屏幕
            Text.fontColor(this.rt().zoomed ? '#ffffff' : this.tk().txt);
            // ⛶ 适应屏幕
            Text.width(44);
            // ⛶ 适应屏幕
            Text.height(44);
            // ⛶ 适应屏幕
            Text.textAlign(TextAlign.Center);
            // ⛶ 适应屏幕
            Text.borderRadius(10);
            // ⛶ 适应屏幕
            Text.backgroundColor(this.rt().zoomed ? this.tk().acc : this.tk().panel);
            globalThis.Gesture.create(GesturePriority.Low);
            LongPressGesture.create();
            LongPressGesture.onAction(() => {
                promptAction.showToast({ message: t('mob.dock.fit'), duration: 1500 });
            });
            LongPressGesture.pop();
            globalThis.Gesture.pop();
            // ⛶ 适应屏幕
            Text.onClick(() => Rt.resetView(this.rt()));
        }, Text);
        // ⛶ 适应屏幕
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 📷 截图
            Text.create('📷');
            // 📷 截图
            Text.fontSize(17);
            // 📷 截图
            Text.fontColor(this.tk().txt);
            // 📷 截图
            Text.width(44);
            // 📷 截图
            Text.height(44);
            // 📷 截图
            Text.textAlign(TextAlign.Center);
            // 📷 截图
            Text.borderRadius(10);
            // 📷 截图
            Text.backgroundColor(this.tk().panel);
            globalThis.Gesture.create(GesturePriority.Low);
            LongPressGesture.create();
            LongPressGesture.onAction(() => {
                promptAction.showToast({ message: t('mob.dock.screenshot'), duration: 1500 });
            });
            LongPressGesture.pop();
            globalThis.Gesture.pop();
            // 📷 截图
            Text.onClick(() => {
                const p = Rt.snapshot(this.rt());
                if (p.length > 0) {
                    promptAction.showToast({ message: t('mob.shot.saved', [p]), duration: 2500 });
                }
            });
        }, Text);
        // 📷 截图
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // ⏻ 断开（确认由 SessionCanvas 二次确认层处理）
            Text.create('⏻');
            // ⏻ 断开（确认由 SessionCanvas 二次确认层处理）
            Text.fontSize(18);
            // ⏻ 断开（确认由 SessionCanvas 二次确认层处理）
            Text.fontColor('#ffffff');
            // ⏻ 断开（确认由 SessionCanvas 二次确认层处理）
            Text.width(44);
            // ⏻ 断开（确认由 SessionCanvas 二次确认层处理）
            Text.height(44);
            // ⏻ 断开（确认由 SessionCanvas 二次确认层处理）
            Text.textAlign(TextAlign.Center);
            // ⏻ 断开（确认由 SessionCanvas 二次确认层处理）
            Text.borderRadius(10);
            // ⏻ 断开（确认由 SessionCanvas 二次确认层处理）
            Text.backgroundColor('#b91c1c');
            globalThis.Gesture.create(GesturePriority.Low);
            LongPressGesture.create();
            LongPressGesture.onAction(() => {
                promptAction.showToast({ message: t('mob.dock.disconnect'), duration: 1500 });
            });
            LongPressGesture.pop();
            globalThis.Gesture.pop();
            // ⏻ 断开（确认由 SessionCanvas 二次确认层处理）
            Text.onClick(() => this.onDisconnect());
        }, Text);
        // ⏻ 断开（确认由 SessionCanvas 二次确认层处理）
        Text.pop();
        Row.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
    }
}

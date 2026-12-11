if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface ComboSheet_Params {
    rtList?: RtSession[];
    activeKey?: number;
    storeRev?: number;
    recMods?: number[];
    recMain?: string;
    recName?: string;
    recOpen?: boolean;
}
import { Store } from "@bundle:cn.easyrdp.client/entry/ets/common/profile-store";
import type { CustomCombo } from "@bundle:cn.easyrdp.client/entry/ets/common/profile-store";
import { Rt, RtSession } from "@bundle:cn.easyrdp.client/entry/ets/common/session-runtime";
import { t } from "@bundle:cn.easyrdp.client/entry/ets/common/i18n";
import { ACC_COMBO, curTokens, SZ_TOUCH_MIN } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
import type { ThemeTokens } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
/** Win 系列预置（桌面 SAS 菜单全集） */
interface ComboPreset {
    label: string;
    mods: number[];
    key: number;
}
const PRESETS: ComboPreset[] = [
    { label: 'Win', mods: [], key: 0x5B },
    { label: 'Win+D', mods: [0x5B], key: 0x44 },
    { label: 'Win+E', mods: [0x5B], key: 0x45 },
    { label: 'Win+R', mods: [0x5B], key: 0x52 },
    { label: 'Win+L', mods: [0x5B], key: 0x4C },
    { label: 'Alt+Tab', mods: [0x12], key: 0x09 },
    { label: 'Ctrl+Shift+Esc', mods: [0x11, 0x10], key: 0x2B }
];
const MOD_CHIPS: string[] = ['Ctrl', 'Alt', 'Shift', 'Win'];
const MOD_VKS: number[] = [0x11, 0x12, 0x10, 0x5B];
/** 主键录入 chips（字母 + 常用控制键） */
const MAIN_KEYS: string[] = [
    'A', 'B', 'C', 'D', 'E', 'F', 'R', 'L', 'S', 'V', 'X', 'P',
    'Tab', 'Esc', 'Del', 'Space', 'Enter', 'F4'
];
export class ComboSheet extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__rtList = this.createStorageLink('rt.list', [], "rtList");
        this.__activeKey = this.createStorageLink('rt.active', -1, "activeKey");
        this.__storeRev = this.createStorageProp('store.rev', 0, "storeRev");
        this.__recMods = new ObservedPropertyObjectPU([], this, "recMods");
        this.__recMain = new ObservedPropertySimplePU('', this, "recMain");
        this.__recName = new ObservedPropertySimplePU('', this, "recName");
        this.__recOpen = new ObservedPropertySimplePU(false, this, "recOpen");
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: ComboSheet_Params) {
        if (params.recMods !== undefined) {
            this.recMods = params.recMods;
        }
        if (params.recMain !== undefined) {
            this.recMain = params.recMain;
        }
        if (params.recName !== undefined) {
            this.recName = params.recName;
        }
        if (params.recOpen !== undefined) {
            this.recOpen = params.recOpen;
        }
    }
    updateStateVars(params: ComboSheet_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__rtList.purgeDependencyOnElmtId(rmElmtId);
        this.__activeKey.purgeDependencyOnElmtId(rmElmtId);
        this.__storeRev.purgeDependencyOnElmtId(rmElmtId);
        this.__recMods.purgeDependencyOnElmtId(rmElmtId);
        this.__recMain.purgeDependencyOnElmtId(rmElmtId);
        this.__recName.purgeDependencyOnElmtId(rmElmtId);
        this.__recOpen.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__rtList.aboutToBeDeleted();
        this.__activeKey.aboutToBeDeleted();
        this.__storeRev.aboutToBeDeleted();
        this.__recMods.aboutToBeDeleted();
        this.__recMain.aboutToBeDeleted();
        this.__recName.aboutToBeDeleted();
        this.__recOpen.aboutToBeDeleted();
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
    private __storeRev: ObservedPropertyAbstractPU<number>;
    get storeRev() {
        return this.__storeRev.get();
    }
    set storeRev(newValue: number) {
        this.__storeRev.set(newValue);
    }
    private __recMods: ObservedPropertyObjectPU<number[]>;
    get recMods() {
        return this.__recMods.get();
    }
    set recMods(newValue: number[]) {
        this.__recMods.set(newValue);
    }
    private __recMain: ObservedPropertySimplePU<string>;
    get recMain() {
        return this.__recMain.get();
    }
    set recMain(newValue: string) {
        this.__recMain.set(newValue);
    }
    private __recName: ObservedPropertySimplePU<string>;
    get recName() {
        return this.__recName.get();
    }
    set recName(newValue: string) {
        this.__recName.set(newValue);
    }
    private __recOpen: ObservedPropertySimplePU<boolean>;
    get recOpen() {
        return this.__recOpen.get();
    }
    set recOpen(newValue: boolean) {
        this.__recOpen.set(newValue);
    }
    private tk(): ThemeTokens {
        return curTokens();
    }
    private mainVk(label: string): number {
        if (label === 'Tab') {
            return 0x09;
        }
        if (label === 'Esc') {
            return 0x1B;
        }
        if (label === 'Del') {
            return 0x2E;
        }
        if (label === 'Space') {
            return 0x20;
        }
        if (label === 'Enter') {
            return 0x0D;
        }
        if (label === 'F4') {
            return 0x73;
        }
        const c = label.charAt(0);
        const code = c.toUpperCase().charCodeAt(0);
        return code >= 65 && code <= 90 ? code : 0;
    }
    private sendMods(mods: number[], key: number, via: string): void {
        if (this.rt().id <= 0 || key <= 0) {
            return;
        }
        Rt.sendCombo(this.rt(), mods, key, via);
    }
    private saveCombo(): void {
        if (this.recMain.length === 0) {
            return;
        }
        const name = this.recName.trim().length > 0 ? this.recName.trim()
            : `${this.recMods.length > 0 ? 'Combo+' : ''}${this.recMain}`;
        const c: CustomCombo = Store.newCombo(name, this.recMods, this.mainVk(this.recMain));
        Store.upsertCombo(c);
        this.recOpen = false;
        this.recMods = [];
        this.recMain = '';
        this.recName = '';
    }
    private comboBtn(label: string, mods: number[], key: number, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(label);
            Text.fontSize(13);
            Text.fontColor(this.tk().txt);
            Text.textAlign(TextAlign.Center);
            Text.maxLines(1);
            Text.maxFontSize(13);
            Text.minFontSize(11);
            Text.padding({ left: 12, right: 12, top: SZ_TOUCH_MIN / 2 - 12, bottom: SZ_TOUCH_MIN / 2 - 12 });
            Text.borderRadius(10);
            Text.backgroundColor(this.tk().panel2);
            Text.border({ width: 1, color: this.tk().line });
            Text.onClick(() => this.sendMods(mods, key, 'combo'));
        }, Text);
        Text.pop();
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Scroll.create();
            Scroll.width('100%');
            Scroll.align(Alignment.Top);
        }, Scroll);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 10 });
            Column.width('100%');
            Column.padding(12);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // SAS 大按钮（安全诉求最高频）
            Text.create(t('mob.combo.sas'));
            // SAS 大按钮（安全诉求最高频）
            Text.fontSize(15);
            // SAS 大按钮（安全诉求最高频）
            Text.fontWeight(FontWeight.Medium);
            // SAS 大按钮（安全诉求最高频）
            Text.fontColor('#ffffff');
            // SAS 大按钮（安全诉求最高频）
            Text.textAlign(TextAlign.Center);
            // SAS 大按钮（安全诉求最高频）
            Text.maxLines(1);
            // SAS 大按钮（安全诉求最高频）
            Text.maxFontSize(15);
            // SAS 大按钮（安全诉求最高频）
            Text.minFontSize(12);
            // SAS 大按钮（安全诉求最高频）
            Text.width('100%');
            // SAS 大按钮（安全诉求最高频）
            Text.height(48);
            // SAS 大按钮（安全诉求最高频）
            Text.borderRadius(12);
            // SAS 大按钮（安全诉求最高频）
            Text.backgroundColor(ACC_COMBO);
            // SAS 大按钮（安全诉求最高频）
            Text.onClick(() => Rt.sendCtrlAltDel(this.rt(), 'combo-sheet'));
        }, Text);
        // SAS 大按钮（安全诉求最高频）
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // R-评审 P1-11：SAS 为等效按键序列注入，非原生安全请求 —— 明示局限
            Text.create(t('mob.combo.sasNote'));
            // R-评审 P1-11：SAS 为等效按键序列注入，非原生安全请求 —— 明示局限
            Text.fontSize(11);
            // R-评审 P1-11：SAS 为等效按键序列注入，非原生安全请求 —— 明示局限
            Text.fontColor(this.tk().sub);
            // R-评审 P1-11：SAS 为等效按键序列注入，非原生安全请求 —— 明示局限
            Text.width('100%');
            // R-评审 P1-11：SAS 为等效按键序列注入，非原生安全请求 —— 明示局限
            Text.textAlign(TextAlign.Center);
        }, Text);
        // R-评审 P1-11：SAS 为等效按键序列注入，非原生安全请求 —— 明示局限
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // Win 系列
            Flex.create({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.Start });
            // Win 系列
            Flex.width('100%');
        }, Flex);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            ForEach.create();
            const forEachItemGenFunction = _item => {
                const p = _item;
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Column.create();
                    Column.padding(4);
                }, Column);
                this.comboBtn.bind(this)(p.label, p.mods, p.key);
                Column.pop();
            };
            this.forEachUpdateFunction(elmtId, PRESETS, forEachItemGenFunction, (p: ComboPreset) => p.label, false, false);
        }, ForEach);
        ForEach.pop();
        // Win 系列
        Flex.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 我的组合键
            Text.create(t('mob.combo.mine'));
            // 我的组合键
            Text.fontSize(13);
            // 我的组合键
            Text.fontColor(this.tk().sub);
            // 我的组合键
            Text.width('100%');
        }, Text);
        // 我的组合键
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (Store.combos.length === 0 && !this.recOpen) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.combo.empty'));
                        Text.fontSize(12);
                        Text.fontColor(this.tk().sub);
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
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Flex.create({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.Start });
            Flex.width('100%');
        }, Flex);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            ForEach.create();
            const forEachItemGenFunction = _item => {
                const c = _item;
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Column.create();
                    Column.padding(4);
                    globalThis.Gesture.create(GesturePriority.Low);
                    LongPressGesture.create();
                    LongPressGesture.onAction(() => Store.deleteCombo(c.id));
                    LongPressGesture.pop();
                    globalThis.Gesture.pop();
                }, Column);
                this.comboBtn.bind(this)(c.name, c.mods, c.key);
                Column.pop();
            };
            this.forEachUpdateFunction(elmtId, Store.combos, forEachItemGenFunction, (c: CustomCombo) => `${c.id}:${c.name}:${Store.combos.length}`, false, false);
        }, ForEach);
        ForEach.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.padding(4);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.recOpen ? '✕' : '＋');
            Text.fontSize(14);
            Text.fontColor(this.tk().acc);
            Text.width(44);
            Text.height(SZ_TOUCH_MIN);
            Text.textAlign(TextAlign.Center);
            Text.borderRadius(10);
            Text.border({ width: 1, color: this.tk().acc });
            Text.onClick(() => {
                this.recOpen = !this.recOpen;
            });
        }, Text);
        Text.pop();
        Column.pop();
        Flex.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.recOpen) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Column.create({ space: 8 });
                        Column.width('100%');
                        Column.padding(10);
                        Column.borderRadius(12);
                        Column.backgroundColor(this.tk().panel2);
                    }, Column);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        TextInput.create({ text: this.recName, placeholder: t('mob.combo.name') });
                        TextInput.height(40);
                        TextInput.fontSize(13);
                        TextInput.backgroundColor(this.tk().panel2);
                        TextInput.fontColor(this.tk().txt);
                        TextInput.onChange((v: string) => {
                            this.recName = v;
                        });
                    }, TextInput);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.combo.mods'));
                        Text.fontSize(12);
                        Text.fontColor(this.tk().sub);
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create({ space: 8 });
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        ForEach.create();
                        const forEachItemGenFunction = _item => {
                            const i = _item;
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Text.create(MOD_CHIPS[i]);
                                Text.fontSize(12);
                                Text.fontColor(this.recMods.includes(MOD_VKS[i]) ? '#ffffff' : this.tk().txt);
                                Text.padding({ left: 12, right: 12, top: 8, bottom: 8 });
                                Text.borderRadius(8);
                                Text.backgroundColor(this.recMods.includes(MOD_VKS[i])
                                    ? this.tk().acc : this.tk().panel2);
                                Text.onClick(() => {
                                    if (this.recMods.includes(MOD_VKS[i])) {
                                        this.recMods = this.recMods.filter((m: number): boolean => m !== MOD_VKS[i]);
                                    }
                                    else {
                                        this.recMods.push(MOD_VKS[i]);
                                    }
                                });
                            }, Text);
                            Text.pop();
                        };
                        this.forEachUpdateFunction(elmtId, [0, 1, 2, 3], forEachItemGenFunction, (i: number) => `${i}:${this.recMods.includes(MOD_VKS[i])}`, false, false);
                    }, ForEach);
                    ForEach.pop();
                    Row.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.combo.mainKey'));
                        Text.fontSize(12);
                        Text.fontColor(this.tk().sub);
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Scroll.create();
                        Scroll.scrollable(ScrollDirection.Horizontal);
                        Scroll.width('100%');
                    }, Scroll);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create({ space: 6 });
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        ForEach.create();
                        const forEachItemGenFunction = _item => {
                            const k = _item;
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Text.create(k);
                                Text.fontSize(12);
                                Text.fontColor(this.recMain === k ? '#ffffff' : this.tk().txt);
                                Text.padding({ left: 10, right: 10, top: 8, bottom: 8 });
                                Text.borderRadius(8);
                                Text.backgroundColor(this.recMain === k ? this.tk().acc : this.tk().panel2);
                                Text.onClick(() => {
                                    this.recMain = k;
                                });
                            }, Text);
                            Text.pop();
                        };
                        this.forEachUpdateFunction(elmtId, MAIN_KEYS, forEachItemGenFunction, (k: string) => k, false, false);
                    }, ForEach);
                    ForEach.pop();
                    Row.pop();
                    Scroll.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Button.createWithChild();
                        Button.width('100%');
                        Button.height(40);
                        Button.backgroundColor(this.tk().acc);
                        Button.onClick(() => this.saveCombo());
                    }, Button);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.combo.new'));
                        Text.fontSize(14);
                        Text.maxFontSize(14);
                        Text.minFontSize(12);
                        Text.maxLines(1);
                        Text.fontColor('#ffffff');
                    }, Text);
                    Text.pop();
                    Button.pop();
                    Column.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        Column.pop();
        Scroll.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
        this.__storeRev.resetSource();
    }
}

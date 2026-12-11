if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface SettingsAbout_Params {
    navStack?: NavPathStack;
    storeRev?: number;
}
interface SettingsAdvanced_Params {
    navStack?: NavPathStack;
    storeRev?: number;
    gitOpen?: boolean;
}
interface SettingsUpdate_Params {
    navStack?: NavPathStack;
    storeRev?: number;
    checking?: boolean;
    latest?: string;
    notes?: string;
    hasUpdate?: boolean;
    lastMsg?: string;
    failed?: boolean;
    notesOpen?: boolean;
}
interface SettingsSession_Params {
    navStack?: NavPathStack;
    storeRev?: number;
}
interface SettingsBio_Params {
    navStack?: NavPathStack;
    storeRev?: number;
}
interface SettingsFingerprint_Params {
    navStack?: NavPathStack;
    storeRev?: number;
}
interface SettingsGateway_Params {
    navStack?: NavPathStack;
    storeRev?: number;
    addr?: string;
}
interface SettingsCombo_Params {
    navStack?: NavPathStack;
    storeRev?: number;
    editorOpen?: boolean;
    editId?: string;
    draftName?: string;
    draftMods?: number[];
    draftVk?: number;
}
interface SettingsLanguage_Params {
    navStack?: NavPathStack;
    rev?: number;
}
interface SettingsAppearance_Params {
    navStack?: NavPathStack;
    storeRev?: number;
}
interface SetSwitchRow_Params {
    label?: string;
    on?: boolean;
    onChangeCb?: (v: boolean) => void;
}
interface SetNavHead_Params {
    navStack?: NavPathStack;
    title?: string;
    rev?: number;
}
import promptAction from "@ohos:promptAction";
import { Store } from "@bundle:cn.easyrdp.client/entry/ets/common/profile-store";
import type { AppSettings, CustomCombo } from "@bundle:cn.easyrdp.client/entry/ets/common/profile-store";
import { Rt } from "@bundle:cn.easyrdp.client/entry/ets/common/session-runtime";
import { I18n, t, SUPPORTED_LANGS, LANG_LABELS } from "@bundle:cn.easyrdp.client/entry/ets/common/i18n";
import { tp } from "@bundle:cn.easyrdp.client/entry/ets/common/pending";
import { bioAvailable } from "@bundle:cn.easyrdp.client/entry/ets/common/biometric";
import { setAssetAuthGate } from "@bundle:cn.easyrdp.client/entry/ets/common/securestore";
import { checkUpdate, openDownloadPage, appVersion } from "@bundle:cn.easyrdp.client/entry/ets/common/ota";
import type { OtaCheck } from "@bundle:cn.easyrdp.client/entry/ets/common/ota";
import type common from "@ohos:app.ability.common";
import { curTokens, SZ_PAGE_PAD, tokensOf } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
import type { AccentSel, ThemeMode, ThemeTokens } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
/** 组合键可录入主键（面板内虚拟按键行，规避移动端系统快捷键抑制 §6.5） */
interface VkItem {
    name: string;
    vk: number;
}
function vkItems(): VkItem[] {
    return [
        { name: 'Enter', vk: 0x0D }, { name: 'Esc', vk: 0x1B }, { name: 'Tab', vk: 0x09 },
        { name: 'Space', vk: 0x20 }, { name: 'Del', vk: 0x2E }, { name: 'Home', vk: 0x24 },
        { name: 'End', vk: 0x23 }, { name: 'PgUp', vk: 0x21 }, { name: 'PgDn', vk: 0x22 },
        { name: '←', vk: 0x25 }, { name: '↑', vk: 0x26 }, { name: '→', vk: 0x27 }, { name: '↓', vk: 0x28 },
        { name: 'F1', vk: 0x70 }, { name: 'F2', vk: 0x71 }, { name: 'F3', vk: 0x72 },
        { name: 'F4', vk: 0x73 }, { name: 'F5', vk: 0x74 }, { name: 'F12', vk: 0x7B }
    ];
}
export class SetNavHead extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__navStack = this.initializeConsume('nav', "navStack");
        this.title = '';
        this.__rev = this.createStorageProp('i18n.rev', 0, "rev");
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: SetNavHead_Params) {
        if (params.title !== undefined) {
            this.title = params.title;
        }
    }
    updateStateVars(params: SetNavHead_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__navStack.purgeDependencyOnElmtId(rmElmtId);
        this.__rev.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__navStack.aboutToBeDeleted();
        this.__rev.aboutToBeDeleted();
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
    private title: string;
    private __rev: ObservedPropertyAbstractPU<number>;
    get rev() {
        return this.__rev.get();
    }
    set rev(newValue: number) {
        this.__rev.set(newValue);
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 8 });
            Row.width('100%');
            Row.padding({ left: 8, right: 8, top: 8 });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('←');
            Text.fontSize(20);
            Text.fontColor(curTokens().txt);
            Text.width(40);
            Text.height(40);
            Text.textAlign(TextAlign.Center);
            Text.onClick(() => this.navStack.pop());
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.title);
            Text.fontSize(17);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(curTokens().txt);
            Text.layoutWeight(1);
            Text.maxLines(1);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
        }, Text);
        Text.pop();
        Row.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
        this.__reInitializeConsume__Internal('nav', "navStack");
        this.__rev.resetSource();
    }
}
export class SetSwitchRow extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.label = '';
        this.__on = new SynchedPropertySimpleOneWayPU(params.on, this, "on");
        this.onChangeCb = (_v: boolean) => {
        };
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: SetSwitchRow_Params) {
        if (params.label !== undefined) {
            this.label = params.label;
        }
        if (params.on === undefined) {
            this.__on.set(false);
        }
        if (params.onChangeCb !== undefined) {
            this.onChangeCb = params.onChangeCb;
        }
    }
    updateStateVars(params: SetSwitchRow_Params) {
        this.__on.reset(params.on);
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__on.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__on.aboutToBeDeleted();
        SubscriberManager.Get().delete(this.id__());
        this.aboutToBeDeletedInternal();
    }
    private label: string;
    private __on: SynchedPropertySimpleOneWayPU<boolean>;
    get on() {
        return this.__on.get();
    }
    set on(newValue: boolean) {
        this.__on.set(newValue);
    }
    private onChangeCb: (v: boolean) => void;
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 10 });
            Row.width('100%');
            Row.height(48);
            Row.padding({ left: 14, right: 14 });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.label);
            Text.fontSize(14);
            Text.fontColor(curTokens().txt);
            Text.maxLines(2);
            Text.layoutWeight(1);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Toggle.create({ type: ToggleType.Switch, isOn: this.on });
            Toggle.selectedColor(curTokens().acc);
            Toggle.onChange((v: boolean) => this.onChangeCb(v));
        }, Toggle);
        Toggle.pop();
        Row.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
    }
}
export class SettingsAppearance extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__navStack = this.initializeConsume('nav', "navStack");
        this.__storeRev = this.createStorageProp('store.rev', 0, "storeRev");
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: SettingsAppearance_Params) {
    }
    updateStateVars(params: SettingsAppearance_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__navStack.purgeDependencyOnElmtId(rmElmtId);
        this.__storeRev.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__navStack.aboutToBeDeleted();
        this.__storeRev.aboutToBeDeleted();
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
    private __storeRev: ObservedPropertyAbstractPU<number>;
    get storeRev() {
        return this.__storeRev.get();
    }
    set storeRev(newValue: number) {
        this.__storeRev.set(newValue);
    }
    private tk(): ThemeTokens {
        return curTokens();
    }
    private setTheme(mode: ThemeMode): void {
        Store.updateSettings((s: AppSettings): void => {
            s.theme = mode;
        });
        AppStorage.setOrCreate('ui.theme', mode);
    }
    private setAccent(a: AccentSel): void {
        Store.updateSettings((s: AppSettings): void => {
            s.accent = a;
        });
        AppStorage.setOrCreate('ui.accent', a);
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.height('100%');
            Column.backgroundColor(this.tk().bg);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            // R-真机修复 P1：store.rev 哨兵翻转重建 —— 深浅/强调色切换即时刷新标题/预览色块/文案
            // （此前 storeRev 仅声明未消费，主题切换渲染层零响应，与语言页同根因）
            if (this.storeRev % 2 === 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.appearBody.bind(this)();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.appearBody.bind(this)();
                });
            }
        }, If);
        If.pop();
        Column.pop();
    }
    appearBody(parent = null) {
        {
            this.observeComponentCreation2((elmtId, isInitialRender) => {
                if (isInitialRender) {
                    let componentCall = new SetNavHead(this, { title: t('mob.settings.appearance') }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/SettingsPages.ets", line: 133, col: 5 });
                    ViewPU.create(componentCall);
                    let paramsLambda = () => {
                        return {
                            title: t('mob.settings.appearance')
                        };
                    };
                    componentCall.paramsGenerator_ = paramsLambda;
                }
                else {
                    this.updateStateVarsOfChildByElmtId(elmtId, {});
                }
            }, { name: "SetNavHead" });
        }
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Scroll.create();
            Scroll.layoutWeight(1);
            Scroll.align(Alignment.Top);
        }, Scroll);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 12 });
            Column.width('100%');
            Column.padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 12 });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 深浅/跟随系统
            Row.create({ space: 8 });
            // 深浅/跟随系统
            Row.width('100%');
            // 深浅/跟随系统
            Row.padding(14);
            // 深浅/跟随系统
            Row.borderRadius(14);
            // 深浅/跟随系统
            Row.backgroundColor(this.tk().panel);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            ForEach.create();
            const forEachItemGenFunction = _item => {
                const m = _item;
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Column.create({ space: 6 });
                    Column.layoutWeight(1);
                    Column.onClick(() => this.setTheme(m as ThemeMode));
                }, Column);
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    // 预览色块（tokensOf 纯函数取对应主题底色）
                    Column.create();
                    // 预览色块（tokensOf 纯函数取对应主题底色）
                    Column.width(56);
                    // 预览色块（tokensOf 纯函数取对应主题底色）
                    Column.height(36);
                    // 预览色块（tokensOf 纯函数取对应主题底色）
                    Column.borderRadius(8);
                    // 预览色块（tokensOf 纯函数取对应主题底色）
                    Column.backgroundColor(tokensOf(m as ThemeMode, Store.settings.accent as AccentSel).bg);
                    // 预览色块（tokensOf 纯函数取对应主题底色）
                    Column.border({ width: Store.settings.theme === m ? 2 : 1,
                        color: Store.settings.theme === m ? this.tk().acc : this.tk().line });
                }, Column);
                // 预览色块（tokensOf 纯函数取对应主题底色）
                Column.pop();
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Text.create(m === 'dark' ? t('mob.settings.theme.dark')
                        : (m === 'light' ? t('mob.settings.theme.light')
                            : t('mob.settings.theme.system')));
                    Text.fontSize(12);
                    Text.fontColor(Store.settings.theme === m ? this.tk().acc : this.tk().sub);
                    Text.maxLines(1);
                    Text.maxFontSize(12);
                    Text.minFontSize(10);
                }, Text);
                Text.pop();
                Column.pop();
            };
            this.forEachUpdateFunction(elmtId, ['dark', 'light', 'system'], forEachItemGenFunction, (m: string) => `${m}:${Store.settings.theme === m}`, false, false);
        }, ForEach);
        ForEach.pop();
        // 深浅/跟随系统
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 3 强调色板（可视化色块）
            Column.create({ space: 8 });
            // 3 强调色板（可视化色块）
            Column.width('100%');
            // 3 强调色板（可视化色块）
            Column.padding(14);
            // 3 强调色板（可视化色块）
            Column.borderRadius(14);
            // 3 强调色板（可视化色块）
            Column.backgroundColor(this.tk().panel);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.settings.accent'));
            Text.fontSize(13);
            Text.fontColor(this.tk().sub);
            Text.width('100%');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 12 });
            Row.width('100%');
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            ForEach.create();
            const forEachItemGenFunction = _item => {
                const a = _item;
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Column.create({ space: 4 });
                    Column.layoutWeight(1);
                    Column.onClick(() => this.setAccent(a as AccentSel));
                }, Column);
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Circle.create({ width: 40, height: 40 });
                    Circle.fill(tokensOf('dark', a as AccentSel).acc);
                    Circle.border({ width: Store.settings.accent === a ? 3 : 0,
                        color: this.tk().txt });
                }, Circle);
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Text.create(a === 'a1' ? t('mob.settings.accent.a1')
                        : (a === 'a2' ? t('mob.settings.accent.a2')
                            : t('mob.settings.accent.a3')));
                    Text.fontSize(11);
                    Text.fontColor(Store.settings.accent === a ? this.tk().acc : this.tk().sub);
                    Text.maxLines(1);
                    Text.maxFontSize(11);
                    Text.minFontSize(9);
                }, Text);
                Text.pop();
                Column.pop();
            };
            this.forEachUpdateFunction(elmtId, ['a1', 'a2', 'a3'], forEachItemGenFunction, (a: string) => `${a}:${Store.settings.accent === a}`, false, false);
        }, ForEach);
        ForEach.pop();
        Row.pop();
        // 3 强调色板（可视化色块）
        Column.pop();
        Column.pop();
        Scroll.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
        this.__reInitializeConsume__Internal('nav', "navStack");
        this.__storeRev.resetSource();
    }
}
export class SettingsLanguage extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__navStack = this.initializeConsume('nav', "navStack");
        this.__rev = this.createStorageProp('i18n.rev', 0, "rev");
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: SettingsLanguage_Params) {
    }
    updateStateVars(params: SettingsLanguage_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__navStack.purgeDependencyOnElmtId(rmElmtId);
        this.__rev.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__navStack.aboutToBeDeleted();
        this.__rev.aboutToBeDeleted();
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
    private __rev: ObservedPropertyAbstractPU<number>;
    get rev() {
        return this.__rev.get();
    }
    set rev(newValue: number) {
        this.__rev.set(newValue);
    }
    private tk(): ThemeTokens {
        return curTokens();
    }
    private pick(lang: string): void {
        I18n.setLang(getContext(this), lang);
        Store.updateSettings((s: AppSettings): void => {
            s.lang = lang;
        });
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.height('100%');
            Column.backgroundColor(this.tk().bg);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            // R-真机修复 P2：SetNavHead 纳入翻转子树 —— 标题 t('mob.settings.lang') 随切随刷
            if (this.rev % 2 === 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.langBody.bind(this)();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.langBody.bind(this)();
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        Column.pop();
    }
    langBody(parent = null) {
        {
            this.observeComponentCreation2((elmtId, isInitialRender) => {
                if (isInitialRender) {
                    let componentCall = new SetNavHead(this, { title: t('mob.settings.lang') }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/SettingsPages.ets", line: 242, col: 5 });
                    ViewPU.create(componentCall);
                    let paramsLambda = () => {
                        return {
                            title: t('mob.settings.lang')
                        };
                    };
                    componentCall.paramsGenerator_ = paramsLambda;
                }
                else {
                    this.updateStateVarsOfChildByElmtId(elmtId, {});
                }
            }, { name: "SetNavHead" });
        }
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 8 });
            Column.width('100%');
            Column.padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 16 });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            ForEach.create();
            const forEachItemGenFunction = _item => {
                const lang = _item;
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Row.create({ space: 10 });
                    Row.width('100%');
                    Row.height(50);
                    Row.padding({ left: 14, right: 14 });
                    Row.borderRadius(12);
                    Row.backgroundColor(this.tk().panel);
                    Row.border({ width: I18n.lang === lang ? 1 : 0, color: this.tk().acc });
                    Row.onClick(() => this.pick(lang));
                }, Row);
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Text.create(LANG_LABELS[lang] ?? lang);
                    Text.fontSize(15);
                    Text.fontColor(I18n.lang === lang ? this.tk().acc : this.tk().txt);
                    Text.layoutWeight(1);
                }, Text);
                Text.pop();
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    If.create();
                    if (I18n.lang === lang) {
                        this.ifElseBranchUpdateFunction(0, () => {
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Text.create('✓');
                                Text.fontSize(16);
                                Text.fontColor(this.tk().acc);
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
                Row.pop();
            };
            this.forEachUpdateFunction(elmtId, SUPPORTED_LANGS, forEachItemGenFunction, (lang: string) => `${lang}:${I18n.lang === lang}`, false, false);
        }, ForEach);
        ForEach.pop();
        Column.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
        this.__reInitializeConsume__Internal('nav', "navStack");
        this.__rev.resetSource();
    }
}
export class SettingsCombo extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__navStack = this.initializeConsume('nav', "navStack");
        this.__storeRev = this.createStorageProp('store.rev', 0, "storeRev");
        this.__editorOpen = new ObservedPropertySimplePU(false, this, "editorOpen");
        this.__editId = new ObservedPropertySimplePU('', this, "editId");
        this.__draftName = new ObservedPropertySimplePU('', this, "draftName");
        this.__draftMods = new ObservedPropertyObjectPU([], this, "draftMods");
        this.__draftVk = new ObservedPropertySimplePU(0x0D, this, "draftVk");
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: SettingsCombo_Params) {
        if (params.editorOpen !== undefined) {
            this.editorOpen = params.editorOpen;
        }
        if (params.editId !== undefined) {
            this.editId = params.editId;
        }
        if (params.draftName !== undefined) {
            this.draftName = params.draftName;
        }
        if (params.draftMods !== undefined) {
            this.draftMods = params.draftMods;
        }
        if (params.draftVk !== undefined) {
            this.draftVk = params.draftVk;
        }
    }
    updateStateVars(params: SettingsCombo_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__navStack.purgeDependencyOnElmtId(rmElmtId);
        this.__storeRev.purgeDependencyOnElmtId(rmElmtId);
        this.__editorOpen.purgeDependencyOnElmtId(rmElmtId);
        this.__editId.purgeDependencyOnElmtId(rmElmtId);
        this.__draftName.purgeDependencyOnElmtId(rmElmtId);
        this.__draftMods.purgeDependencyOnElmtId(rmElmtId);
        this.__draftVk.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__navStack.aboutToBeDeleted();
        this.__storeRev.aboutToBeDeleted();
        this.__editorOpen.aboutToBeDeleted();
        this.__editId.aboutToBeDeleted();
        this.__draftName.aboutToBeDeleted();
        this.__draftMods.aboutToBeDeleted();
        this.__draftVk.aboutToBeDeleted();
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
    private __storeRev: ObservedPropertyAbstractPU<number>;
    get storeRev() {
        return this.__storeRev.get();
    }
    set storeRev(newValue: number) {
        this.__storeRev.set(newValue);
    }
    // 编辑/新建共用录入层
    private __editorOpen: ObservedPropertySimplePU<boolean>;
    get editorOpen() {
        return this.__editorOpen.get();
    }
    set editorOpen(newValue: boolean) {
        this.__editorOpen.set(newValue);
    }
    private __editId: ObservedPropertySimplePU<string>; // '' = 新建
    get editId() {
        return this.__editId.get();
    }
    set editId(newValue: string) {
        this.__editId.set(newValue);
    }
    private __draftName: ObservedPropertySimplePU<string>;
    get draftName() {
        return this.__draftName.get();
    }
    set draftName(newValue: string) {
        this.__draftName.set(newValue);
    }
    private __draftMods: ObservedPropertyObjectPU<number[]>;
    get draftMods() {
        return this.__draftMods.get();
    }
    set draftMods(newValue: number[]) {
        this.__draftMods.set(newValue);
    }
    private __draftVk: ObservedPropertySimplePU<number>;
    get draftVk() {
        return this.__draftVk.get();
    }
    set draftVk(newValue: number) {
        this.__draftVk.set(newValue);
    }
    private tk(): ThemeTokens {
        return curTokens();
    }
    private modsOf(mods: number[]): string {
        return mods.map((m: number): string => `0x${m.toString(16).toUpperCase()}`).join('+');
    }
    private openEditor(c: CustomCombo | null): void {
        if (c === null) {
            this.editId = '';
            this.draftName = '';
            this.draftMods = [0x11];
            this.draftVk = 0x0D;
        }
        else {
            this.editId = c.id;
            this.draftName = c.name;
            this.draftMods = c.mods.slice();
            this.draftVk = c.key;
        }
        this.editorOpen = true;
    }
    private toggleMod(vk: number): void {
        const next: number[] = this.draftMods.slice();
        const i = next.indexOf(vk);
        if (i >= 0) {
            next.splice(i, 1);
        }
        else {
            next.push(vk);
        }
        this.draftMods = next;
    }
    private saveDraft(): void {
        const nm = this.draftName.trim().length > 0 ? this.draftName.trim()
            : `0x${this.draftVk.toString(16).toUpperCase()}`;
        if (this.editId.length > 0) {
            const old = Store.combos.find((x: CustomCombo): boolean => x.id === this.editId);
            if (old !== undefined) {
                old.name = nm;
                old.mods = this.draftMods.slice();
                old.key = this.draftVk;
                Store.upsertCombo(old);
            }
        }
        else {
            Store.upsertCombo(Store.newCombo(nm, this.draftMods.slice(), this.draftVk));
        }
        this.editorOpen = false;
        promptAction.showToast({ message: t('mob.toast.saved'), duration: 1500 });
    }
    private confirmDelete(c: CustomCombo): void {
        promptAction.showDialog({
            title: c.name,
            message: tp('mob.combo.deleteConfirm'),
            buttons: [
                { text: t('mob.action.cancel'), color: this.tk().sub },
                { text: t('mob.action.delete'), color: this.tk().bad }
            ]
        }).then((res: promptAction.ShowDialogSuccessResponse) => {
            if (res.index === 1) {
                Store.deleteCombo(c.id);
                promptAction.showToast({ message: t('mob.toast.deleted'), duration: 1500 });
            }
        }).catch(() => {
        });
    }
    /** 录入层：名称 + 修饰键 + 主键虚拟按键行（§6.5） */
    private editorSheet(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.height('100%');
            Column.backgroundColor('rgba(0,0,0,0.45)');
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
            Blank.onClick(() => {
                this.editorOpen = false;
            });
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 10 });
            Column.width('100%');
            Column.padding(16);
            Column.borderRadius({ topLeft: 16, topRight: 16 });
            Column.backgroundColor(this.tk().panel);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.editId.length > 0 ? t('mob.combo.edit') : tp('mob.combo.newTitle'));
            Text.fontSize(15);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor(this.tk().txt);
            Text.width('100%');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            TextInput.create({ text: this.draftName, placeholder: t('mob.combo.name') });
            TextInput.height(44);
            TextInput.fontSize(14);
            TextInput.backgroundColor(this.tk().panel2);
            TextInput.fontColor(this.tk().txt);
            TextInput.onChange((v: string) => {
                this.draftName = v;
            });
        }, TextInput);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.combo.mods'));
            Text.fontSize(12);
            Text.fontColor(this.tk().sub);
            Text.width('100%');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 6 });
            Row.width('100%');
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            ForEach.create();
            const forEachItemGenFunction = _item => {
                const m = _item;
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Text.create(m === 0x11 ? 'Ctrl' : (m === 0x12 ? 'Alt' : (m === 0x10 ? 'Shift' : 'Win')));
                    Text.fontSize(13);
                    Text.fontColor(this.draftMods.includes(m) ? '#ffffff' : this.tk().txt);
                    Text.padding({ left: 14, right: 14, top: 8, bottom: 8 });
                    Text.borderRadius(8);
                    Text.backgroundColor(this.draftMods.includes(m) ? this.tk().acc : this.tk().panel2);
                    Text.onClick(() => this.toggleMod(m));
                }, Text);
                Text.pop();
            };
            this.forEachUpdateFunction(elmtId, [0x11, 0x12, 0x10, 0x5B], forEachItemGenFunction, (m: number) => `${m}:${this.draftMods.includes(m)}`, false, false);
        }, ForEach);
        ForEach.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(tp('mob.combo.keyLabel'));
            Text.fontSize(12);
            Text.fontColor(this.tk().sub);
            Text.width('100%');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Scroll.create();
            Scroll.scrollable(ScrollDirection.Horizontal);
            Scroll.width('100%');
        }, Scroll);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 4 });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 6 });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            ForEach.create();
            const forEachItemGenFunction = _item => {
                const k = _item;
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Text.create(k.name);
                    Text.fontSize(12);
                    Text.fontColor(this.draftVk === k.vk ? '#ffffff' : this.tk().txt);
                    Text.padding({ left: 10, right: 10, top: 6, bottom: 6 });
                    Text.borderRadius(8);
                    Text.backgroundColor(this.draftVk === k.vk ? this.tk().acc : this.tk().panel2);
                    Text.onClick(() => {
                        this.draftVk = k.vk;
                    });
                }, Text);
                Text.pop();
            };
            this.forEachUpdateFunction(elmtId, vkItems(), forEachItemGenFunction, (k: VkItem) => `${k.vk}:${this.draftVk === k.vk}`, false, false);
        }, ForEach);
        ForEach.pop();
        Row.pop();
        Column.pop();
        Scroll.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(`${this.modsOf(ObservedObject.GetRawObject(this.draftMods))}${this.draftMods.length > 0 ? '+' : ''}` +
                `0x${this.draftVk.toString(16).toUpperCase()}`);
            Text.fontSize(11);
            Text.fontColor(this.tk().sub);
            Text.width('100%');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 10 });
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
                this.editorOpen = false;
            });
        }, Button);
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel(t('mob.action.save'));
            Button.layoutWeight(1);
            Button.height(44);
            Button.fontSize(14);
            Button.backgroundColor(this.tk().acc);
            Button.onClick(() => this.saveDraft());
        }, Button);
        Button.pop();
        Row.pop();
        Column.pop();
        Column.pop();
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
        {
            this.observeComponentCreation2((elmtId, isInitialRender) => {
                if (isInitialRender) {
                    let componentCall = new SetNavHead(this, { title: t('mob.settings.combo.mgmt') }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/SettingsPages.ets", line: 448, col: 9 });
                    ViewPU.create(componentCall);
                    let paramsLambda = () => {
                        return {
                            title: t('mob.settings.combo.mgmt')
                        };
                    };
                    componentCall.paramsGenerator_ = paramsLambda;
                }
                else {
                    this.updateStateVarsOfChildByElmtId(elmtId, {});
                }
            }, { name: "SetNavHead" });
        }
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 8 });
            Column.width('100%');
            Column.padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 16 });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (Store.combos.length === 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.combo.empty'));
                        Text.fontSize(13);
                        Text.fontColor(this.tk().sub);
                        Text.padding({ top: 30 });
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
            ForEach.create();
            const forEachItemGenFunction = _item => {
                const c = _item;
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Row.create({ space: 8 });
                    Row.width('100%');
                    Row.height(48);
                    Row.padding({ left: 14, right: 8 });
                    Row.borderRadius(12);
                    Row.backgroundColor(this.tk().panel);
                }, Row);
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Text.create(c.name);
                    Text.fontSize(14);
                    Text.fontColor(this.tk().txt);
                    Text.maxLines(1);
                    Text.textOverflow({ overflow: TextOverflow.Ellipsis });
                    Text.layoutWeight(1);
                }, Text);
                Text.pop();
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Text.create(`${this.modsOf(c.mods)}${c.mods.length > 0 ? '+' : ''}` +
                        `0x${c.key.toString(16).toUpperCase()}`);
                    Text.fontSize(11);
                    Text.fontColor(this.tk().sub);
                }, Text);
                Text.pop();
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Text.create('✎');
                    Text.fontSize(14);
                    Text.width(36);
                    Text.height(36);
                    Text.textAlign(TextAlign.Center);
                    Text.fontColor(this.tk().txt);
                    Text.onClick(() => this.openEditor(c));
                }, Text);
                Text.pop();
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Text.create('🗑');
                    Text.fontSize(14);
                    Text.width(36);
                    Text.height(36);
                    Text.textAlign(TextAlign.Center);
                    Text.onClick(() => this.confirmDelete(c));
                }, Text);
                Text.pop();
                Row.pop();
            };
            this.forEachUpdateFunction(elmtId, Store.combos, forEachItemGenFunction, (c: CustomCombo) => `${c.id}:${c.name}:${c.mods.join(',')}:${c.key}`, false, false);
        }, ForEach);
        ForEach.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 管理页新建入口（§5 M7）
            Button.createWithLabel(t('mob.combo.new'));
            // 管理页新建入口（§5 M7）
            Button.width('100%');
            // 管理页新建入口（§5 M7）
            Button.height(44);
            // 管理页新建入口（§5 M7）
            Button.fontSize(14);
            // 管理页新建入口（§5 M7）
            Button.margin({ top: 10 });
            // 管理页新建入口（§5 M7）
            Button.backgroundColor(this.tk().panel2);
            // 管理页新建入口（§5 M7）
            Button.fontColor(this.tk().acc);
            // 管理页新建入口（§5 M7）
            Button.onClick(() => this.openEditor(null));
        }, Button);
        // 管理页新建入口（§5 M7）
        Button.pop();
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.editorOpen) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.editorSheet.bind(this)();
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
        this.__storeRev.resetSource();
    }
}
export class SettingsGateway extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__navStack = this.initializeConsume('nav', "navStack");
        this.__storeRev = this.createStorageProp('store.rev', 0, "storeRev");
        this.__addr = new ObservedPropertySimplePU('', this, "addr");
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: SettingsGateway_Params) {
        if (params.addr !== undefined) {
            this.addr = params.addr;
        }
    }
    updateStateVars(params: SettingsGateway_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__navStack.purgeDependencyOnElmtId(rmElmtId);
        this.__storeRev.purgeDependencyOnElmtId(rmElmtId);
        this.__addr.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__navStack.aboutToBeDeleted();
        this.__storeRev.aboutToBeDeleted();
        this.__addr.aboutToBeDeleted();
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
    private __storeRev: ObservedPropertyAbstractPU<number>;
    get storeRev() {
        return this.__storeRev.get();
    }
    set storeRev(newValue: number) {
        this.__storeRev.set(newValue);
    }
    private __addr: ObservedPropertySimplePU<string>;
    get addr() {
        return this.__addr.get();
    }
    set addr(newValue: string) {
        this.__addr.set(newValue);
    }
    aboutToAppear(): void {
        // R-评审 P1-13：读持久化默认网关（旧版本数据回退 AppStorage 旧键）
        this.addr = Store.settings.gwDefault.length > 0
            ? Store.settings.gwDefault : (AppStorage.get<string>('gw.default') ?? '');
    }
    private tk(): ThemeTokens {
        return curTokens();
    }
    private save(): void {
        // R-评审 P1-13：持久化到 preferences（settings.v1）+ 运行态广播（旧读点兼容）
        Store.updateSettings((s: AppSettings): void => {
            s.gwDefault = this.addr;
        });
        AppStorage.setOrCreate('gw.default', this.addr);
        promptAction.showToast({ message: t('mob.toast.saved'), duration: 1500 });
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.height('100%');
            Column.backgroundColor(this.tk().bg);
        }, Column);
        {
            this.observeComponentCreation2((elmtId, isInitialRender) => {
                if (isInitialRender) {
                    let componentCall = new SetNavHead(this, { title: t('mob.settings.gateway.default') }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/SettingsPages.ets", line: 544, col: 7 });
                    ViewPU.create(componentCall);
                    let paramsLambda = () => {
                        return {
                            title: t('mob.settings.gateway.default')
                        };
                    };
                    componentCall.paramsGenerator_ = paramsLambda;
                }
                else {
                    this.updateStateVarsOfChildByElmtId(elmtId, {});
                }
            }, { name: "SetNavHead" });
        }
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 10 });
            Column.width('100%');
            Column.padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 16 });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.set.gw.default'));
            Text.fontSize(12);
            Text.fontColor(this.tk().sub);
            Text.width('100%');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            TextInput.create({ text: this.addr, placeholder: 'wss://easyrdp.cn' });
            TextInput.height(44);
            TextInput.fontSize(14);
            TextInput.backgroundColor(this.tk().panel2);
            TextInput.fontColor(this.tk().txt);
            TextInput.onChange((v: string) => {
                this.addr = v;
            });
        }, TextInput);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel(t('mob.action.save'));
            Button.width('100%');
            Button.height(44);
            Button.fontSize(14);
            Button.backgroundColor(this.tk().acc);
            Button.onClick(() => this.save());
        }, Button);
        Button.pop();
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        Column.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
        this.__reInitializeConsume__Internal('nav', "navStack");
        this.__storeRev.resetSource();
    }
}
export class SettingsFingerprint extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__navStack = this.initializeConsume('nav', "navStack");
        this.__storeRev = this.createStorageProp('store.rev', 0, "storeRev");
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: SettingsFingerprint_Params) {
    }
    updateStateVars(params: SettingsFingerprint_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__navStack.purgeDependencyOnElmtId(rmElmtId);
        this.__storeRev.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__navStack.aboutToBeDeleted();
        this.__storeRev.aboutToBeDeleted();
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
    private __storeRev: ObservedPropertyAbstractPU<number>;
    get storeRev() {
        return this.__storeRev.get();
    }
    set storeRev(newValue: number) {
        this.__storeRev.set(newValue);
    }
    private tk(): ThemeTokens {
        return curTokens();
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.height('100%');
            Column.backgroundColor(this.tk().bg);
        }, Column);
        {
            this.observeComponentCreation2((elmtId, isInitialRender) => {
                if (isInitialRender) {
                    let componentCall = new SetNavHead(this, { title: t('mob.settings.fp.mgmt') }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/SettingsPages.ets", line: 588, col: 7 });
                    ViewPU.create(componentCall);
                    let paramsLambda = () => {
                        return {
                            title: t('mob.settings.fp.mgmt')
                        };
                    };
                    componentCall.paramsGenerator_ = paramsLambda;
                }
                else {
                    this.updateStateVarsOfChildByElmtId(elmtId, {});
                }
            }, { name: "SetNavHead" });
        }
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 10 });
            Column.width('100%');
            Column.padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 16 });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (Store.fingerprints.length === 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.fp.empty'));
                        Text.fontSize(13);
                        Text.fontColor(this.tk().sub);
                        Text.padding({ top: 30 });
                    }, Text);
                    Text.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        List.create({ space: 6 });
                        List.height(220);
                    }, List);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        ForEach.create();
                        const forEachItemGenFunction = _item => {
                            const fp = _item;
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
                                        Text.create(fp);
                                        Text.fontSize(11);
                                        Text.fontColor(this.tk().txt);
                                        Text.maxLines(2);
                                        Text.textOverflow({ overflow: TextOverflow.Ellipsis });
                                        Text.width('100%');
                                        Text.padding(10);
                                        Text.borderRadius(10);
                                        Text.backgroundColor(this.tk().panel);
                                    }, Text);
                                    Text.pop();
                                    ListItem.pop();
                                };
                                this.observeComponentCreation2(itemCreation2, ListItem);
                                ListItem.pop();
                            }
                        };
                        this.forEachUpdateFunction(elmtId, Store.fingerprints, forEachItemGenFunction, (fp: string) => fp, false, false);
                    }, ForEach);
                    ForEach.pop();
                    List.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Button.createWithLabel(t('mob.fp.clear'));
                        Button.width('100%');
                        Button.height(44);
                        Button.fontSize(14);
                        Button.backgroundColor(this.tk().panel);
                        Button.fontColor(this.tk().bad);
                        Button.onClick(() => {
                            Store.clearFingerprints();
                            promptAction.showToast({ message: t('mob.toast.deleted'), duration: 1500 });
                        });
                    }, Button);
                    Button.pop();
                });
            }
        }, If);
        If.pop();
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        Column.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
        this.__reInitializeConsume__Internal('nav', "navStack");
        this.__storeRev.resetSource();
    }
}
export class SettingsBio extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__navStack = this.initializeConsume('nav', "navStack");
        this.__storeRev = this.createStorageProp('store.rev', 0, "storeRev");
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: SettingsBio_Params) {
    }
    updateStateVars(params: SettingsBio_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__navStack.purgeDependencyOnElmtId(rmElmtId);
        this.__storeRev.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__navStack.aboutToBeDeleted();
        this.__storeRev.aboutToBeDeleted();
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
    private __storeRev: ObservedPropertyAbstractPU<number>;
    get storeRev() {
        return this.__storeRev.get();
    }
    set storeRev(newValue: number) {
        this.__storeRev.set(newValue);
    }
    private tk(): ThemeTokens {
        return curTokens();
    }
    /** 第一档：启动闸门（bioStart） */
    private setGate(v: boolean): void {
        Store.updateSettings((s: AppSettings): void => {
            s.bioStart = v;
        });
        if (v && !bioAvailable()) {
            promptAction.showToast({ message: tp('mob.bio.unavailable'), duration: 2500 });
        }
    }
    /** 第二档：查看凭据 + 连接前校验（bioCreds）。开启即时切换 Asset AUTH_TYPE（ANY/NONE），
     *  并立刻做一次身份校验，避免"开了但不可用"的假安全感。 */
    private setCreds(v: boolean): void {
        Store.updateSettings((s: AppSettings): void => {
            s.bioCreds = v;
        });
        setAssetAuthGate(v);
        if (v) {
            if (!bioAvailable()) {
                promptAction.showToast({ message: tp('mob.bio.unavailable'), duration: 2500 });
            }
            Store.bioGate(t('mob.bio.hint')).then((ok: boolean) => {
                if (!ok) {
                    // 校验不通过：回滚开关（用户放弃后不应处于"半开"状态）
                    Store.updateSettings((s: AppSettings): void => {
                        s.bioCreds = false;
                    });
                    setAssetAuthGate(false);
                }
            }).catch(() => {
            });
        }
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.height('100%');
            Column.backgroundColor(this.tk().bg);
        }, Column);
        {
            this.observeComponentCreation2((elmtId, isInitialRender) => {
                if (isInitialRender) {
                    let componentCall = new SetNavHead(this, { title: t('mob.bio.title') }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/SettingsPages.ets", line: 681, col: 7 });
                    ViewPU.create(componentCall);
                    let paramsLambda = () => {
                        return {
                            title: t('mob.bio.title')
                        };
                    };
                    componentCall.paramsGenerator_ = paramsLambda;
                }
                else {
                    this.updateStateVarsOfChildByElmtId(elmtId, {});
                }
            }, { name: "SetNavHead" });
        }
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 8 });
            Column.width('100%');
            Column.padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 16 });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        {
            this.observeComponentCreation2((elmtId, isInitialRender) => {
                if (isInitialRender) {
                    let componentCall = new SetSwitchRow(this, {
                        label: t('mob.settings.bio.gate'),
                        on: Store.settings.bioStart,
                        onChangeCb: (v: boolean): void => this.setGate(v)
                    }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/SettingsPages.ets", line: 683, col: 9 });
                    ViewPU.create(componentCall);
                    let paramsLambda = () => {
                        return {
                            label: t('mob.settings.bio.gate'),
                            on: Store.settings.bioStart,
                            onChangeCb: (v: boolean): void => this.setGate(v)
                        };
                    };
                    componentCall.paramsGenerator_ = paramsLambda;
                }
                else {
                    this.updateStateVarsOfChildByElmtId(elmtId, {
                        on: Store.settings.bioStart
                    });
                }
            }, { name: "SetSwitchRow" });
        }
        {
            this.observeComponentCreation2((elmtId, isInitialRender) => {
                if (isInitialRender) {
                    let componentCall = new SetSwitchRow(this, {
                        label: t('mob.settings.bio.creds'),
                        on: Store.settings.bioCreds,
                        onChangeCb: (v: boolean): void => this.setCreds(v)
                    }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/SettingsPages.ets", line: 688, col: 9 });
                    ViewPU.create(componentCall);
                    let paramsLambda = () => {
                        return {
                            label: t('mob.settings.bio.creds'),
                            on: Store.settings.bioCreds,
                            onChangeCb: (v: boolean): void => this.setCreds(v)
                        };
                    };
                    componentCall.paramsGenerator_ = paramsLambda;
                }
                else {
                    this.updateStateVarsOfChildByElmtId(elmtId, {
                        on: Store.settings.bioCreds
                    });
                }
            }, { name: "SetSwitchRow" });
        }
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.bio.hint'));
            Text.fontSize(12);
            Text.fontColor(this.tk().sub);
            Text.width('100%');
            Text.padding({ left: 14, top: 10 });
        }, Text);
        Text.pop();
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        Column.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
        this.__reInitializeConsume__Internal('nav', "navStack");
        this.__storeRev.resetSource();
    }
}
export class SettingsSession extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__navStack = this.initializeConsume('nav', "navStack");
        this.__storeRev = this.createStorageProp('store.rev', 0, "storeRev");
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: SettingsSession_Params) {
    }
    updateStateVars(params: SettingsSession_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__navStack.purgeDependencyOnElmtId(rmElmtId);
        this.__storeRev.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__navStack.aboutToBeDeleted();
        this.__storeRev.aboutToBeDeleted();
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
    private __storeRev: ObservedPropertyAbstractPU<number>;
    get storeRev() {
        return this.__storeRev.get();
    }
    set storeRev(newValue: number) {
        this.__storeRev.set(newValue);
    }
    private tk(): ThemeTokens {
        return curTokens();
    }
    private s(): AppSettings {
        return Store.settings;
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.height('100%');
            Column.backgroundColor(this.tk().bg);
        }, Column);
        {
            this.observeComponentCreation2((elmtId, isInitialRender) => {
                if (isInitialRender) {
                    let componentCall = new SetNavHead(this, { title: t('mob.settings.session') }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/SettingsPages.ets", line: 726, col: 7 });
                    ViewPU.create(componentCall);
                    let paramsLambda = () => {
                        return {
                            title: t('mob.settings.session')
                        };
                    };
                    componentCall.paramsGenerator_ = paramsLambda;
                }
                else {
                    this.updateStateVarsOfChildByElmtId(elmtId, {});
                }
            }, { name: "SetNavHead" });
        }
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 6 });
            Column.width('100%');
            Column.padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 16 });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        {
            this.observeComponentCreation2((elmtId, isInitialRender) => {
                if (isInitialRender) {
                    let componentCall = new SetSwitchRow(this, {
                        label: t('mob.settings.session.clip.auto'),
                        on: this.s().clipAuto,
                        onChangeCb: (v: boolean): void => {
                            Store.updateSettings((x: AppSettings): void => {
                                x.clipAuto = v;
                            });
                        }
                    }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/SettingsPages.ets", line: 728, col: 9 });
                    ViewPU.create(componentCall);
                    let paramsLambda = () => {
                        return {
                            label: t('mob.settings.session.clip.auto'),
                            on: this.s().clipAuto,
                            onChangeCb: (v: boolean): void => {
                                Store.updateSettings((x: AppSettings): void => {
                                    x.clipAuto = v;
                                });
                            }
                        };
                    };
                    componentCall.paramsGenerator_ = paramsLambda;
                }
                else {
                    this.updateStateVarsOfChildByElmtId(elmtId, {
                        on: this.s().clipAuto
                    });
                }
            }, { name: "SetSwitchRow" });
        }
        {
            this.observeComponentCreation2((elmtId, isInitialRender) => {
                if (isInitialRender) {
                    let componentCall = new SetSwitchRow(this, {
                        label: t('mob.settings.session.fps.badge'),
                        on: this.s().fpsBadge,
                        onChangeCb: (v: boolean): void => {
                            Store.updateSettings((x: AppSettings): void => {
                                x.fpsBadge = v;
                            });
                        }
                    }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/SettingsPages.ets", line: 737, col: 9 });
                    ViewPU.create(componentCall);
                    let paramsLambda = () => {
                        return {
                            label: t('mob.settings.session.fps.badge'),
                            on: this.s().fpsBadge,
                            onChangeCb: (v: boolean): void => {
                                Store.updateSettings((x: AppSettings): void => {
                                    x.fpsBadge = v;
                                });
                            }
                        };
                    };
                    componentCall.paramsGenerator_ = paramsLambda;
                }
                else {
                    this.updateStateVarsOfChildByElmtId(elmtId, {
                        on: this.s().fpsBadge
                    });
                }
            }, { name: "SetSwitchRow" });
        }
        {
            this.observeComponentCreation2((elmtId, isInitialRender) => {
                if (isInitialRender) {
                    let componentCall = new SetSwitchRow(this, {
                        label: t('mob.set.threeFinger'),
                        on: this.s().threeFingerSas,
                        onChangeCb: (v: boolean): void => {
                            Store.updateSettings((x: AppSettings): void => {
                                x.threeFingerSas = v;
                            });
                        }
                    }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/SettingsPages.ets", line: 746, col: 9 });
                    ViewPU.create(componentCall);
                    let paramsLambda = () => {
                        return {
                            label: t('mob.set.threeFinger'),
                            on: this.s().threeFingerSas,
                            onChangeCb: (v: boolean): void => {
                                Store.updateSettings((x: AppSettings): void => {
                                    x.threeFingerSas = v;
                                });
                            }
                        };
                    };
                    componentCall.paramsGenerator_ = paramsLambda;
                }
                else {
                    this.updateStateVarsOfChildByElmtId(elmtId, {
                        on: this.s().threeFingerSas
                    });
                }
            }, { name: "SetSwitchRow" });
        }
        {
            this.observeComponentCreation2((elmtId, isInitialRender) => {
                if (isInitialRender) {
                    let componentCall = new SetSwitchRow(this, {
                        label: t('mob.settings.cellular'),
                        on: this.s().cellWarn,
                        onChangeCb: (v: boolean): void => {
                            Store.updateSettings((x: AppSettings): void => {
                                x.cellWarn = v;
                            });
                        }
                    }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/SettingsPages.ets", line: 755, col: 9 });
                    ViewPU.create(componentCall);
                    let paramsLambda = () => {
                        return {
                            label: t('mob.settings.cellular'),
                            on: this.s().cellWarn,
                            onChangeCb: (v: boolean): void => {
                                Store.updateSettings((x: AppSettings): void => {
                                    x.cellWarn = v;
                                });
                            }
                        };
                    };
                    componentCall.paramsGenerator_ = paramsLambda;
                }
                else {
                    this.updateStateVarsOfChildByElmtId(elmtId, {
                        on: this.s().cellWarn
                    });
                }
            }, { name: "SetSwitchRow" });
        }
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 触控板灵敏度三档
            Column.create({ space: 6 });
            // 触控板灵敏度三档
            Column.width('100%');
            // 触控板灵敏度三档
            Column.padding({ left: 14, right: 14, top: 8 });
            // 触控板灵敏度三档
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.set.pointerSens'));
            Text.fontSize(13);
            Text.fontColor(this.tk().sub);
            Text.width('100%');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 8 });
            Row.width('100%');
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            ForEach.create();
            const forEachItemGenFunction = _item => {
                const lvl = _item;
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Text.create(lvl === 1 ? t('mob.set.pointerSens1')
                        : (lvl === 2 ? t('mob.set.pointerSens2') : t('mob.set.pointerSens3')));
                    Text.fontSize(13);
                    Text.fontColor(this.s().pointerSens === lvl ? '#ffffff' : this.tk().txt);
                    Text.padding({ left: 16, right: 16, top: 8, bottom: 8 });
                    Text.borderRadius(8);
                    Text.backgroundColor(this.s().pointerSens === lvl ? this.tk().acc : this.tk().panel2);
                    Text.onClick(() => {
                        Store.updateSettings((x: AppSettings): void => {
                            x.pointerSens = lvl;
                        });
                    });
                }, Text);
                Text.pop();
            };
            this.forEachUpdateFunction(elmtId, [1, 2, 3], forEachItemGenFunction, (lvl: number) => `${lvl}:${this.s().pointerSens === lvl}`, false, false);
        }, ForEach);
        ForEach.pop();
        Row.pop();
        // 触控板灵敏度三档
        Column.pop();
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        Column.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
        this.__reInitializeConsume__Internal('nav', "navStack");
        this.__storeRev.resetSource();
    }
}
export class SettingsUpdate extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__navStack = this.initializeConsume('nav', "navStack");
        this.__storeRev = this.createStorageProp('store.rev', 0, "storeRev");
        this.__checking = new ObservedPropertySimplePU(false, this, "checking");
        this.__latest = new ObservedPropertySimplePU('', this, "latest");
        this.__notes = new ObservedPropertySimplePU('', this, "notes");
        this.__hasUpdate = new ObservedPropertySimplePU(false, this, "hasUpdate");
        this.__lastMsg = new ObservedPropertySimplePU('', this, "lastMsg");
        this.__failed = new ObservedPropertySimplePU(false, this, "failed");
        this.__notesOpen = new ObservedPropertySimplePU(false, this, "notesOpen");
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: SettingsUpdate_Params) {
        if (params.checking !== undefined) {
            this.checking = params.checking;
        }
        if (params.latest !== undefined) {
            this.latest = params.latest;
        }
        if (params.notes !== undefined) {
            this.notes = params.notes;
        }
        if (params.hasUpdate !== undefined) {
            this.hasUpdate = params.hasUpdate;
        }
        if (params.lastMsg !== undefined) {
            this.lastMsg = params.lastMsg;
        }
        if (params.failed !== undefined) {
            this.failed = params.failed;
        }
        if (params.notesOpen !== undefined) {
            this.notesOpen = params.notesOpen;
        }
    }
    updateStateVars(params: SettingsUpdate_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__navStack.purgeDependencyOnElmtId(rmElmtId);
        this.__storeRev.purgeDependencyOnElmtId(rmElmtId);
        this.__checking.purgeDependencyOnElmtId(rmElmtId);
        this.__latest.purgeDependencyOnElmtId(rmElmtId);
        this.__notes.purgeDependencyOnElmtId(rmElmtId);
        this.__hasUpdate.purgeDependencyOnElmtId(rmElmtId);
        this.__lastMsg.purgeDependencyOnElmtId(rmElmtId);
        this.__failed.purgeDependencyOnElmtId(rmElmtId);
        this.__notesOpen.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__navStack.aboutToBeDeleted();
        this.__storeRev.aboutToBeDeleted();
        this.__checking.aboutToBeDeleted();
        this.__latest.aboutToBeDeleted();
        this.__notes.aboutToBeDeleted();
        this.__hasUpdate.aboutToBeDeleted();
        this.__lastMsg.aboutToBeDeleted();
        this.__failed.aboutToBeDeleted();
        this.__notesOpen.aboutToBeDeleted();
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
    private __storeRev: ObservedPropertyAbstractPU<number>;
    get storeRev() {
        return this.__storeRev.get();
    }
    set storeRev(newValue: number) {
        this.__storeRev.set(newValue);
    }
    private __checking: ObservedPropertySimplePU<boolean>;
    get checking() {
        return this.__checking.get();
    }
    set checking(newValue: boolean) {
        this.__checking.set(newValue);
    }
    /** 已通过 Ed25519 验签的清单 latestVersion（未检查 / 未通过时为空） */
    private __latest: ObservedPropertySimplePU<string>;
    get latest() {
        return this.__latest.get();
    }
    set latest(newValue: string) {
        this.__latest.set(newValue);
    }
    /** 清单 notes（更新说明；仅验签通过后展示） */
    private __notes: ObservedPropertySimplePU<string>;
    get notes() {
        return this.__notes.get();
    }
    set notes(newValue: string) {
        this.__notes.set(newValue);
    }
    /** 确有其新版本（验签通过 + latest > current，防降级） */
    private __hasUpdate: ObservedPropertySimplePU<boolean>;
    get hasUpdate() {
        return this.__hasUpdate.get();
    }
    set hasUpdate(newValue: boolean) {
        this.__hasUpdate.set(newValue);
    }
    /** 状态行（成功/失败一律如实展示，不伪装「已是最新」） */
    private __lastMsg: ObservedPropertySimplePU<string>;
    get lastMsg() {
        return this.__lastMsg.get();
    }
    set lastMsg(newValue: string) {
        this.__lastMsg.set(newValue);
    }
    /** 失败态（网络/信封/验签失败统一按失败色显示原因原文） */
    private __failed: ObservedPropertySimplePU<boolean>;
    get failed() {
        return this.__failed.get();
    }
    set failed(newValue: boolean) {
        this.__failed.set(newValue);
    }
    /** 更新说明展开态 */
    private __notesOpen: ObservedPropertySimplePU<boolean>;
    get notesOpen() {
        return this.__notesOpen.get();
    }
    set notesOpen(newValue: boolean) {
        this.__notesOpen.set(newValue);
    }
    private tk(): ThemeTokens {
        return curTokens();
    }
    /** 未落词典的新 key 兜底（lead 补字典后自动以词典为准，绝不显示裸 key） */
    private lb(key: string, zh: string): string {
        const s = t(key);
        return s === key ? zh : s;
    }
    private curVer(): string {
        // 2026-12-11 真机修正：Rt.versionShort 是 NAPI **引擎**版本（0.1.0），不是应用版本；
        // 用它会让更新页显示 v0.1.0 并把「已是最新」误判成「发现新版本」。应用版本取 ota.appVersion()。
        return appVersion();
    }
    /** 真实检查：POST check.php（信封，协议同桌面 updater.rs）→ 清单 Ed25519 多钥验签
     *  → 语义化版本比较；验签不过 = 拒绝并显示原因（不假装成功）。鸿蒙侧不下载不安装。 */
    private checkNow(): void {
        if (this.checking) {
            return;
        }
        this.checking = true;
        this.failed = false;
        this.hasUpdate = false;
        this.latest = '';
        this.notes = '';
        this.lastMsg = '';
        this.notesOpen = false;
        checkUpdate(this.curVer()).then((r: OtaCheck) => {
            this.checking = false;
            const why: string = r.reason !== undefined ? r.reason : '';
            const lt: string = r.latest !== undefined ? r.latest : '';
            if (!r.ok) {
                // 网络失败 / 信封异常 / 清单缺签名 / 验签不匹配 —— 原因原文展示
                this.failed = true;
                this.lastMsg = tp('mob.upgrade.checkFail', [why]);
                promptAction.showToast({ message: this.lastMsg, duration: 3500 });
                return;
            }
            this.latest = lt;
            this.notes = r.notes !== undefined ? r.notes : '';
            this.hasUpdate = r.hasUpdate;
            if (r.hasUpdate) {
                this.lastMsg = t('mob.upgrade.found', [lt]);
                promptAction.showToast({ message: this.lastMsg, duration: 3000 });
            }
            else {
                this.lastMsg = t('mob.upgrade.latest');
                promptAction.showToast({ message: this.lastMsg, duration: 2000 });
            }
        }).catch((e: Error) => {
            this.checking = false;
            this.failed = true;
            this.lastMsg = tp('mob.upgrade.checkFail', [e.message]);
        });
    }
    /** 打开官网下载页（@ohos.app.ability.common.startAbility；不自动安装，失败如实提示） */
    private openPage(): void {
        try {
            const ctx = getContext(this) as common.UIAbilityContext;
            openDownloadPage(ctx).catch((e: Error) => {
                const msg = `${this.lb('mob.upgrade.openFail', '打开下载页失败：')}${e.message}`;
                this.failed = true;
                this.lastMsg = msg;
                promptAction.showToast({ message: msg, duration: 3000 });
            });
        }
        catch (e) {
            const msg = `${this.lb('mob.upgrade.openFail', '打开下载页失败：')}${(e as Error).message}`;
            this.failed = true;
            this.lastMsg = msg;
        }
    }
    infoRow(label: string, value: string, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 8 });
            Row.width('100%');
            Row.height(44);
            Row.padding({ left: 14, right: 14 });
            Row.borderRadius(12);
            Row.backgroundColor(this.tk().panel);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(label);
            Text.fontSize(14);
            Text.fontColor(this.tk().txt);
            Text.layoutWeight(1);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(value);
            Text.fontSize(13);
            Text.fontColor(this.tk().sub);
        }, Text);
        Text.pop();
        Row.pop();
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.height('100%');
            Column.backgroundColor(this.tk().bg);
        }, Column);
        {
            this.observeComponentCreation2((elmtId, isInitialRender) => {
                if (isInitialRender) {
                    let componentCall = new SetNavHead(this, { title: t('mob.settings.update') }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/SettingsPages.ets", line: 916, col: 7 });
                    ViewPU.create(componentCall);
                    let paramsLambda = () => {
                        return {
                            title: t('mob.settings.update')
                        };
                    };
                    componentCall.paramsGenerator_ = paramsLambda;
                }
                else {
                    this.updateStateVarsOfChildByElmtId(elmtId, {});
                }
            }, { name: "SetNavHead" });
        }
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 10 });
            Column.width('100%');
            Column.padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 16 });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.infoRow.bind(this)(t('mob.settings.update.current'), `v${this.curVer().length > 0 ? this.curVer() : '—'}`);
        this.infoRow.bind(this)(this.lb('mob.settings.update.latest', '最新版本'), this.latest.length > 0 ? `v${this.latest}` : '—');
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel(this.checking ? tp('mob.upgrade.checkingNow') : t('mob.upgrade.check'));
            Button.width('100%');
            Button.height(44);
            Button.fontSize(14);
            Button.backgroundColor(this.checking ? this.tk().panel2 : this.tk().acc);
            Button.fontColor(this.checking ? this.tk().sub : '#ffffff');
            Button.onClick(() => this.checkNow());
        }, Button);
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.hasUpdate && this.notes.length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Column.create({ space: 6 });
                        Column.width('100%');
                        Column.padding(14);
                        Column.borderRadius(12);
                        Column.backgroundColor(this.tk().panel);
                        Column.alignItems(HorizontalAlign.Start);
                        Column.onClick(() => {
                            this.notesOpen = !this.notesOpen;
                        });
                    }, Column);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create();
                        Row.width('100%');
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(this.lb('mob.upgrade.notes', '更新说明'));
                        Text.fontSize(13);
                        Text.fontColor(this.tk().sub);
                        Text.layoutWeight(1);
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(this.notesOpen ? '▲' : '▼');
                        Text.fontSize(11);
                        Text.fontColor(this.tk().sub);
                    }, Text);
                    Text.pop();
                    Row.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(this.notes);
                        Text.fontSize(12);
                        Text.fontColor(this.tk().txt);
                        Text.width('100%');
                        Text.maxLines(this.notesOpen ? 60 : 4);
                        Text.textOverflow({ overflow: TextOverflow.Ellipsis });
                    }, Text);
                    Text.pop();
                    Column.pop();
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
            if (this.lastMsg.length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(this.lastMsg);
                        Text.fontSize(12);
                        Text.fontColor(this.failed ? '#e5484d' : this.tk().sub);
                        Text.width('100%');
                        Text.maxLines(6);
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
            if (this.hasUpdate) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Button.createWithLabel(this.lb('mob.upgrade.openPage', '打开下载页'));
                        Button.width('100%');
                        Button.height(44);
                        Button.fontSize(14);
                        Button.backgroundColor(this.tk().panel2);
                        Button.fontColor(this.tk().acc);
                        Button.onClick(() => this.openPage());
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
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        Column.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
        this.__reInitializeConsume__Internal('nav', "navStack");
        this.__storeRev.resetSource();
    }
}
export class SettingsAdvanced extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__navStack = this.initializeConsume('nav', "navStack");
        this.__storeRev = this.createStorageProp('store.rev', 0, "storeRev");
        this.__gitOpen = new ObservedPropertySimplePU(false, this, "gitOpen");
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: SettingsAdvanced_Params) {
        if (params.gitOpen !== undefined) {
            this.gitOpen = params.gitOpen;
        }
    }
    updateStateVars(params: SettingsAdvanced_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__navStack.purgeDependencyOnElmtId(rmElmtId);
        this.__storeRev.purgeDependencyOnElmtId(rmElmtId);
        this.__gitOpen.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__navStack.aboutToBeDeleted();
        this.__storeRev.aboutToBeDeleted();
        this.__gitOpen.aboutToBeDeleted();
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
    private __storeRev: ObservedPropertyAbstractPU<number>;
    get storeRev() {
        return this.__storeRev.get();
    }
    set storeRev(newValue: number) {
        this.__storeRev.set(newValue);
    }
    private __gitOpen: ObservedPropertySimplePU<boolean>;
    get gitOpen() {
        return this.__gitOpen.get();
    }
    set gitOpen(newValue: boolean) {
        this.__gitOpen.set(newValue);
    }
    private tk(): ThemeTokens {
        return curTokens();
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.height('100%');
            Column.backgroundColor(this.tk().bg);
        }, Column);
        {
            this.observeComponentCreation2((elmtId, isInitialRender) => {
                if (isInitialRender) {
                    let componentCall = new SetNavHead(this, { title: t('mob.settings.advanced') }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/SettingsPages.ets", line: 999, col: 7 });
                    ViewPU.create(componentCall);
                    let paramsLambda = () => {
                        return {
                            title: t('mob.settings.advanced')
                        };
                    };
                    componentCall.paramsGenerator_ = paramsLambda;
                }
                else {
                    this.updateStateVarsOfChildByElmtId(elmtId, {});
                }
            }, { name: "SetNavHead" });
        }
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 10 });
            Column.width('100%');
            Column.padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 16 });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // Profile Git 同步（默认折叠）
            Row.create({ space: 8 });
            // Profile Git 同步（默认折叠）
            Row.width('100%');
            // Profile Git 同步（默认折叠）
            Row.height(44);
            // Profile Git 同步（默认折叠）
            Row.padding({ left: 14 });
            // Profile Git 同步（默认折叠）
            Row.backgroundColor(this.tk().panel);
            // Profile Git 同步（默认折叠）
            Row.borderRadius(12);
            // Profile Git 同步（默认折叠）
            Row.onClick(() => {
                this.gitOpen = !this.gitOpen;
            });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.gitOpen ? '▾' : '▸');
            Text.fontSize(13);
            Text.fontColor(this.tk().sub);
            Text.width(16);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.settings.git.sync'));
            Text.fontSize(14);
            Text.fontColor(this.tk().txt);
            Text.layoutWeight(1);
        }, Text);
        Text.pop();
        // Profile Git 同步（默认折叠）
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.gitOpen) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.settings.git.syncDesc'));
                        Text.fontSize(12);
                        Text.fontColor(this.tk().sub);
                        Text.width('100%');
                        Text.padding({ left: 30 });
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
            Button.createWithLabel(t('mob.settings.logs.export'));
            Button.width('100%');
            Button.height(44);
            Button.fontSize(14);
            Button.backgroundColor(this.tk().panel);
            Button.fontColor(this.tk().txt);
            Button.onClick(() => {
                promptAction.showToast({
                    message: Rt.filesDir.length > 0 ? Rt.filesDir : '-',
                    duration: 2500
                });
            });
        }, Button);
        Button.pop();
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        Column.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
        this.__reInitializeConsume__Internal('nav', "navStack");
        this.__storeRev.resetSource();
    }
}
export class SettingsAbout extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__navStack = this.initializeConsume('nav', "navStack");
        this.__storeRev = this.createStorageProp('store.rev', 0, "storeRev");
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: SettingsAbout_Params) {
    }
    updateStateVars(params: SettingsAbout_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__navStack.purgeDependencyOnElmtId(rmElmtId);
        this.__storeRev.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__navStack.aboutToBeDeleted();
        this.__storeRev.aboutToBeDeleted();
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
    private __storeRev: ObservedPropertyAbstractPU<number>;
    get storeRev() {
        return this.__storeRev.get();
    }
    set storeRev(newValue: number) {
        this.__storeRev.set(newValue);
    }
    private tk(): ThemeTokens {
        return curTokens();
    }
    private aboutRow(label: string, value: string, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 8 });
            Row.width('100%');
            Row.height(44);
            Row.padding({ left: 14, right: 14 });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(label);
            Text.fontSize(14);
            Text.fontColor(this.tk().txt);
            Text.layoutWeight(1);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(value);
            Text.fontSize(13);
            Text.fontColor(this.tk().sub);
            Text.maxLines(1);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
        }, Text);
        Text.pop();
        Row.pop();
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.height('100%');
            Column.backgroundColor(this.tk().bg);
        }, Column);
        {
            this.observeComponentCreation2((elmtId, isInitialRender) => {
                if (isInitialRender) {
                    let componentCall = new SetNavHead(this, { title: t('mob.settings.about') }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/SettingsPages.ets", line: 1075, col: 7 });
                    ViewPU.create(componentCall);
                    let paramsLambda = () => {
                        return {
                            title: t('mob.settings.about')
                        };
                    };
                    componentCall.paramsGenerator_ = paramsLambda;
                }
                else {
                    this.updateStateVarsOfChildByElmtId(elmtId, {});
                }
            }, { name: "SetNavHead" });
        }
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 8 });
            Column.width('100%');
            Column.padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 16 });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 0 });
            Column.borderRadius(14);
            Column.backgroundColor(this.tk().panel);
            Column.clip(true);
        }, Column);
        this.aboutRow.bind(this)(t('mob.about.version'), `v${appVersion()}`);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Divider.create();
            Divider.color(this.tk().line);
            Divider.margin({ left: 14 });
        }, Divider);
        this.aboutRow.bind(this)(t('mob.about.website'), 'easyrdp.cn');
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Divider.create();
            Divider.color(this.tk().line);
            Divider.margin({ left: 14 });
        }, Divider);
        this.aboutRow.bind(this)(t('mob.about.license'), 'MIT');
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Divider.create();
            Divider.color(this.tk().line);
            Divider.margin({ left: 14 });
        }, Divider);
        this.aboutRow.bind(this)(t('mob.about.manual'), 'docs.easyrdp.cn');
        Column.pop();
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        Column.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
        this.__reInitializeConsume__Internal('nav', "navStack");
        this.__storeRev.resetSource();
    }
}

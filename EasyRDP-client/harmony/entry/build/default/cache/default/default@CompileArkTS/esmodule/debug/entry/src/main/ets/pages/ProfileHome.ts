if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface ProfileHome_Params {
    navStack?: NavPathStack;
    storeRev?: number;
    rev?: number;
}
import { t } from "@bundle:cn.easyrdp.client/entry/ets/common/i18n";
import { curTokens, SZ_PAGE_PAD } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
import type { ThemeTokens } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
export class ProfileHome extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__navStack = this.initializeConsume('nav', "navStack");
        this.__storeRev = this.createStorageProp('store.rev', 0, "storeRev");
        this.__rev = this.createStorageProp('i18n.rev', 0, "rev");
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: ProfileHome_Params) {
    }
    updateStateVars(params: ProfileHome_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__navStack.purgeDependencyOnElmtId(rmElmtId);
        this.__storeRev.purgeDependencyOnElmtId(rmElmtId);
        this.__rev.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__navStack.aboutToBeDeleted();
        this.__storeRev.aboutToBeDeleted();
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
    private __storeRev: ObservedPropertyAbstractPU<number>;
    get storeRev() {
        return this.__storeRev.get();
    }
    set storeRev(newValue: number) {
        this.__storeRev.set(newValue);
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
    private rowItem(icon: string, label: string, dest: string, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 12 });
            Row.width('100%');
            Row.height(48);
            Row.padding({ left: 12, right: 12 });
            Row.onClick(() => this.navStack.pushPathByName(dest, ''));
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(icon);
            Text.fontSize(18);
            Text.width(32);
            Text.textAlign(TextAlign.Center);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(label);
            Text.fontSize(15);
            Text.fontColor(this.tk().txt);
            Text.maxLines(1);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
            Text.layoutWeight(1);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('›');
            Text.fontSize(16);
            Text.fontColor(this.tk().sub);
        }, Text);
        Text.pop();
        Row.pop();
    }
    private sectionTitle(title: string, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(title);
            Text.fontSize(12);
            Text.fontColor(this.tk().sub);
            Text.width('100%');
            Text.padding({ left: 14, top: 8, bottom: 2 });
        }, Text);
        Text.pop();
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 8 });
            Column.width('100%');
            Column.height('100%');
            Column.backgroundColor(this.tk().bg);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.tab.profile'));
            Text.fontSize(17);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(this.tk().txt);
            Text.width('100%');
            Text.padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 12 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Scroll.create();
            Scroll.layoutWeight(1);
            Scroll.scrollBar(BarState.Auto);
            Scroll.align(Alignment.Top);
        }, Scroll);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 2 });
            Column.width('100%');
        }, Column);
        this.sectionTitle.bind(this)(t('mob.settings.security'));
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 0 });
            Column.borderRadius(14);
            Column.backgroundColor(this.tk().panel);
            Column.clip(true);
            Column.margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD });
        }, Column);
        this.rowItem.bind(this)('🔐', t('mob.bio.title'), 'SettingsBio');
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Divider.create();
            Divider.color(this.tk().line);
            Divider.margin({ left: 44 });
        }, Divider);
        this.rowItem.bind(this)('🛡️', t('mob.settings.security'), 'SettingsFingerprint');
        Column.pop();
        this.sectionTitle.bind(this)(t('mob.settings.appearance'));
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 0 });
            Column.borderRadius(14);
            Column.backgroundColor(this.tk().panel);
            Column.clip(true);
            Column.margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD });
        }, Column);
        this.rowItem.bind(this)('🎨', t('mob.settings.appearance'), 'SettingsAppearance');
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Divider.create();
            Divider.color(this.tk().line);
            Divider.margin({ left: 44 });
        }, Divider);
        this.rowItem.bind(this)('🌐', t('mob.settings.lang'), 'SettingsLanguage');
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Divider.create();
            Divider.color(this.tk().line);
            Divider.margin({ left: 44 });
        }, Divider);
        this.rowItem.bind(this)('⌨️', t('mob.settings.combo.mgmt'), 'SettingsCombo');
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Divider.create();
            Divider.color(this.tk().line);
            Divider.margin({ left: 44 });
        }, Divider);
        this.rowItem.bind(this)('🖥️', t('mob.settings.session'), 'SettingsSession');
        Column.pop();
        this.sectionTitle.bind(this)(t('mob.settings.gateway.default'));
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 0 });
            Column.borderRadius(14);
            Column.backgroundColor(this.tk().panel);
            Column.clip(true);
            Column.margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD });
        }, Column);
        this.rowItem.bind(this)('🚪', t('mob.settings.gateway.default'), 'SettingsGateway');
        Column.pop();
        this.sectionTitle.bind(this)(t('mob.settings.update'));
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 0 });
            Column.borderRadius(14);
            Column.backgroundColor(this.tk().panel);
            Column.clip(true);
            Column.margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD });
        }, Column);
        this.rowItem.bind(this)('⬆️', t('mob.settings.update'), 'SettingsUpdate');
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Divider.create();
            Divider.color(this.tk().line);
            Divider.margin({ left: 44 });
        }, Divider);
        this.rowItem.bind(this)('🧪', t('mob.settings.advanced'), 'SettingsAdvanced');
        Column.pop();
        this.sectionTitle.bind(this)(t('mob.settings.feedback'));
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 0 });
            Column.borderRadius(14);
            Column.backgroundColor(this.tk().panel);
            Column.clip(true);
            Column.margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD });
        }, Column);
        this.rowItem.bind(this)('💬', t('mob.settings.feedback'), 'FeedbackPage');
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Divider.create();
            Divider.color(this.tk().line);
            Divider.margin({ left: 44 });
        }, Divider);
        this.rowItem.bind(this)('ℹ️', t('mob.settings.about'), 'SettingsAbout');
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
            Blank.height(24);
        }, Blank);
        Blank.pop();
        Column.pop();
        Scroll.pop();
        Column.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
        this.__reInitializeConsume__Internal('nav', "navStack");
        this.__storeRev.resetSource();
        this.__rev.resetSource();
    }
}

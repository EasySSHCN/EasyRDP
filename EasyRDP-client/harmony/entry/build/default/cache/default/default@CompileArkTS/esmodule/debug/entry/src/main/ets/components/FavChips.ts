if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface FavChips_Params {
    storeRev?: number;
    onPick?: (c: ConnEntry) => void;
}
import { Store } from "@bundle:cn.easyrdp.client/entry/ets/common/profile-store";
import type { ConnEntry } from "@bundle:cn.easyrdp.client/entry/ets/common/profile-store";
import { t } from "@bundle:cn.easyrdp.client/entry/ets/common/i18n";
import { curTokens, SEM_WARN } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
import type { ThemeTokens } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
export class FavChips extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__storeRev = this.createStorageProp('store.rev', 0, "storeRev");
        this.onPick = (_c: ConnEntry) => {
        };
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: FavChips_Params) {
        if (params.onPick !== undefined) {
            this.onPick = params.onPick;
        }
    }
    updateStateVars(params: FavChips_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__storeRev.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__storeRev.aboutToBeDeleted();
        SubscriberManager.Get().delete(this.id__());
        this.aboutToBeDeletedInternal();
    }
    private __storeRev: ObservedPropertyAbstractPU<number>;
    get storeRev() {
        return this.__storeRev.get();
    }
    set storeRev(newValue: number) {
        this.__storeRev.set(newValue);
    }
    private onPick: (c: ConnEntry) => void;
    private tk(): ThemeTokens {
        return curTokens();
    }
    private favs(): ConnEntry[] {
        return Store.conns.filter((c: ConnEntry): boolean => c.fav);
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.favs().length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Scroll.create();
                        Scroll.scrollable(ScrollDirection.Horizontal);
                        Scroll.width('100%');
                    }, Scroll);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create({ space: 8 });
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        ForEach.create();
                        const forEachItemGenFunction = _item => {
                            const c = _item;
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Row.create({ space: 5 });
                                Row.padding({ left: 12, right: 12, top: 8, bottom: 8 });
                                Row.borderRadius(999);
                                Row.backgroundColor(this.tk().panel2);
                                Row.border({ width: 1, color: this.tk().line });
                                Row.constraintSize({ maxWidth: '40%' });
                                Row.onClick(() => this.onPick(c));
                            }, Row);
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Text.create('★');
                                Text.fontSize(12);
                                Text.fontColor(SEM_WARN);
                            }, Text);
                            Text.pop();
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Text.create(c.name.length > 0 ? c.name : c.host);
                                Text.fontSize(13);
                                Text.fontColor(this.tk().txt);
                                Text.maxLines(1);
                            }, Text);
                            Text.pop();
                            Row.pop();
                        };
                        this.forEachUpdateFunction(elmtId, this.favs(), forEachItemGenFunction, (c: ConnEntry) => `${c.id}:${c.name}:${c.fav}`, false, false);
                    }, ForEach);
                    ForEach.pop();
                    Row.pop();
                    Scroll.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.fav.empty'));
                        Text.fontSize(12);
                        Text.fontColor(this.tk().sub);
                        Text.width('100%');
                        Text.textAlign(TextAlign.Center);
                        Text.padding({ top: 4, bottom: 4 });
                    }, Text);
                    Text.pop();
                });
            }
        }, If);
        If.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
        this.__storeRev.resetSource();
    }
}

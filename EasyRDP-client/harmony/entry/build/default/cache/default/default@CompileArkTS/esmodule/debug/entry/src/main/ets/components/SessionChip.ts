if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface SessionBadgeText_Params {
    rtList?: RtSession[];
}
interface SessionChip_Params {
    rtList?: RtSession[];
    activeKey?: number;
}
import { Rt } from "@bundle:cn.easyrdp.client/entry/ets/common/session-runtime";
import type { RtSession } from "@bundle:cn.easyrdp.client/entry/ets/common/session-runtime";
import { t } from "@bundle:cn.easyrdp.client/entry/ets/common/i18n";
import promptAction from "@ohos:promptAction";
import { SEM_BAD, SEM_OK, SEM_WARN } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
export class SessionChip extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__rtList = this.createStorageLink('rt.list', [], "rtList");
        this.__activeKey = this.createStorageLink('rt.active', -1, "activeKey");
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: SessionChip_Params) {
    }
    updateStateVars(params: SessionChip_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__rtList.purgeDependencyOnElmtId(rmElmtId);
        this.__activeKey.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__rtList.aboutToBeDeleted();
        this.__activeKey.aboutToBeDeleted();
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
    /** R-复审 P1：chip 上的 × 是「断开」语义，必须遵守 §3 硬规则（断开二次确认）。
     *  此前一点即 Rt.close()——画布顶部 11px 小热区误触即杀掉整条会话（列表页/dock
     *  都有确认层，唯独此处没有）。 */
    private confirmClose(rt: RtSession): void {
        promptAction.showDialog({
            title: t('mob.session.disconnect'),
            message: t('mob.session.confirmDisconnect'),
            buttons: [
                { text: t('mob.action.cancel'), color: '#9ca3af' },
                { text: t('mob.dock.disconnect'), color: SEM_BAD }
            ]
        }).then((res: promptAction.ShowDialogSuccessResponse) => {
            if (res.index === 1) {
                Rt.close(rt.key);
            }
        }).catch(() => {
        });
    }
    private phaseColor(phase: string): string {
        if (phase === 'active') {
            return SEM_OK;
        }
        if (phase === 'connecting' || phase === 'reconnecting') {
            return SEM_WARN;
        }
        if (phase === 'error') {
            return SEM_BAD;
        }
        return '#6b7280';
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.rtList.length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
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
                            const rt = _item;
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Row.create({ space: 4 });
                                Row.padding({ left: 8, right: 4, top: 4, bottom: 4 });
                                Row.borderRadius(14);
                                Row.backgroundColor(rt.key === this.activeKey ? '#166534' : '#1f2937');
                                Row.border({ width: 1, color: rt.key === this.activeKey ? SEM_OK : '#374151' });
                                Row.onClick(() => {
                                    if (this.activeKey !== rt.key) {
                                        Rt.setActive(rt.key);
                                    }
                                });
                            }, Row);
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Circle.create({ width: 7, height: 7 });
                                Circle.fill(this.phaseColor(rt.phase));
                            }, Circle);
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Text.create(rt.name);
                                Text.fontSize(11);
                                Text.fontColor(rt.key === this.activeKey ? '#ffffff' : '#cbd5e1');
                                Text.maxLines(1);
                            }, Text);
                            Text.pop();
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Text.create('×');
                                Text.fontSize(13);
                                Text.fontColor(rt.id > 0 ? '#fca5a5' : '#6b7280');
                                Text.padding({ left: 2, right: 2 });
                                Text.onClick(() => {
                                    this.confirmClose(rt);
                                });
                            }, Text);
                            Text.pop();
                            Row.pop();
                        };
                        this.forEachUpdateFunction(elmtId, this.rtList, forEachItemGenFunction, (rt: RtSession) => `${rt.key}:${rt.phase}:${rt.key === this.activeKey}`, false, false);
                    }, ForEach);
                    ForEach.pop();
                    Row.pop();
                    Scroll.pop();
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
    }
}
export class SessionBadgeText extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__rtList = this.createStorageLink('rt.list', [], "rtList");
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: SessionBadgeText_Params) {
    }
    updateStateVars(params: SessionBadgeText_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__rtList.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__rtList.aboutToBeDeleted();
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
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create({ alignContent: Alignment.TopEnd });
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.tab.sessions'));
            Text.fontSize(11);
            Text.maxLines(1);
            Text.maxFontSize(11);
            Text.minFontSize(10);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.rtList.length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(`${this.rtList.length}`);
                        Text.fontSize(9);
                        Text.fontColor('#ffffff');
                        Text.backgroundColor(SEM_BAD);
                        Text.borderRadius(8);
                        Text.padding({ left: 4, right: 4, top: 1, bottom: 1 });
                        Text.translate({ x: 10, y: -6 });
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
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
    }
}

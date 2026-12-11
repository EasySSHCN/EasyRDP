if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface ConnectionCard_Params {
    conn?: ConnEntry;
    storeRev?: number;
    onConnect?: (c: ConnEntry) => void;
    onMenu?: (c: ConnEntry) => void;
}
import { Store } from "@bundle:cn.easyrdp.client/entry/ets/common/profile-store";
import type { ConnEntry } from "@bundle:cn.easyrdp.client/entry/ets/common/profile-store";
import { curTokens, GROUP_COLORS, SZ_CARD_H, SZ_COLOR_BAR, SEM_OK } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
import type { ThemeTokens } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
export class ConnectionCard extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__conn = new SynchedPropertyObjectOneWayPU(params.conn, this, "conn");
        this.__storeRev = this.createStorageProp('store.rev', 0, "storeRev");
        this.onConnect = (_c: ConnEntry) => {
        };
        this.onMenu = (_c: ConnEntry) => {
        };
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: ConnectionCard_Params) {
        if (params.onConnect !== undefined) {
            this.onConnect = params.onConnect;
        }
        if (params.onMenu !== undefined) {
            this.onMenu = params.onMenu;
        }
    }
    updateStateVars(params: ConnectionCard_Params) {
        this.__conn.reset(params.conn);
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__conn.purgeDependencyOnElmtId(rmElmtId);
        this.__storeRev.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__conn.aboutToBeDeleted();
        this.__storeRev.aboutToBeDeleted();
        SubscriberManager.Get().delete(this.id__());
        this.aboutToBeDeletedInternal();
    }
    private __conn: SynchedPropertySimpleOneWayPU<ConnEntry>;
    get conn() {
        return this.__conn.get();
    }
    set conn(newValue: ConnEntry) {
        this.__conn.set(newValue);
    }
    private __storeRev: ObservedPropertyAbstractPU<number>;
    get storeRev() {
        return this.__storeRev.get();
    }
    set storeRev(newValue: number) {
        this.__storeRev.set(newValue);
    }
    private onConnect: (c: ConnEntry) => void;
    private onMenu: (c: ConnEntry) => void;
    private tk(): ThemeTokens {
        return curTokens();
    }
    private colorOf(c: ConnEntry): string {
        if (c.groupId.length > 0) {
            const g = Store.groupById(c.groupId);
            if (g !== null) {
                return GROUP_COLORS[g.color % GROUP_COLORS.length];
            }
        }
        return GROUP_COLORS[c.color % GROUP_COLORS.length];
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.height(SZ_CARD_H);
            Row.clip(true);
            Row.borderRadius(12);
            Row.backgroundColor(this.tk().panel);
            Row.onClick(() => this.onConnect(ObservedObject.GetRawObject(this.conn)));
            globalThis.Gesture.create(GesturePriority.Low);
            LongPressGesture.create();
            LongPressGesture.onAction(() => this.onMenu(ObservedObject.GetRawObject(this.conn)));
            LongPressGesture.pop();
            globalThis.Gesture.pop();
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 分组色条 4dp
            Column.create();
            // 分组色条 4dp
            Column.width(SZ_COLOR_BAR);
            // 分组色条 4dp
            Column.height('100%');
            // 分组色条 4dp
            Column.backgroundColor(this.colorOf(ObservedObject.GetRawObject(this.conn)));
        }, Column);
        // 分组色条 4dp
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 2 });
            Column.alignItems(HorizontalAlign.Start);
            Column.layoutWeight(1);
            Column.margin({ left: 10, right: 4 });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 6 });
            Row.width('100%');
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.conn.name.length > 0 ? this.conn.name : this.conn.host);
            Text.fontSize(15);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor(this.tk().txt);
            Text.maxLines(1);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
            Text.layoutWeight(1);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 状态点：绿 = 保存的快照在线过
            Circle.create({ width: 8, height: 8 });
            // 状态点：绿 = 保存的快照在线过
            Circle.fill(this.conn.lastTs > 0 ? SEM_OK : '#6b7280');
            // 状态点：绿 = 保存的快照在线过
            Circle.opacity(this.conn.lastTs > 0 ? 1 : 0.5);
        }, Circle);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('⋯');
            Text.fontSize(16);
            Text.fontColor(this.tk().sub);
            Text.width(32);
            Text.height(32);
            Text.textAlign(TextAlign.Center);
            Text.onClick(() => this.onMenu(ObservedObject.GetRawObject(this.conn)));
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(`${this.conn.host}:${this.conn.port} · ${this.conn.user.length > 0 ? this.conn.user : '—'}`);
            Text.fontSize(12);
            Text.fontColor(this.tk().sub);
            Text.maxLines(1);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
        }, Text);
        Text.pop();
        Column.pop();
        Row.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
        this.__storeRev.resetSource();
    }
}

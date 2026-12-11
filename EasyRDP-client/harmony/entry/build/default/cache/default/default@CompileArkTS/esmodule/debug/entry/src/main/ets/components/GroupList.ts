if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface GroupList_Params {
    storeRev?: number;
    onConnect?: (c: ConnEntry) => void;
    onConnMenu?: (c: ConnEntry) => void;
    onGroupMenu?: (g: GroupEntry) => void;
}
import { Store } from "@bundle:cn.easyrdp.client/entry/ets/common/profile-store";
import type { ConnEntry, GroupEntry } from "@bundle:cn.easyrdp.client/entry/ets/common/profile-store";
import { t } from "@bundle:cn.easyrdp.client/entry/ets/common/i18n";
import { ConnectionCard } from "@bundle:cn.easyrdp.client/entry/ets/components/ConnectionCard";
import { curTokens, GROUP_COLORS, SZ_GROUP_ROW_H } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
import type { ThemeTokens } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
export class GroupList extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__storeRev = this.createStorageProp('store.rev', 0, "storeRev");
        this.onConnect = (_c: ConnEntry) => {
        };
        this.onConnMenu = (_c: ConnEntry) => {
        };
        this.onGroupMenu = (_g: GroupEntry) => {
        };
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: GroupList_Params) {
        if (params.onConnect !== undefined) {
            this.onConnect = params.onConnect;
        }
        if (params.onConnMenu !== undefined) {
            this.onConnMenu = params.onConnMenu;
        }
        if (params.onGroupMenu !== undefined) {
            this.onGroupMenu = params.onGroupMenu;
        }
    }
    updateStateVars(params: GroupList_Params) {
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
    private onConnect: (c: ConnEntry) => void;
    private onConnMenu: (c: ConnEntry) => void;
    private onGroupMenu: (g: GroupEntry) => void;
    private tk(): ThemeTokens {
        return curTokens();
    }
    private roots(): GroupEntry[] {
        return Store.groups.filter((g: GroupEntry): boolean => g.parent.length === 0);
    }
    private childrenOf(parentId: string): GroupEntry[] {
        return Store.groups.filter((g: GroupEntry): boolean => g.parent === parentId);
    }
    private countOf(groupId: string): number {
        let n = Store.connsOfGroup(groupId).length;
        this.childrenOf(groupId).forEach((g: GroupEntry) => {
            n += this.countOf(g.id);
        });
        return n;
    }
    private groupRow(g: GroupEntry, depth: number, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 8 });
            Row.width('100%');
            Row.height(SZ_GROUP_ROW_H);
            Row.padding({ left: 8 + depth * 20, right: 8 });
            Row.borderRadius(10);
            globalThis.Gesture.create(GesturePriority.Low);
            LongPressGesture.create();
            LongPressGesture.onAction(() => this.onGroupMenu(g));
            LongPressGesture.pop();
            globalThis.Gesture.pop();
            Row.onClick(() => Store.toggleCollapsed(g.id));
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(Store.isCollapsed(g.id) ? '▸' : '▾');
            Text.fontSize(13);
            Text.fontColor(this.tk().sub);
            Text.width(16);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Circle.create({ width: 10, height: 10 });
            Circle.fill(GROUP_COLORS[g.color % GROUP_COLORS.length]);
        }, Circle);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(g.name);
            Text.fontSize(14);
            Text.fontColor(this.tk().txt);
            Text.maxLines(1);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
            Text.layoutWeight(1);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(`${this.countOf(g.id)}`);
            Text.fontSize(12);
            Text.fontColor(this.tk().sub);
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (!Store.isCollapsed(g.id)) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        ForEach.create();
                        const forEachItemGenFunction = _item => {
                            const child = _item;
                            this.groupRow.bind(this)(child, depth + 1);
                        };
                        this.forEachUpdateFunction(elmtId, this.childrenOf(g.id), forEachItemGenFunction, (child: GroupEntry) => `${child.id}:${Store.isCollapsed(child.id)}:${child.color}:${child.name}`, false, false);
                    }, ForEach);
                    ForEach.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        ForEach.create();
                        const forEachItemGenFunction = _item => {
                            const c = _item;
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Column.create();
                                Column.padding({ left: 12 + depth * 20, right: 0 });
                            }, Column);
                            {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    if (isInitialRender) {
                                        let componentCall = new ConnectionCard(this, {
                                            conn: c,
                                            onConnect: (x: ConnEntry): void => this.onConnect(x),
                                            onMenu: (x: ConnEntry): void => this.onConnMenu(x)
                                        }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/components/GroupList.ets", line: 72, col: 11 });
                                        ViewPU.create(componentCall);
                                        let paramsLambda = () => {
                                            return {
                                                conn: c,
                                                onConnect: (x: ConnEntry): void => this.onConnect(x),
                                                onMenu: (x: ConnEntry): void => this.onConnMenu(x)
                                            };
                                        };
                                        componentCall.paramsGenerator_ = paramsLambda;
                                    }
                                    else {
                                        this.updateStateVarsOfChildByElmtId(elmtId, {
                                            conn: c
                                        });
                                    }
                                }, { name: "ConnectionCard" });
                            }
                            Column.pop();
                        };
                        this.forEachUpdateFunction(elmtId, Store.connsOfGroup(g.id), forEachItemGenFunction, (c: ConnEntry) => `${c.id}:${c.lastTs}:${c.name}`, false, false);
                    }, ForEach);
                    ForEach.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 2 });
            Column.width('100%');
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 顶层分组
            ForEach.create();
            const forEachItemGenFunction = _item => {
                const g = _item;
                this.groupRow.bind(this)(g, 0);
            };
            this.forEachUpdateFunction(elmtId, this.roots(), forEachItemGenFunction, (g: GroupEntry) => `${g.id}:${Store.isCollapsed(g.id)}:${g.color}:${g.name}`, false, false);
        }, ForEach);
        // 顶层分组
        ForEach.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            // 无分组
            if (Store.connsOfGroup('').length > 0 || this.roots().length === 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create({ space: 8 });
                        Row.width('100%');
                        Row.height(SZ_GROUP_ROW_H);
                        Row.padding({ left: 8, right: 8 });
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('·');
                        Text.fontSize(13);
                        Text.fontColor(this.tk().sub);
                        Text.width(16);
                        Text.textAlign(TextAlign.Center);
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.home.group.ungrouped'));
                        Text.fontSize(14);
                        Text.fontColor(this.tk().txt);
                        Text.layoutWeight(1);
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(`${Store.connsOfGroup('').length}`);
                        Text.fontSize(12);
                        Text.fontColor(this.tk().sub);
                    }, Text);
                    Text.pop();
                    Row.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        ForEach.create();
                        const forEachItemGenFunction = _item => {
                            const c = _item;
                            {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    if (isInitialRender) {
                                        let componentCall = new ConnectionCard(this, {
                                            conn: c,
                                            onConnect: (x: ConnEntry): void => this.onConnect(x),
                                            onMenu: (x: ConnEntry): void => this.onConnMenu(x)
                                        }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/components/GroupList.ets", line: 111, col: 11 });
                                        ViewPU.create(componentCall);
                                        let paramsLambda = () => {
                                            return {
                                                conn: c,
                                                onConnect: (x: ConnEntry): void => this.onConnect(x),
                                                onMenu: (x: ConnEntry): void => this.onConnMenu(x)
                                            };
                                        };
                                        componentCall.paramsGenerator_ = paramsLambda;
                                    }
                                    else {
                                        this.updateStateVarsOfChildByElmtId(elmtId, {
                                            conn: c
                                        });
                                    }
                                }, { name: "ConnectionCard" });
                            }
                        };
                        this.forEachUpdateFunction(elmtId, Store.connsOfGroup(''), forEachItemGenFunction, (c: ConnEntry) => `${c.id}:${c.lastTs}:${c.name}`, false, false);
                    }, ForEach);
                    ForEach.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        Column.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
        this.__storeRev.resetSource();
    }
}

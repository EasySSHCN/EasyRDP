if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface ConnectHome_Params {
    navStack?: NavPathStack;
    storeRev?: number;
    rev?: number;
    searchText?: string;
    moveOpen?: boolean;
    moveConnId?: string;
    renameOpen?: boolean;
    renameGroupId?: string;
    renameDraft?: string;
    cellOpen?: boolean;
    cellConnId?: string;
    menuOpen?: boolean;
    menuConnId?: string;
}
import promptAction from "@ohos:promptAction";
import pasteboard from "@ohos:pasteboard";
import connection from "@ohos:net.connection";
import { Store } from "@bundle:cn.easyrdp.client/entry/ets/common/profile-store";
import type { ConnEntry, GroupEntry } from "@bundle:cn.easyrdp.client/entry/ets/common/profile-store";
import { Rt } from "@bundle:cn.easyrdp.client/entry/ets/common/session-runtime";
import { t } from "@bundle:cn.easyrdp.client/entry/ets/common/i18n";
import { tp } from "@bundle:cn.easyrdp.client/entry/ets/common/pending";
import { curTokens, SZ_PAGE_PAD, GROUP_COLORS } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
import type { ThemeTokens } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
import { ConnectionCard } from "@bundle:cn.easyrdp.client/entry/ets/components/ConnectionCard";
import { FavChips } from "@bundle:cn.easyrdp.client/entry/ets/components/FavChips";
import { GroupList } from "@bundle:cn.easyrdp.client/entry/ets/components/GroupList";
import { appVersion } from "@bundle:cn.easyrdp.client/entry/ets/common/ota";
export class ConnectHome extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__navStack = this.initializeConsume('nav', "navStack");
        this.__storeRev = this.createStorageProp('store.rev', 0, "storeRev");
        this.__rev = this.createStorageProp('i18n.rev', 0, "rev");
        this.__searchText = new ObservedPropertySimplePU('', this, "searchText");
        this.__moveOpen = new ObservedPropertySimplePU(false, this, "moveOpen");
        this.__moveConnId = new ObservedPropertySimplePU('', this, "moveConnId");
        this.__renameOpen = new ObservedPropertySimplePU(false, this, "renameOpen");
        this.__renameGroupId = new ObservedPropertySimplePU('', this, "renameGroupId");
        this.__renameDraft = new ObservedPropertySimplePU('', this, "renameDraft");
        this.__cellOpen = new ObservedPropertySimplePU(false, this, "cellOpen");
        this.__cellConnId = new ObservedPropertySimplePU('', this, "cellConnId");
        this.__menuOpen = new ObservedPropertySimplePU(false, this, "menuOpen");
        this.__menuConnId = new ObservedPropertySimplePU('', this, "menuConnId");
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: ConnectHome_Params) {
        if (params.searchText !== undefined) {
            this.searchText = params.searchText;
        }
        if (params.moveOpen !== undefined) {
            this.moveOpen = params.moveOpen;
        }
        if (params.moveConnId !== undefined) {
            this.moveConnId = params.moveConnId;
        }
        if (params.renameOpen !== undefined) {
            this.renameOpen = params.renameOpen;
        }
        if (params.renameGroupId !== undefined) {
            this.renameGroupId = params.renameGroupId;
        }
        if (params.renameDraft !== undefined) {
            this.renameDraft = params.renameDraft;
        }
        if (params.cellOpen !== undefined) {
            this.cellOpen = params.cellOpen;
        }
        if (params.cellConnId !== undefined) {
            this.cellConnId = params.cellConnId;
        }
        if (params.menuOpen !== undefined) {
            this.menuOpen = params.menuOpen;
        }
        if (params.menuConnId !== undefined) {
            this.menuConnId = params.menuConnId;
        }
    }
    updateStateVars(params: ConnectHome_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__navStack.purgeDependencyOnElmtId(rmElmtId);
        this.__storeRev.purgeDependencyOnElmtId(rmElmtId);
        this.__rev.purgeDependencyOnElmtId(rmElmtId);
        this.__searchText.purgeDependencyOnElmtId(rmElmtId);
        this.__moveOpen.purgeDependencyOnElmtId(rmElmtId);
        this.__moveConnId.purgeDependencyOnElmtId(rmElmtId);
        this.__renameOpen.purgeDependencyOnElmtId(rmElmtId);
        this.__renameGroupId.purgeDependencyOnElmtId(rmElmtId);
        this.__renameDraft.purgeDependencyOnElmtId(rmElmtId);
        this.__cellOpen.purgeDependencyOnElmtId(rmElmtId);
        this.__cellConnId.purgeDependencyOnElmtId(rmElmtId);
        this.__menuOpen.purgeDependencyOnElmtId(rmElmtId);
        this.__menuConnId.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__navStack.aboutToBeDeleted();
        this.__storeRev.aboutToBeDeleted();
        this.__rev.aboutToBeDeleted();
        this.__searchText.aboutToBeDeleted();
        this.__moveOpen.aboutToBeDeleted();
        this.__moveConnId.aboutToBeDeleted();
        this.__renameOpen.aboutToBeDeleted();
        this.__renameGroupId.aboutToBeDeleted();
        this.__renameDraft.aboutToBeDeleted();
        this.__cellOpen.aboutToBeDeleted();
        this.__cellConnId.aboutToBeDeleted();
        this.__menuOpen.aboutToBeDeleted();
        this.__menuConnId.aboutToBeDeleted();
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
    private __searchText: ObservedPropertySimplePU<string>;
    get searchText() {
        return this.__searchText.get();
    }
    set searchText(newValue: string) {
        this.__searchText.set(newValue);
    }
    // 移动到分组：自绘全量列表（无 5 个上限）
    private __moveOpen: ObservedPropertySimplePU<boolean>;
    get moveOpen() {
        return this.__moveOpen.get();
    }
    set moveOpen(newValue: boolean) {
        this.__moveOpen.set(newValue);
    }
    private __moveConnId: ObservedPropertySimplePU<string>;
    get moveConnId() {
        return this.__moveConnId.get();
    }
    set moveConnId(newValue: string) {
        this.__moveConnId.set(newValue);
    }
    // 分组重命名层
    private __renameOpen: ObservedPropertySimplePU<boolean>;
    get renameOpen() {
        return this.__renameOpen.get();
    }
    set renameOpen(newValue: boolean) {
        this.__renameOpen.set(newValue);
    }
    private __renameGroupId: ObservedPropertySimplePU<string>;
    get renameGroupId() {
        return this.__renameGroupId.get();
    }
    set renameGroupId(newValue: string) {
        this.__renameGroupId.set(newValue);
    }
    private __renameDraft: ObservedPropertySimplePU<string>;
    get renameDraft() {
        return this.__renameDraft.get();
    }
    set renameDraft(newValue: string) {
        this.__renameDraft.set(newValue);
    }
    // 蜂窝提醒层（§7-6）
    private __cellOpen: ObservedPropertySimplePU<boolean>;
    get cellOpen() {
        return this.__cellOpen.get();
    }
    set cellOpen(newValue: boolean) {
        this.__cellOpen.set(newValue);
    }
    private __cellConnId: ObservedPropertySimplePU<string>;
    get cellConnId() {
        return this.__cellConnId.get();
    }
    set cellConnId(newValue: string) {
        this.__cellConnId.set(newValue);
    }
    // 卡片动作菜单（7 项自绘层；showActionMenu 仅支持 6 项）
    private __menuOpen: ObservedPropertySimplePU<boolean>;
    get menuOpen() {
        return this.__menuOpen.get();
    }
    set menuOpen(newValue: boolean) {
        this.__menuOpen.set(newValue);
    }
    private __menuConnId: ObservedPropertySimplePU<string>;
    get menuConnId() {
        return this.__menuConnId.get();
    }
    set menuConnId(newValue: string) {
        this.__menuConnId.set(newValue);
    }
    private tk(): ThemeTokens {
        return curTokens();
    }
    private filtered(): ConnEntry[] {
        const q = this.searchText.trim().toLowerCase();
        if (q.length === 0) {
            return [];
        }
        return Store.conns.filter((c: ConnEntry): boolean => c.name.toLowerCase().includes(q) || c.host.toLowerCase().includes(q)
            || c.user.toLowerCase().includes(q));
    }
    /** 点卡片直连：§7-4 连接前校验（bioCreds 开启时凭据读取自带 userAuth）
     *  → §7-6 蜂窝提醒 → 开会话 → M10 进度页 */
    private goConnect(c: ConnEntry): void {
        if (this.onCellular() && Store.settings.cellWarn && !Store.settings.cellOnce) {
            this.cellConnId = c.id;
            this.cellOpen = true;
            return;
        }
        this.startConnect(c);
    }
    /** 实际建会话（凭据读：bioCreds 开启走 Asset 认证读，null=未通过必须中止） */
    private startConnect(c: ConnEntry): void {
        Store.connPassAuthed(getContext(this), c.id, t('mob.bio.hint'))
            .then((pass: string | null) => {
            if (pass === null) {
                // §7-4：身份校验未通过 —— 不进会话、不落空密码（旧实现会静默用空密码直连）
                promptAction.showToast({ message: tp('mob.bio.denied'), duration: 2000 });
                return;
            }
            const key = Rt.startFromConn(c.id, c.name, c.host, c.port, c.user, pass, c.resMode);
            if (key > 0) {
                this.navStack.pushPathByName('ConnectProgress', key);
            }
            else {
                promptAction.showToast({ message: t('mob.session.cap'), duration: 2000 });
            }
        }).catch(() => {
        });
    }
    /** 当前是否蜂窝网络（取不到网络能力时按"非蜂窝"处理，不打扰用户） */
    private onCellular(): boolean {
        try {
            const net = connection.getDefaultNetSync();
            if (net === undefined || net.netId === 0) {
                return false;
            }
            const cap = connection.getNetCapabilitiesSync(net);
            for (const b of cap.bearerTypes) {
                if (b === connection.NetBearType.BEARER_CELLULAR) {
                    return true;
                }
            }
            return false;
        }
        catch (e) {
            return false;
        }
    }
    /** 复制凭据（§5 M1「复制凭据（生物锁校验）」）：校验通过才把用户名+密码写剪贴板 */
    private copyCreds(c: ConnEntry): void {
        Store.connPassAuthed(getContext(this), c.id, t('mob.bio.hint'))
            .then((pass: string | null) => {
            if (pass === null) {
                promptAction.showToast({ message: tp('mob.bio.denied'), duration: 2000 });
                return;
            }
            const text = `${c.user.length > 0 ? c.user : '-'}\n${pass.length > 0 ? pass : ''}`;
            try {
                const board = pasteboard.getSystemPasteboard();
                const data = pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, text.trim());
                board.setData(data).then(() => {
                    promptAction.showToast({ message: tp('mob.toast.copied'), duration: 1500 });
                }).catch(() => {
                    promptAction.showToast({ message: tp('mob.toast.copyFail'), duration: 2000 });
                });
            }
            catch (e) {
                promptAction.showToast({ message: tp('mob.toast.copyFail'), duration: 2000 });
            }
        }).catch(() => {
        });
    }
    private connMenu(c: ConnEntry): void {
        // 方案 §5 M1 卡片菜单共 7 项（连接/编辑/存为模板/收藏/移动到分组/复制凭据/删除）——
        // promptAction.showActionMenu 的 buttons 为 6 槽定长元组，7 项必须自绘（见 menuSheet）。
        this.menuConnId = c.id;
        this.menuOpen = true;
    }
    /** 卡片菜单项文本（按索引与 handleMenu 一一对应） */
    private menuLabels(c: ConnEntry | null): string[] {
        const fav = c !== null && c.fav;
        return [
            t('mob.card.menu.connect'),
            t('mob.card.menu.edit'),
            t('mob.card.menu.saveTemplate'),
            fav ? t('mob.card.menu.unfav') : t('mob.card.menu.fav'),
            t('mob.card.menu.moveToGroup'),
            t('mob.card.menu.copyCreds'),
            t('mob.card.menu.delete')
        ];
    }
    private handleMenu(c: ConnEntry, idx: number): void {
        if (idx === 0) {
            this.goConnect(c);
        }
        else if (idx === 1) {
            this.navStack.pushPathByName('ConnectForm', c.id);
        }
        else if (idx === 2) {
            Store.saveAsTemplate(c);
            promptAction.showToast({ message: t('mob.toast.saved'), duration: 1500 });
        }
        else if (idx === 3) {
            c.fav = !c.fav;
            Store.upsertConn(c);
        }
        else if (idx === 4) {
            this.moveConnId = c.id;
            this.moveOpen = true;
        }
        else if (idx === 5) {
            this.copyCreds(c);
        }
        else if (idx === 6) {
            this.confirmDelete(c);
        }
    }
    /** 移动到分组（全量可滚动列表；0 个分组时仅"无分组"一项） */
    private moveTo(groupId: string): void {
        const c = Store.connById(this.moveConnId);
        if (c !== null) {
            c.groupId = groupId;
            Store.upsertConn(c);
            promptAction.showToast({ message: t('mob.toast.saved'), duration: 1500 });
        }
        this.moveOpen = false;
        this.moveConnId = '';
    }
    private confirmDelete(c: ConnEntry): void {
        promptAction.showDialog({
            title: t('mob.card.menu.delete'),
            message: t('mob.conn.deleteHint'),
            buttons: [
                { text: t('mob.action.cancel'), color: this.tk().sub },
                { text: t('mob.action.delete'), color: this.tk().bad }
            ]
        }).then((res: promptAction.ShowDialogSuccessResponse) => {
            if (res.index === 1) {
                Store.deleteConn(c.id);
                promptAction.showToast({ message: t('mob.toast.deleted'), duration: 1500 });
            }
        }).catch(() => {
        });
    }
    private emptyState(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 8 });
            Column.width('100%');
            Column.padding({ top: 80, bottom: 80 });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('🖥️');
            Text.fontSize(42);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.home.empty'));
            Text.fontSize(15);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor(this.tk().txt);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.home.emptyHint'));
            Text.fontSize(13);
            Text.fontColor(this.tk().sub);
        }, Text);
        Text.pop();
        Column.pop();
    }
    /** 移动到分组弹层（方案 §5 M1：取消 5 个上限，全量列表） */
    private moveSheet(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.height('100%');
            Column.backgroundColor('rgba(0,0,0,0.45)');
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
            Blank.onClick(() => {
                this.moveOpen = false;
            });
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 6 });
            Column.width('100%');
            Column.padding(16);
            Column.borderRadius({ topLeft: 16, topRight: 16 });
            Column.backgroundColor(this.tk().panel);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.conn.moveTitle', [Store.connById(this.moveConnId)?.name ?? '']));
            Text.fontSize(15);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor(this.tk().txt);
            Text.width('100%');
            Text.maxLines(2);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            List.create({ space: 4 });
            List.height(320);
            List.scrollBar(BarState.Auto);
        }, List);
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
                    Row.create({ space: 8 });
                    Row.width('100%');
                    Row.height(44);
                    Row.padding({ left: 10, right: 10 });
                    Row.onClick(() => this.moveTo(''));
                }, Row);
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Text.create('○');
                    Text.fontSize(14);
                    Text.fontColor(this.tk().sub);
                    Text.width(18);
                }, Text);
                Text.pop();
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Text.create(t('mob.home.group.ungrouped'));
                    Text.fontSize(14);
                    Text.fontColor(this.tk().txt);
                    Text.layoutWeight(1);
                }, Text);
                Text.pop();
                Row.pop();
                ListItem.pop();
            };
            this.observeComponentCreation2(itemCreation2, ListItem);
            ListItem.pop();
        }
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            ForEach.create();
            const forEachItemGenFunction = _item => {
                const g = _item;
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
                            Row.create({ space: 8 });
                            Row.width('100%');
                            Row.height(44);
                            Row.padding({ left: 10, right: 10 });
                            Row.onClick(() => this.moveTo(g.id));
                        }, Row);
                        this.observeComponentCreation2((elmtId, isInitialRender) => {
                            Text.create('●');
                            Text.fontSize(12);
                            Text.fontColor(GROUP_COLORS[g.color % GROUP_COLORS.length]);
                            Text.width(18);
                        }, Text);
                        Text.pop();
                        this.observeComponentCreation2((elmtId, isInitialRender) => {
                            Text.create(g.name);
                            Text.fontSize(14);
                            Text.fontColor(this.tk().txt);
                            Text.layoutWeight(1);
                            Text.maxLines(1);
                            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
                        }, Text);
                        Text.pop();
                        this.observeComponentCreation2((elmtId, isInitialRender) => {
                            Text.create(`${Store.connsOfGroup(g.id).length}`);
                            Text.fontSize(11);
                            Text.fontColor(this.tk().sub);
                        }, Text);
                        Text.pop();
                        Row.pop();
                        ListItem.pop();
                    };
                    this.observeComponentCreation2(itemCreation2, ListItem);
                    ListItem.pop();
                }
            };
            this.forEachUpdateFunction(elmtId, Store.groups, forEachItemGenFunction, (g: GroupEntry) => `${g.id}:${g.name}:${Store.connsOfGroup(g.id).length}`, false, false);
        }, ForEach);
        ForEach.pop();
        List.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel(t('mob.action.cancel'));
            Button.width('100%');
            Button.height(44);
            Button.fontSize(14);
            Button.backgroundColor(this.tk().panel2);
            Button.fontColor(this.tk().txt);
            Button.onClick(() => {
                this.moveOpen = false;
            });
        }, Button);
        Button.pop();
        Column.pop();
        Column.pop();
    }
    /** 分组重命名弹层 */
    private renameSheet(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.height('100%');
            Column.backgroundColor('rgba(0,0,0,0.45)');
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
            Blank.onClick(() => {
                this.renameOpen = false;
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
            Text.create(tp('mob.group.rename'));
            Text.fontSize(15);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor(this.tk().txt);
            Text.width('100%');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            TextInput.create({ text: this.renameDraft, placeholder: tp('mob.group.renamePh') });
            TextInput.height(44);
            TextInput.fontSize(14);
            TextInput.backgroundColor(this.tk().panel2);
            TextInput.fontColor(this.tk().txt);
            TextInput.onChange((v: string) => {
                this.renameDraft = v;
            });
        }, TextInput);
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
                this.renameOpen = false;
            });
        }, Button);
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel(t('mob.action.save'));
            Button.layoutWeight(1);
            Button.height(44);
            Button.fontSize(14);
            Button.backgroundColor(this.tk().acc);
            Button.onClick(() => {
                Store.renameGroup(this.renameGroupId, this.renameDraft);
                this.renameOpen = false;
                promptAction.showToast({ message: t('mob.toast.saved'), duration: 1500 });
            });
        }, Button);
        Button.pop();
        Row.pop();
        Column.pop();
        Column.pop();
    }
    /** 蜂窝网络首连提醒（§7-6：可勾"不再提醒"，持久化到 settings.cellOnce） */
    private cellSheet(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 12 });
            Column.width('80%');
            Column.padding(16);
            Column.borderRadius(14);
            Column.backgroundColor(this.tk().panel);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.cellular.warn'));
            Text.fontSize(15);
            Text.fontColor(this.tk().txt);
            Text.textAlign(TextAlign.Center);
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
                this.cellOpen = false;
                this.cellConnId = '';
            });
        }, Button);
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel(t('mob.action.confirm'));
            Button.layoutWeight(1);
            Button.height(44);
            Button.fontSize(14);
            Button.backgroundColor(this.tk().acc);
            Button.onClick(() => {
                this.cellOpen = false;
                const c = Store.connById(this.cellConnId);
                this.cellConnId = '';
                if (c !== null) {
                    this.startConnect(c);
                }
            });
        }, Button);
        Button.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.cellular.once'));
            Text.fontSize(12);
            Text.fontColor(this.tk().acc);
            Text.onClick(() => {
                Store.updateSettings((s) => {
                    s.cellOnce = true;
                });
                this.cellOpen = false;
                const c = Store.connById(this.cellConnId);
                this.cellConnId = '';
                if (c !== null) {
                    this.startConnect(c);
                }
            });
        }, Text);
        Text.pop();
        Column.pop();
    }
    /** 卡片动作菜单（自绘：7 项全部落地，含「复制凭据（生物锁校验）」） */
    private menuSheet(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.height('100%');
            Column.backgroundColor('rgba(0,0,0,0.45)');
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
            Blank.onClick(() => {
                this.menuOpen = false;
            });
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 4 });
            Column.width('100%');
            Column.padding(16);
            Column.borderRadius({ topLeft: 16, topRight: 16 });
            Column.backgroundColor(this.tk().panel);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.menuConn()?.name ?? '');
            Text.fontSize(13);
            Text.fontColor(this.tk().sub);
            Text.width('100%');
            Text.maxLines(1);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
            Text.padding({ left: 6, bottom: 4 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            ForEach.create();
            const forEachItemGenFunction = (_item, i: number) => {
                const label = _item;
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Text.create(label);
                    Text.fontSize(15);
                    Text.fontColor(i === 6 ? this.tk().bad : (i === 0 ? this.tk().acc : this.tk().txt));
                    Text.width('100%');
                    Text.height(46);
                    Text.padding({ left: 6 });
                    Text.maxLines(1);
                    Text.onClick(() => {
                        const c = this.menuConn();
                        this.menuOpen = false;
                        if (c !== null) {
                            this.handleMenu(c, i);
                        }
                    });
                }, Text);
                Text.pop();
            };
            this.forEachUpdateFunction(elmtId, this.menuLabels(this.menuConn()), forEachItemGenFunction, (label: string, i: number) => `${i}:${label}`, true, true);
        }, ForEach);
        ForEach.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel(t('mob.action.cancel'));
            Button.width('100%');
            Button.height(44);
            Button.fontSize(14);
            Button.margin({ top: 6 });
            Button.backgroundColor(this.tk().panel2);
            Button.fontColor(this.tk().txt);
            Button.onClick(() => {
                this.menuOpen = false;
            });
        }, Button);
        Button.pop();
        Column.pop();
        Column.pop();
    }
    private menuConn(): ConnEntry | null {
        return Store.connById(this.menuConnId);
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create({ alignContent: Alignment.BottomEnd });
            Stack.width('100%');
            Stack.height('100%');
            Stack.backgroundColor(this.tk().bg);
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 12 });
            Column.width('100%');
            Column.height('100%');
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 顶栏：品牌 LOGO（与 Windows 端 src/icons/logo.png 同源）+ 产品名 + 版本角标 + ⚙
            Row.create({ space: 8 });
            // 顶栏：品牌 LOGO（与 Windows 端 src/icons/logo.png 同源）+ 产品名 + 版本角标 + ⚙
            Row.width('100%');
            // 顶栏：品牌 LOGO（与 Windows 端 src/icons/logo.png 同源）+ 产品名 + 版本角标 + ⚙
            Row.padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 12 });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Image.create({ "id": 0, "type": 30000, params: ['logo.png'], "bundleName": "cn.easyrdp.client", "moduleName": "entry" });
            Image.width(18);
            Image.height(18);
            Image.borderRadius(4);
            Image.objectFit(ImageFit.Contain);
        }, Image);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('EasyRDP');
            Text.fontSize(17);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(this.tk().txt);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(`v${appVersion()}`);
            Text.fontSize(11);
            Text.fontColor(this.tk().sub);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('⚙');
            Text.fontSize(20);
            Text.fontColor(this.tk().sub);
            Text.width(40);
            Text.height(40);
            Text.textAlign(TextAlign.Center);
            Text.onClick(() => {
                AppStorage.setOrCreate('tab.idx', 3);
            });
        }, Text);
        Text.pop();
        // 顶栏：品牌 LOGO（与 Windows 端 src/icons/logo.png 同源）+ 产品名 + 版本角标 + ⚙
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 搜索（名称/主机/用户名，跨分组）
            TextInput.create({ text: this.searchText, placeholder: t('mob.home.search.ph') });
            // 搜索（名称/主机/用户名，跨分组）
            TextInput.height(40);
            // 搜索（名称/主机/用户名，跨分组）
            TextInput.fontSize(14);
            // 搜索（名称/主机/用户名，跨分组）
            TextInput.borderRadius(12);
            // 搜索（名称/主机/用户名，跨分组）
            TextInput.backgroundColor(this.tk().panel);
            // 搜索（名称/主机/用户名，跨分组）
            TextInput.fontColor(this.tk().txt);
            // 搜索（名称/主机/用户名，跨分组）
            TextInput.placeholderColor(this.tk().sub);
            // 搜索（名称/主机/用户名，跨分组）
            TextInput.margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD });
            // 搜索（名称/主机/用户名，跨分组）
            TextInput.onChange((v: string) => {
                this.searchText = v;
            });
        }, TextInput);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 收藏横滑 chips
            Column.create();
            // 收藏横滑 chips
            Column.margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD });
        }, Column);
        {
            this.observeComponentCreation2((elmtId, isInitialRender) => {
                if (isInitialRender) {
                    let componentCall = new FavChips(this, {
                        onPick: (c: ConnEntry): void => this.goConnect(c)
                    }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/ConnectHome.ets", line: 504, col: 11 });
                    ViewPU.create(componentCall);
                    let paramsLambda = () => {
                        return {
                            onPick: (c: ConnEntry): void => this.goConnect(c)
                        };
                    };
                    componentCall.paramsGenerator_ = paramsLambda;
                }
                else {
                    this.updateStateVarsOfChildByElmtId(elmtId, {});
                }
            }, { name: "FavChips" });
        }
        // 收藏横滑 chips
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Divider.create();
            Divider.color(this.tk().line);
            Divider.margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD });
        }, Divider);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 分组树 / 搜索结果
            Scroll.create();
            // 分组树 / 搜索结果
            Scroll.layoutWeight(1);
            // 分组树 / 搜索结果
            Scroll.scrollBar(BarState.Auto);
            // 分组树 / 搜索结果
            Scroll.align(Alignment.Top);
        }, Scroll);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 4 });
            Column.width('100%');
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.searchText.trim().length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        If.create();
                        if (this.filtered().length === 0) {
                            this.ifElseBranchUpdateFunction(0, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create(t('mob.home.empty'));
                                    Text.fontSize(13);
                                    Text.fontColor(this.tk().sub);
                                    Text.width('100%');
                                    Text.textAlign(TextAlign.Center);
                                    Text.padding({ top: 40 });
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
                                Column.create();
                                Column.margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, bottom: 4 });
                            }, Column);
                            {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    if (isInitialRender) {
                                        let componentCall = new ConnectionCard(this, {
                                            conn: c,
                                            onConnect: (x: ConnEntry): void => this.goConnect(x),
                                            onMenu: (x: ConnEntry): void => this.connMenu(x)
                                        }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/ConnectHome.ets", line: 526, col: 19 });
                                        ViewPU.create(componentCall);
                                        let paramsLambda = () => {
                                            return {
                                                conn: c,
                                                onConnect: (x: ConnEntry): void => this.goConnect(x),
                                                onMenu: (x: ConnEntry): void => this.connMenu(x)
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
                        this.forEachUpdateFunction(elmtId, this.filtered(), forEachItemGenFunction, (c: ConnEntry) => `${c.id}:${c.lastTs}`, false, false);
                    }, ForEach);
                    ForEach.pop();
                });
            }
            else if (Store.conns.length === 0) {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.emptyState.bind(this)();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(2, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Column.create();
                        Column.margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD });
                    }, Column);
                    {
                        this.observeComponentCreation2((elmtId, isInitialRender) => {
                            if (isInitialRender) {
                                let componentCall = new GroupList(this, {
                                    onConnect: (x: ConnEntry): void => this.goConnect(x),
                                    onConnMenu: (x: ConnEntry): void => this.connMenu(x),
                                    onGroupMenu: (g: GroupEntry): void => this.groupMenu(g)
                                }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/ConnectHome.ets", line: 538, col: 17 });
                                ViewPU.create(componentCall);
                                let paramsLambda = () => {
                                    return {
                                        onConnect: (x: ConnEntry): void => this.goConnect(x),
                                        onConnMenu: (x: ConnEntry): void => this.connMenu(x),
                                        onGroupMenu: (g: GroupEntry): void => this.groupMenu(g)
                                    };
                                };
                                componentCall.paramsGenerator_ = paramsLambda;
                            }
                            else {
                                this.updateStateVarsOfChildByElmtId(elmtId, {});
                            }
                        }, { name: "GroupList" });
                    }
                    Column.pop();
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
            Blank.height(96);
        }, Blank);
        Blank.pop();
        Column.pop();
        // 分组树 / 搜索结果
        Scroll.pop();
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // FAB 新建连接
            Button.createWithLabel('＋');
            // FAB 新建连接
            Button.width(56);
            // FAB 新建连接
            Button.height(56);
            // FAB 新建连接
            Button.fontSize(26);
            // FAB 新建连接
            Button.fontColor('#ffffff');
            // FAB 新建连接
            Button.type(ButtonType.Circle);
            // FAB 新建连接
            Button.backgroundColor(this.tk().acc);
            // FAB 新建连接
            Button.margin({ right: SZ_PAGE_PAD, bottom: 76 });
            // FAB 新建连接
            Button.onClick(() => this.navStack.pushPathByName('ConnectForm', ''));
        }, Button);
        // FAB 新建连接
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            // 弹层（覆盖层：移动到分组 / 分组重命名 / 蜂窝提醒 / 卡片动作菜单）
            if (this.menuOpen) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.menuSheet.bind(this)();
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
            if (this.moveOpen) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.moveSheet.bind(this)();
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
            if (this.renameOpen) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.renameSheet.bind(this)();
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
            if (this.cellOpen) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create();
                        Row.width('100%');
                        Row.height('100%');
                        Row.justifyContent(FlexAlign.Center);
                        Row.backgroundColor('rgba(0,0,0,0.45)');
                    }, Row);
                    this.cellSheet.bind(this)();
                    Row.pop();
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
    /** 长按分组菜单：重命名 / 排序 / 改色 / 删除（方案 §5 M1） */
    private groupMenu(g: GroupEntry): void {
        promptAction.showActionMenu({
            title: g.name,
            buttons: [
                { text: tp('mob.group.rename'), color: this.tk().txt },
                { text: tp('mob.group.moveUp'), color: this.tk().txt },
                { text: tp('mob.group.moveDown'), color: this.tk().txt },
                { text: t('mob.group.color'), color: this.tk().txt },
                { text: t('mob.group.delete'), color: this.tk().bad }
            ]
        })
            .then((res: promptAction.ActionMenuSuccessResponse) => {
            if (res.index === 0) {
                this.renameGroupId = g.id;
                this.renameDraft = g.name;
                this.renameOpen = true;
            }
            else if (res.index === 1) {
                Store.moveGroup(g.id, -1);
            }
            else if (res.index === 2) {
                Store.moveGroup(g.id, 1);
            }
            else if (res.index === 3) {
                g.color = (g.color + 1) % GROUP_COLORS.length;
                Store.updateGroup(g);
            }
            else if (res.index === 4) {
                promptAction.showDialog({
                    title: t('mob.group.delete'),
                    message: t('mob.group.deleteHint'),
                    buttons: [
                        { text: t('mob.action.cancel'), color: this.tk().sub },
                        { text: t('mob.action.delete'), color: this.tk().bad }
                    ]
                }).then((d: promptAction.ShowDialogSuccessResponse) => {
                    if (d.index === 1) {
                        Store.deleteGroup(g.id);
                        promptAction.showToast({ message: t('mob.toast.deleted'), duration: 1500 });
                    }
                }).catch(() => {
                });
            }
        })
            .catch(() => {
        });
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

if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface SessionList_Params {
    navStack?: NavPathStack;
    rtList?: RtSession[];
    rev?: number;
}
import { Rt } from "@bundle:cn.easyrdp.client/entry/ets/common/session-runtime";
import type { RtSession } from "@bundle:cn.easyrdp.client/entry/ets/common/session-runtime";
import { Store } from "@bundle:cn.easyrdp.client/entry/ets/common/profile-store";
import { t } from "@bundle:cn.easyrdp.client/entry/ets/common/i18n";
import { tp } from "@bundle:cn.easyrdp.client/entry/ets/common/pending";
import promptAction from "@ohos:promptAction";
import { curTokens, SEM_BAD, SEM_OK, SZ_PAGE_PAD } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
import type { ThemeTokens } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
export class SessionList extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__navStack = this.initializeConsume('nav', "navStack");
        this.__rtList = this.createStorageLink('rt.list', [], "rtList");
        this.__rev = this.createStorageProp('i18n.rev', 0, "rev");
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: SessionList_Params) {
    }
    updateStateVars(params: SessionList_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__navStack.purgeDependencyOnElmtId(rmElmtId);
        this.__rtList.purgeDependencyOnElmtId(rmElmtId);
        this.__rev.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__navStack.aboutToBeDeleted();
        this.__rtList.aboutToBeDeleted();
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
    private __rtList: ObservedPropertyAbstractPU<RtSession[]>;
    get rtList() {
        return this.__rtList.get();
    }
    set rtList(newValue: RtSession[]) {
        this.__rtList.set(newValue);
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
    private fmtDur(rt: RtSession): string {
        if (rt.firstFrameAt <= 0) {
            return '';
        }
        const s = Math.floor((Date.now() - rt.firstFrameAt) / 1000);
        const m = Math.floor(s / 60);
        const h = Math.floor(m / 60);
        if (h > 0) {
            return `${h}:${m % 60 < 10 ? '0' : ''}${m % 60}:${s % 60 < 10 ? '0' : ''}${s % 60}`;
        }
        return `${m}:${s % 60 < 10 ? '0' : ''}${s % 60}`;
    }
    private resume(rt: RtSession): void {
        Rt.setActive(rt.key);
        this.navStack.pushPathByName('SessionCanvas', rt.key);
    }
    private disconnect(rt: RtSession): void {
        // 断开必须二次确认（§3 硬规则）
        promptAction.showDialog({
            title: t('mob.session.disconnect'),
            message: t('mob.session.confirmDisconnect'),
            buttons: [
                { text: t('mob.action.cancel'), color: this.tk().sub },
                { text: t('mob.dock.disconnect'), color: SEM_BAD }
            ]
        }).then((res: promptAction.ShowDialogSuccessResponse) => {
            if (res.index === 1) {
                Rt.disconnect(rt.key, 'session list');
                Rt.close(rt.key);
            }
        }).catch(() => {
        });
    }
    private disconnectAll(): void {
        promptAction.showDialog({
            title: t('mob.session.disconnectAll'),
            message: t('mob.session.confirmDisconnect'),
            buttons: [
                { text: t('mob.action.cancel'), color: this.tk().sub },
                { text: t('mob.dock.disconnect'), color: SEM_BAD }
            ]
        }).then((res: promptAction.ShowDialogSuccessResponse) => {
            if (res.index === 1) {
                Rt.closeAll();
            }
        }).catch(() => {
        });
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 10 });
            Column.width('100%');
            Column.height('100%');
            Column.backgroundColor(this.tk().bg);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 8 });
            Row.width('100%');
            Row.padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 12 });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.session.count.all', [`${this.rtList.length}`]));
            Text.fontSize(17);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(this.tk().txt);
            Text.layoutWeight(1);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.rtList.length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.session.disconnectAll'));
                        Text.fontSize(13);
                        Text.fontColor(SEM_BAD);
                        Text.padding({ left: 10, right: 10, top: 6, bottom: 6 });
                        Text.onClick(() => this.disconnectAll());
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
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.rtList.length === 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Column.create({ space: 8 });
                        Column.width('100%');
                        Column.padding({ top: 90 });
                    }, Column);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('🗂️');
                        Text.fontSize(42);
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.session.empty'));
                        Text.fontSize(15);
                        Text.fontWeight(FontWeight.Medium);
                        Text.fontColor(this.tk().txt);
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.session.emptyHint'));
                        Text.fontSize(13);
                        Text.fontColor(this.tk().sub);
                    }, Text);
                    Text.pop();
                    Column.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        List.create({ space: 10 });
                        List.width('100%');
                        List.layoutWeight(1);
                        List.padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD });
                    }, List);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        ForEach.create();
                        const forEachItemGenFunction = _item => {
                            const rt = _item;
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
                                    this.sessionCard.bind(this)(rt);
                                    ListItem.pop();
                                };
                                this.observeComponentCreation2(itemCreation2, ListItem);
                                ListItem.pop();
                            }
                        };
                        this.forEachUpdateFunction(elmtId, this.rtList, forEachItemGenFunction, (rt: RtSession) => `${rt.key}:${rt.phase}:${rt.fpsText}`, false, false);
                    }, ForEach);
                    ForEach.pop();
                    List.pop();
                });
            }
        }, If);
        If.pop();
        Column.pop();
    }
    private sessionCard(rt: RtSession, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 10 });
            Column.width('100%');
            Column.padding(12);
            Column.borderRadius(14);
            Column.backgroundColor(this.tk().panel);
            Column.border({ width: 1, color: rt.phase === 'active' ? this.tk().line : this.tk().line });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 10 });
            Row.width('100%');
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 快照缩略图（最近帧）
            Stack.create({ alignContent: Alignment.Center });
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (rt.frameUrl.length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Image.create(rt.frameUrl);
                        Image.objectFit(ImageFit.Cover);
                        Image.width(96);
                        Image.height(54);
                        Image.borderRadius(8);
                    }, Image);
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('🖥️');
                        Text.fontSize(22);
                        Text.width(96);
                        Text.height(54);
                        Text.borderRadius(8);
                        Text.backgroundColor(this.tk().panel2);
                        Text.textAlign(TextAlign.Center);
                    }, Text);
                    Text.pop();
                });
            }
        }, If);
        If.pop();
        // 快照缩略图（最近帧）
        Stack.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 3 });
            Column.alignItems(HorizontalAlign.Start);
            Column.layoutWeight(1);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 6 });
            Row.width('100%');
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Circle.create({ width: 8, height: 8 });
            Circle.fill(rt.phase === 'active' ? SEM_OK
                : (rt.phase === 'error' || rt.phase === 'closed' ? SEM_BAD : this.tk().warn));
        }, Circle);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(rt.name);
            Text.fontSize(15);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor(rt.phase === 'closed' || rt.phase === 'error'
                ? this.tk().sub : this.tk().txt);
            Text.maxLines(1);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
            Text.layoutWeight(1);
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(`${rt.host}:${rt.port}`);
            Text.fontSize(12);
            Text.fontColor(this.tk().sub);
            Text.maxLines(1);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(rt.phase === 'active'
                ? `${this.fmtDur(rt)} · ${t('mob.fps.badge', [rt.fpsText])}`
                : (rt.arcText.length > 0 ? rt.arcText
                    : (rt.errText.length > 0 ? rt.errText : '')));
            Text.fontSize(11);
            Text.fontColor(rt.phase === 'active' ? this.tk().acc
                : (rt.phase === 'error' || rt.phase === 'closed' ? SEM_BAD : this.tk().warn));
            Text.maxLines(2);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
        }, Text);
        Text.pop();
        Column.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 10 });
            Row.width('100%');
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithChild();
            Button.layoutWeight(1);
            Button.height(40);
            Button.backgroundColor(this.tk().acc);
            Button.onClick(() => this.resume(rt));
        }, Button);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.session.resume'));
            Text.fontSize(14);
            Text.maxFontSize(14);
            Text.minFontSize(12);
            Text.maxLines(1);
            Text.fontColor('#ffffff');
        }, Text);
        Text.pop();
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (rt.phase === 'closed' || rt.phase === 'error') {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Button.createWithChild();
                        Button.layoutWeight(1);
                        Button.height(40);
                        Button.backgroundColor(this.tk().panel2);
                        Button.onClick(() => {
                            // §7-4：重连走认证读（bioCreds 关闭时等价同步读）
                            if (rt.connId.length === 0) {
                                Rt.connect(rt.key, '', false);
                                return;
                            }
                            Store.connPassAuthed(getContext(this), rt.connId, t('mob.bio.hint'))
                                .then((pass: string | null) => {
                                if (pass === null) {
                                    promptAction.showToast({ message: tp('mob.bio.denied'), duration: 2000 });
                                    return;
                                }
                                Rt.connect(rt.key, pass, false);
                            }).catch(() => {
                            });
                        });
                    }, Button);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.session.reconnect'));
                        Text.fontSize(14);
                        Text.maxFontSize(14);
                        Text.minFontSize(12);
                        Text.maxLines(1);
                        Text.fontColor(this.tk().txt);
                    }, Text);
                    Text.pop();
                    Button.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithChild();
            Button.layoutWeight(1);
            Button.height(40);
            Button.backgroundColor(this.tk().panel2);
            Button.onClick(() => this.disconnect(rt));
        }, Button);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.session.disconnect'));
            Text.fontSize(14);
            Text.maxFontSize(14);
            Text.minFontSize(12);
            Text.maxLines(1);
            Text.fontColor(SEM_BAD);
        }, Text);
        Text.pop();
        Button.pop();
        Row.pop();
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

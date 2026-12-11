if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface TemplatesPage_Params {
    navStack?: NavPathStack;
    storeRev?: number;
    rev?: number;
}
import fs from "@ohos:file.fs";
import util from "@ohos:util";
import picker from "@ohos:file.picker";
import promptAction from "@ohos:promptAction";
import { Store } from "@bundle:cn.easyrdp.client/entry/ets/common/profile-store";
import type { TemplateEntry } from "@bundle:cn.easyrdp.client/entry/ets/common/profile-store";
import { t } from "@bundle:cn.easyrdp.client/entry/ets/common/i18n";
import { curTokens, SEM_BAD, SZ_PAGE_PAD } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
import type { ThemeTokens } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
export class TemplatesPage extends ViewPU {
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
    setInitiallyProvidedValue(params: TemplatesPage_Params) {
    }
    updateStateVars(params: TemplatesPage_Params) {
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
    /** 用模板新建：预填一个新连接并进表单（编辑模式写入） */
    private useTemplate(tp: TemplateEntry): void {
        const c = Store.newConn(tp.name, tp.host, tp.port, tp.user, tp.resMode);
        c.groupId = '';
        Store.upsertConn(c);
        this.navStack.replacePathByName('ConnectForm', c.id);
    }
    private delTemplate(tp: TemplateEntry): void {
        promptAction.showDialog({
            title: t('mob.tpl.delete'),
            message: tp.name,
            buttons: [
                { text: t('mob.action.cancel'), color: this.tk().sub },
                { text: t('mob.action.delete'), color: SEM_BAD }
            ]
        }).then((res: promptAction.ShowDialogSuccessResponse) => {
            if (res.index === 1) {
                Store.deleteTemplate(tp.id);
                promptAction.showToast({ message: t('mob.toast.deleted'), duration: 1500 });
            }
        }).catch(() => {
        });
    }
    /** 导出 .erdp-template（DocumentSaveOptions → files 写入；凭据已剥离） */
    private exportTemplate(tp: TemplateEntry): void {
        try {
            const doc = new picker.DocumentSaveOptions();
            doc.fileSuffixChoices = ['.erdp-template'];
            const dp = new picker.DocumentViewPicker();
            dp.save(doc).then((uris: Array<string>) => {
                if (uris.length === 0) {
                    return;
                }
                const body = JSON.stringify(tp, null, 2);
                const f = fs.openSync(uris[0], fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
                fs.writeSync(f.fd, body);
                fs.closeSync(f.fd);
                promptAction.showToast({ message: t('mob.transfer.exported', [tp.name]), duration: 2000 });
            }).catch(() => {
            });
        }
        catch (e) {
            promptAction.showToast({ message: `${(e as Error).message}`, duration: 2000 });
        }
    }
    /** 导入模板包（.erdp-template / JSON 多选） */
    private importTemplates(): void {
        try {
            const doc = new picker.DocumentSelectOptions();
            doc.maxSelectNumber = 5;
            const dp = new picker.DocumentViewPicker();
            dp.select(doc).then((uris: Array<string>) => {
                let n = 0;
                for (const uri of uris) {
                    try {
                        const f = fs.openSync(uri, fs.OpenMode.READ_ONLY);
                        const stat = fs.statSync(f.fd);
                        const buf = new ArrayBuffer(stat.size);
                        fs.readSync(f.fd, buf);
                        fs.closeSync(f.fd);
                        const obj: object = JSON.parse(new util.TextDecoder('utf-8')
                            .decodeToString(new Uint8Array(buf))) as object;
                        const src = obj as TemplateEntry;
                        if (typeof src.host === 'string' && src.host.length > 0) {
                            const tp: TemplateEntry = {
                                id: `t_${Date.now().toString(36)}${n}`,
                                name: typeof src.name === 'string' && src.name.length > 0 ? src.name : src.host,
                                host: src.host,
                                port: typeof src.port === 'number' ? src.port : 3389,
                                user: typeof src.user === 'string' ? src.user : '',
                                resMode: typeof src.resMode === 'string' ? src.resMode : '720p',
                                src: 'import', ts: Date.now()
                            };
                            Store.addTemplate(tp);
                            n++;
                        }
                    }
                    catch (e2) {
                        // 单文件损坏跳过
                    }
                }
                promptAction.showToast({
                    message: n > 0 ? t('mob.tpl.imported') : t('mob.transfer.badjson'),
                    duration: 2000
                });
            }).catch(() => {
            });
        }
        catch (e) {
        }
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 10 });
            Column.width('100%');
            Column.height('100%');
            Column.backgroundColor(this.tk().bg);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 顶栏
            Row.create({ space: 8 });
            // 顶栏
            Row.width('100%');
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('←');
            Text.fontSize(20);
            Text.fontColor(this.tk().txt);
            Text.width(40);
            Text.height(40);
            Text.textAlign(TextAlign.Center);
            Text.onClick(() => this.navStack.pop());
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.tpl.title'));
            Text.fontSize(17);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(this.tk().txt);
            Text.layoutWeight(1);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.tpl.import'));
            Text.fontSize(13);
            Text.fontColor(this.tk().acc);
            Text.padding({ left: 10, right: 10, top: 8, bottom: 8 });
            Text.onClick(() => this.importTemplates());
        }, Text);
        Text.pop();
        // 顶栏
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (Store.templates.length === 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Column.create({ space: 8 });
                        Column.width('100%');
                        Column.padding({ top: 90 });
                    }, Column);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('📋');
                        Text.fontSize(40);
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.tpl.empty'));
                        Text.fontSize(13);
                        Text.fontColor(this.tk().sub);
                        Text.textAlign(TextAlign.Center);
                        Text.width('86%');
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
                            const tp = _item;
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
                                        Column.create({ space: 8 });
                                        Column.width('100%');
                                        Column.padding(12);
                                        Column.borderRadius(14);
                                        Column.backgroundColor(this.tk().panel);
                                    }, Column);
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        Row.create({ space: 8 });
                                        Row.width('100%');
                                    }, Row);
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        Text.create(tp.name);
                                        Text.fontSize(15);
                                        Text.fontWeight(FontWeight.Medium);
                                        Text.fontColor(this.tk().txt);
                                        Text.maxLines(1);
                                        Text.textOverflow({ overflow: TextOverflow.Ellipsis });
                                        Text.layoutWeight(1);
                                    }, Text);
                                    Text.pop();
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        Text.create(this.fmtTs(tp.ts));
                                        Text.fontSize(11);
                                        Text.fontColor(this.tk().sub);
                                    }, Text);
                                    Text.pop();
                                    Row.pop();
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        Text.create(`${tp.host}:${tp.port} · ${tp.user.length > 0 ? tp.user : '—'} · ${tp.resMode}`);
                                        Text.fontSize(12);
                                        Text.fontColor(this.tk().sub);
                                        Text.maxLines(1);
                                        Text.textOverflow({ overflow: TextOverflow.Ellipsis });
                                    }, Text);
                                    Text.pop();
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        Row.create({ space: 8 });
                                        Row.width('100%');
                                    }, Row);
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        Button.createWithChild();
                                        Button.layoutWeight(1);
                                        Button.height(38);
                                        Button.backgroundColor(this.tk().acc);
                                        Button.onClick(() => this.useTemplate(tp));
                                    }, Button);
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        Text.create(t('mob.tpl.use'));
                                        Text.fontSize(13);
                                        Text.maxFontSize(13);
                                        Text.minFontSize(11);
                                        Text.maxLines(1);
                                        Text.fontColor('#ffffff');
                                    }, Text);
                                    Text.pop();
                                    Button.pop();
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        Button.createWithChild();
                                        Button.layoutWeight(1.4);
                                        Button.height(38);
                                        Button.backgroundColor(this.tk().panel2);
                                        Button.onClick(() => this.exportTemplate(tp));
                                    }, Button);
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        Text.create(t('mob.tpl.export'));
                                        Text.fontSize(13);
                                        Text.maxFontSize(13);
                                        Text.minFontSize(11);
                                        Text.maxLines(1);
                                        Text.fontColor(this.tk().txt);
                                    }, Text);
                                    Text.pop();
                                    Button.pop();
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        Button.createWithChild();
                                        Button.layoutWeight(0.8);
                                        Button.height(38);
                                        Button.backgroundColor(this.tk().panel2);
                                        Button.onClick(() => this.delTemplate(tp));
                                    }, Button);
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        Text.create(t('mob.action.delete'));
                                        Text.fontSize(13);
                                        Text.maxFontSize(13);
                                        Text.minFontSize(11);
                                        Text.maxLines(1);
                                        Text.fontColor(SEM_BAD);
                                    }, Text);
                                    Text.pop();
                                    Button.pop();
                                    Row.pop();
                                    Column.pop();
                                    ListItem.pop();
                                };
                                this.observeComponentCreation2(itemCreation2, ListItem);
                                ListItem.pop();
                            }
                        };
                        this.forEachUpdateFunction(elmtId, Store.templates, forEachItemGenFunction, (tp: TemplateEntry) => `${tp.id}:${tp.name}:${Store.templates.length}`, false, false);
                    }, ForEach);
                    ForEach.pop();
                    List.pop();
                });
            }
        }, If);
        If.pop();
        Column.pop();
    }
    private fmtTs(ts: number): string {
        const d = new Date(ts);
        const p = (n: number): string => n < 10 ? `0${n}` : `${n}`;
        return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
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

if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface FeedbackPage_Params {
    navStack?: NavPathStack;
    rev?: number;
    cat?: string;
    contact?: string;
    body?: string;
    busy?: boolean;
    errText?: string;
}
import promptAction from "@ohos:promptAction";
import { t } from "@bundle:cn.easyrdp.client/entry/ets/common/i18n";
import { Rt } from "@bundle:cn.easyrdp.client/entry/ets/common/session-runtime";
import { screenText, submitFeedback } from "@bundle:cn.easyrdp.client/entry/ets/common/feedbackclient";
import type { FeedbackOutcome } from "@bundle:cn.easyrdp.client/entry/ets/common/feedbackclient";
import { appVersion } from "@bundle:cn.easyrdp.client/entry/ets/common/ota";
import { curTokens, SEM_BAD, SZ_PAGE_PAD } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
import type { ThemeTokens } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
export class FeedbackPage extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__navStack = this.initializeConsume('nav', "navStack");
        this.__rev = this.createStorageProp('i18n.rev', 0, "rev");
        this.__cat = new ObservedPropertySimplePU('suggest', this, "cat");
        this.__contact = new ObservedPropertySimplePU('', this, "contact");
        this.__body = new ObservedPropertySimplePU('', this, "body");
        this.__busy = new ObservedPropertySimplePU(false, this, "busy");
        this.__errText = new ObservedPropertySimplePU('', this, "errText");
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: FeedbackPage_Params) {
        if (params.cat !== undefined) {
            this.cat = params.cat;
        }
        if (params.contact !== undefined) {
            this.contact = params.contact;
        }
        if (params.body !== undefined) {
            this.body = params.body;
        }
        if (params.busy !== undefined) {
            this.busy = params.busy;
        }
        if (params.errText !== undefined) {
            this.errText = params.errText;
        }
    }
    updateStateVars(params: FeedbackPage_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__navStack.purgeDependencyOnElmtId(rmElmtId);
        this.__rev.purgeDependencyOnElmtId(rmElmtId);
        this.__cat.purgeDependencyOnElmtId(rmElmtId);
        this.__contact.purgeDependencyOnElmtId(rmElmtId);
        this.__body.purgeDependencyOnElmtId(rmElmtId);
        this.__busy.purgeDependencyOnElmtId(rmElmtId);
        this.__errText.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__navStack.aboutToBeDeleted();
        this.__rev.aboutToBeDeleted();
        this.__cat.aboutToBeDeleted();
        this.__contact.aboutToBeDeleted();
        this.__body.aboutToBeDeleted();
        this.__busy.aboutToBeDeleted();
        this.__errText.aboutToBeDeleted();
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
    private __cat: ObservedPropertySimplePU<string>; // suggest | bug | other
    get cat() {
        return this.__cat.get();
    }
    set cat(newValue: string) {
        this.__cat.set(newValue);
    }
    private __contact: ObservedPropertySimplePU<string>;
    get contact() {
        return this.__contact.get();
    }
    set contact(newValue: string) {
        this.__contact.set(newValue);
    }
    private __body: ObservedPropertySimplePU<string>;
    get body() {
        return this.__body.get();
    }
    set body(newValue: string) {
        this.__body.set(newValue);
    }
    private __busy: ObservedPropertySimplePU<boolean>;
    get busy() {
        return this.__busy.get();
    }
    set busy(newValue: boolean) {
        this.__busy.set(newValue);
    }
    private __errText: ObservedPropertySimplePU<string>;
    get errText() {
        return this.__errText.get();
    }
    set errText(newValue: string) {
        this.__errText.set(newValue);
    }
    private tk(): ThemeTokens {
        return curTokens();
    }
    private lenOk(): boolean {
        const n = this.body.trim().length;
        return n >= 5 && n <= 2000;
    }
    /** 真实提交（桌面同端点同信封）；成功后清空草稿，失败保留并显示服务端原因 */
    private submit(): void {
        if (!this.lenOk()) {
            promptAction.showToast({ message: t('mob.feedback.errLen'), duration: 2000 });
            return;
        }
        if (this.busy) {
            return;
        }
        this.busy = true;
        this.errText = '';
        const ver = appVersion();
        const scr = screenText(Rt.canvasW, Rt.canvasH);
        submitFeedback(this.cat, this.contact.trim(), this.body.trim(), ver, scr)
            .then((r: FeedbackOutcome) => {
            this.busy = false;
            if (r.ok) {
                this.body = '';
                this.errText = '';
                promptAction.showToast({ message: t('mob.feedback.ok'), duration: 2200 });
                this.navStack.pop();
            }
            else {
                this.errText = `${t('fb.msg.fail')}：${r.message}`;
                promptAction.showToast({ message: this.errText, duration: 3000 });
            }
        }).catch((e: Error) => {
            this.busy = false;
            this.errText = `${t('fb.msg.fail')}：${e.message}`;
            promptAction.showToast({ message: this.errText, duration: 3000 });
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
            Text.create(t('mob.feedback.title'));
            Text.fontSize(17);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(this.tk().txt);
            Text.layoutWeight(1);
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Scroll.create();
            Scroll.layoutWeight(1);
            Scroll.scrollBar(BarState.Auto);
            Scroll.align(Alignment.Top);
        }, Scroll);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 12 });
            Column.width('100%');
            Column.padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 12 });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 分类
            Column.create({ space: 6 });
            // 分类
            Column.width('100%');
            // 分类
            Column.padding(14);
            // 分类
            Column.borderRadius(14);
            // 分类
            Column.backgroundColor(this.tk().panel);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.feedback.category'));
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
                const pair = _item;
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Text.create(pair[1]);
                    Text.fontSize(13);
                    Text.fontColor(this.cat === pair[0] ? '#ffffff' : this.tk().txt);
                    Text.padding({ left: 12, right: 12, top: 8, bottom: 8 });
                    Text.borderRadius(8);
                    Text.backgroundColor(this.cat === pair[0] ? this.tk().acc : this.tk().panel2);
                    Text.onClick(() => {
                        this.cat = pair[0];
                    });
                }, Text);
                Text.pop();
            };
            this.forEachUpdateFunction(elmtId, [['suggest', t('mob.feedback.cat.suggest')],
                ['bug', t('mob.feedback.cat.bug')],
                ['other', t('mob.feedback.cat.other')]], forEachItemGenFunction, (pair: string[]) => `${pair[0]}:${this.cat === pair[0]}`, false, false);
        }, ForEach);
        ForEach.pop();
        Row.pop();
        // 分类
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 联系方式（选填）
            Column.create({ space: 6 });
            // 联系方式（选填）
            Column.width('100%');
            // 联系方式（选填）
            Column.padding(14);
            // 联系方式（选填）
            Column.borderRadius(14);
            // 联系方式（选填）
            Column.backgroundColor(this.tk().panel);
            // 联系方式（选填）
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.feedback.contact'));
            Text.fontSize(13);
            Text.fontColor(this.tk().sub);
            Text.width('100%');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            TextInput.create({ text: this.contact, placeholder: 'email@' });
            TextInput.height(44);
            TextInput.fontSize(14);
            TextInput.backgroundColor(this.tk().panel2);
            TextInput.fontColor(this.tk().txt);
            TextInput.onChange((v: string) => {
                this.contact = v;
            });
        }, TextInput);
        // 联系方式（选填）
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 内容（计数）
            Column.create({ space: 6 });
            // 内容（计数）
            Column.width('100%');
            // 内容（计数）
            Column.padding(14);
            // 内容（计数）
            Column.borderRadius(14);
            // 内容（计数）
            Column.backgroundColor(this.tk().panel);
            // 内容（计数）
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.feedback.content.ph'));
            Text.fontSize(13);
            Text.fontColor(this.tk().sub);
            Text.layoutWeight(1);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.feedback.count', [`${this.body.trim().length}`]));
            Text.fontSize(12);
            Text.fontColor(this.lenOk() ? this.tk().ok : SEM_BAD);
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            TextArea.create({ text: this.body, placeholder: '' });
            TextArea.height(160);
            TextArea.fontSize(14);
            TextArea.backgroundColor(this.tk().panel2);
            TextArea.fontColor(this.tk().txt);
            TextArea.width('100%');
            TextArea.onChange((v: string) => {
                this.body = v;
            });
        }, TextArea);
        // 内容（计数）
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 提交（真实通道；提交中禁用防重复，失败展示服务端原因）
            Button.createWithChild();
            // 提交（真实通道；提交中禁用防重复，失败展示服务端原因）
            Button.width('100%');
            // 提交（真实通道；提交中禁用防重复，失败展示服务端原因）
            Button.height(46);
            // 提交（真实通道；提交中禁用防重复，失败展示服务端原因）
            Button.backgroundColor(this.busy ? this.tk().panel2 : (this.lenOk() ? this.tk().acc : this.tk().panel2));
            // 提交（真实通道；提交中禁用防重复，失败展示服务端原因）
            Button.enabled(!this.busy);
            // 提交（真实通道；提交中禁用防重复，失败展示服务端原因）
            Button.onClick(() => this.submit());
        }, Button);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.busy ? t('fb.msg.submitting') : t('mob.feedback.submit'));
            Text.fontSize(15);
            Text.maxFontSize(15);
            Text.minFontSize(12);
            Text.maxLines(1);
            Text.fontColor(this.busy ? this.tk().sub : '#ffffff');
        }, Text);
        Text.pop();
        // 提交（真实通道；提交中禁用防重复，失败展示服务端原因）
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.errText.length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(this.errText);
                        Text.fontSize(12);
                        Text.fontColor(SEM_BAD);
                        Text.width('100%');
                        Text.maxLines(3);
                    }, Text);
                    Text.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('fb.privacy'));
                        Text.fontSize(12);
                        Text.fontColor(this.tk().sub);
                        Text.width('100%');
                        Text.textAlign(TextAlign.Center);
                        Text.maxLines(2);
                    }, Text);
                    Text.pop();
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
            Blank.height(20);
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
        this.__rev.resetSource();
    }
}

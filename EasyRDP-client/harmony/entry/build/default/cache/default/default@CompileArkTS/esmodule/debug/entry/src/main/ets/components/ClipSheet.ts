if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface ClipSheet_Params {
    rtList?: RtSession[];
    activeKey?: number;
    clipText?: string;
    lastResult?: string;
}
import { Rt, RtSession } from "@bundle:cn.easyrdp.client/entry/ets/common/session-runtime";
import { t } from "@bundle:cn.easyrdp.client/entry/ets/common/i18n";
import promptAction from "@ohos:promptAction";
import { curTokens } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
import type { ThemeTokens } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
export class ClipSheet extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__rtList = this.createStorageLink('rt.list', [], "rtList");
        this.__activeKey = this.createStorageLink('rt.active', -1, "activeKey");
        this.__clipText = new ObservedPropertySimplePU('', this, "clipText");
        this.__lastResult = new ObservedPropertySimplePU('', this, "lastResult");
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: ClipSheet_Params) {
        if (params.clipText !== undefined) {
            this.clipText = params.clipText;
        }
        if (params.lastResult !== undefined) {
            this.lastResult = params.lastResult;
        }
    }
    updateStateVars(params: ClipSheet_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__rtList.purgeDependencyOnElmtId(rmElmtId);
        this.__activeKey.purgeDependencyOnElmtId(rmElmtId);
        this.__clipText.purgeDependencyOnElmtId(rmElmtId);
        this.__lastResult.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__rtList.aboutToBeDeleted();
        this.__activeKey.aboutToBeDeleted();
        this.__clipText.aboutToBeDeleted();
        this.__lastResult.aboutToBeDeleted();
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
    private rt(): RtSession {
        const r = this.rtList.find((x: RtSession): boolean => x.key === this.activeKey);
        return r !== undefined ? r : new RtSession();
    }
    private __clipText: ObservedPropertySimplePU<string>;
    get clipText() {
        return this.__clipText.get();
    }
    set clipText(newValue: string) {
        this.__clipText.set(newValue);
    }
    private __lastResult: ObservedPropertySimplePU<string>;
    get lastResult() {
        return this.__lastResult.get();
    }
    set lastResult(newValue: string) {
        this.__lastResult.set(newValue);
    }
    private tk(): ThemeTokens {
        return curTokens();
    }
    private readRemote(): void {
        this.clipText = Rt.recentClipText();
        this.lastResult = this.clipText.length > 0 ? t('mob.clip.readDone') : t('mob.clip.empty');
    }
    private writeRemote(): void {
        if (Rt.sendTextDirect(this.rt(), this.clipText)) {
            this.lastResult = t('mob.clip.writeDone');
        }
    }
    private sendFile(): void {
        // 对接点：CLIPRDR FileContents 上行（引擎已支持），移动端 picker + 通道 UI 后续开放
        promptAction.showToast({ message: t('mob.clip.fileTodo'), duration: 3000 });
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 10 });
            Column.width('100%');
            Column.padding(12);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 10 });
            Row.width('100%');
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithChild();
            Button.layoutWeight(1);
            Button.height(44);
            Button.backgroundColor(this.tk().acc);
            Button.onClick(() => this.readRemote());
        }, Button);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.clip.readRemote'));
            Text.fontSize(14);
            Text.maxFontSize(14);
            Text.minFontSize(12);
            Text.maxLines(1);
            Text.fontColor('#ffffff');
        }, Text);
        Text.pop();
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithChild();
            Button.layoutWeight(1);
            Button.height(44);
            Button.backgroundColor(this.tk().panel2);
            Button.onClick(() => this.writeRemote());
        }, Button);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.clip.writeRemote'));
            Text.fontSize(14);
            Text.maxFontSize(14);
            Text.minFontSize(12);
            Text.maxLines(1);
            Text.fontColor(this.tk().txt);
        }, Text);
        Text.pop();
        Button.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.clip.preview.ph'));
            Text.fontSize(12);
            Text.fontColor(this.tk().sub);
            Text.width('100%');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            TextArea.create({ text: this.clipText, placeholder: t('mob.clip.empty') });
            TextArea.height(96);
            TextArea.fontSize(13);
            TextArea.backgroundColor(this.tk().panel2);
            TextArea.fontColor(this.tk().txt);
            TextArea.width('100%');
            TextArea.onChange((v: string) => {
                this.clipText = v;
            });
        }, TextArea);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.lastResult.length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(this.lastResult);
                        Text.fontSize(12);
                        Text.fontColor(this.tk().ok);
                        Text.maxLines(2);
                        Text.textOverflow({ overflow: TextOverflow.Ellipsis });
                        Text.width('100%');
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
            Button.createWithChild();
            Button.width('100%');
            Button.height(44);
            Button.backgroundColor(this.tk().panel2);
            Button.onClick(() => this.sendFile());
        }, Button);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.clip.sendFiles'));
            Text.fontSize(14);
            Text.maxFontSize(14);
            Text.minFontSize(12);
            Text.maxLines(1);
            Text.fontColor(this.tk().txt);
        }, Text);
        Text.pop();
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.clip.dirHint'));
            Text.fontSize(11);
            Text.fontColor(this.tk().sub);
            Text.width('100%');
            Text.maxLines(2);
        }, Text);
        Text.pop();
        Column.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
    }
}

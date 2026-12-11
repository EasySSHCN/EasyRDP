if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface KbdBar_Params {
    rtList?: RtSession[];
    activeKey?: number;
    mods?: number[];
    modLock?: boolean[];
    kbText?: string;
    kbLen?: number;
    lastModTs?: number[];
}
import { Rt, RtSession } from "@bundle:cn.easyrdp.client/entry/ets/common/session-runtime";
import { t } from "@bundle:cn.easyrdp.client/entry/ets/common/i18n";
import { curTokens } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
import type { ThemeTokens } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
const VK_CTRL: number = 0x11;
const VK_ALT: number = 0x12;
const VK_SHIFT: number = 0x10;
const VK_WIN: number = 0x5B;
/** 系统键行条目（横滑） */
interface SysKey {
    label: string;
    vk: number;
}
const SYS_KEYS: SysKey[] = [
    { label: 'Esc', vk: 0x1B },
    { label: 'Tab', vk: 0x09 },
    { label: '←', vk: 0x25 },
    { label: '→', vk: 0x27 },
    { label: '↑', vk: 0x26 },
    { label: '↓', vk: 0x28 },
    { label: 'Del', vk: 0x2E },
    { label: 'Home', vk: 0x24 },
    { label: 'End', vk: 0x23 },
    { label: 'PgUp', vk: 0x21 },
    { label: 'PgDn', vk: 0x22 },
    { label: 'F1', vk: 0x70 },
    { label: 'F2', vk: 0x71 },
    { label: 'F3', vk: 0x72 },
    { label: 'F4', vk: 0x73 },
    { label: 'F5', vk: 0x74 },
    { label: 'F6', vk: 0x75 },
    { label: 'F7', vk: 0x76 },
    { label: 'F8', vk: 0x77 },
    { label: 'F9', vk: 0x78 },
    { label: 'F10', vk: 0x79 },
    { label: 'F11', vk: 0x7A },
    { label: 'F12', vk: 0x7B }
];
export class KbdBar extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__rtList = this.createStorageLink('rt.list', [], "rtList");
        this.__activeKey = this.createStorageLink('rt.active', -1, "activeKey");
        this.__mods = new ObservedPropertyObjectPU([], this, "mods");
        this.__modLock = new ObservedPropertyObjectPU([false, false, false, false], this, "modLock");
        this.__kbText = new ObservedPropertySimplePU('', this, "kbText");
        this.kbLen = 0;
        this.lastModTs = [0, 0, 0, 0];
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: KbdBar_Params) {
        if (params.mods !== undefined) {
            this.mods = params.mods;
        }
        if (params.modLock !== undefined) {
            this.modLock = params.modLock;
        }
        if (params.kbText !== undefined) {
            this.kbText = params.kbText;
        }
        if (params.kbLen !== undefined) {
            this.kbLen = params.kbLen;
        }
        if (params.lastModTs !== undefined) {
            this.lastModTs = params.lastModTs;
        }
    }
    updateStateVars(params: KbdBar_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__rtList.purgeDependencyOnElmtId(rmElmtId);
        this.__activeKey.purgeDependencyOnElmtId(rmElmtId);
        this.__mods.purgeDependencyOnElmtId(rmElmtId);
        this.__modLock.purgeDependencyOnElmtId(rmElmtId);
        this.__kbText.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__rtList.aboutToBeDeleted();
        this.__activeKey.aboutToBeDeleted();
        this.__mods.aboutToBeDeleted();
        this.__modLock.aboutToBeDeleted();
        this.__kbText.aboutToBeDeleted();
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
    private __mods: ObservedPropertyObjectPU<number[]>;
    get mods() {
        return this.__mods.get();
    }
    set mods(newValue: number[]) {
        this.__mods.set(newValue);
    }
    private __modLock: ObservedPropertyObjectPU<boolean[]>;
    get modLock() {
        return this.__modLock.get();
    }
    set modLock(newValue: boolean[]) {
        this.__modLock.set(newValue);
    }
    private __kbText: ObservedPropertySimplePU<string>;
    get kbText() {
        return this.__kbText.get();
    }
    set kbText(newValue: string) {
        this.__kbText.set(newValue);
    }
    private kbLen: number;
    private lastModTs: number[];
    private static readonly LOCK_MS: number = 300;
    private static readonly MOD_VKS: number[] = [VK_CTRL, VK_ALT, VK_SHIFT, VK_WIN];
    private static readonly MOD_LABELS: string[] = ['Ctrl', 'Alt', 'Shift', 'Win'];
    private tk(): ThemeTokens {
        return curTokens();
    }
    /** 粘滞修饰键：点亮 = 下次键入组合；双击（≤300ms）锁定 */
    private toggleMod(idx: number): void {
        const now = Date.now();
        if (now - this.lastModTs[idx] <= KbdBar.LOCK_MS) {
            this.modLock[idx] = !this.modLock[idx];
        }
        this.lastModTs[idx] = now;
        const vk = KbdBar.MOD_VKS[idx];
        if (this.mods.includes(vk)) {
            this.mods = this.mods.filter((m: number): boolean => m !== vk);
        }
        else {
            this.mods.push(vk);
        }
    }
    /** 发送后熄灭未锁定的修饰键 */
    private burnMods(): void {
        const kept: number[] = [];
        for (let i = 0; i < KbdBar.MOD_VKS.length; i++) {
            if (this.modLock[i] && this.mods.includes(KbdBar.MOD_VKS[i])) {
                kept.push(KbdBar.MOD_VKS[i]);
            }
        }
        this.mods = kept;
    }
    private sendSys(vk: number): void {
        Rt.sendCombo(this.rt(), this.mods, vk, 'kbd');
        this.burnMods();
    }
    private onInput(v: string): void {
        this.kbLen = Rt.onKbInput(this.rt(), this.mods, v, this.kbLen);
        this.kbText = v;
        this.burnMods();
    }
    private clearKb(): void {
        this.kbText = '';
        this.kbLen = 0;
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 6 });
            Column.padding(8);
            Column.borderRadius(12);
            Column.backgroundColor(this.tk().panel);
            Column.border({ width: 1, color: this.tk().line });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 粘滞修饰键行
            Row.create({ space: 8 });
            // 粘滞修饰键行
            Row.width('100%');
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            ForEach.create();
            const forEachItemGenFunction = _item => {
                const i = _item;
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Text.create(`${KbdBar.MOD_LABELS[i]}${this.modLock[i] ? '🔒' : ''}`);
                    Text.fontSize(12);
                    Text.fontColor(this.mods.includes(KbdBar.MOD_VKS[i]) ? '#ffffff' : this.tk().txt);
                    Text.padding({ left: 12, right: 12, top: 7, bottom: 7 });
                    Text.borderRadius(8);
                    Text.backgroundColor(this.mods.includes(KbdBar.MOD_VKS[i])
                        ? this.tk().acc : this.tk().panel2);
                    Text.onClick(() => this.toggleMod(i));
                }, Text);
                Text.pop();
            };
            this.forEachUpdateFunction(elmtId, [0, 1, 2, 3], forEachItemGenFunction, (i: number) => `${i}:${this.mods.includes(KbdBar.MOD_VKS[i])}:${this.modLock[i]}`, false, false);
        }, ForEach);
        ForEach.pop();
        // 粘滞修饰键行
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 系统键行（横滑）
            Scroll.create();
            // 系统键行（横滑）
            Scroll.scrollable(ScrollDirection.Horizontal);
            // 系统键行（横滑）
            Scroll.width('100%');
        }, Scroll);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 6 });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            ForEach.create();
            const forEachItemGenFunction = _item => {
                const k = _item;
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Text.create(k.label);
                    Text.fontSize(12);
                    Text.fontColor(this.tk().txt);
                    Text.padding({ left: 10, right: 10, top: 7, bottom: 7 });
                    Text.borderRadius(8);
                    Text.backgroundColor(this.tk().panel2);
                    Text.onClick(() => this.sendSys(k.vk));
                }, Text);
                Text.pop();
            };
            this.forEachUpdateFunction(elmtId, SYS_KEYS, forEachItemGenFunction, (k: SysKey) => k.label, false, false);
        }, ForEach);
        ForEach.pop();
        Row.pop();
        // 系统键行（横滑）
        Scroll.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // IME 输入行
            Row.create({ space: 6 });
            // IME 输入行
            Row.width('100%');
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            TextInput.create({ text: this.kbText, placeholder: t('mob.kbd.placeholder') });
            TextInput.height(36);
            TextInput.fontSize(13);
            TextInput.layoutWeight(1);
            TextInput.backgroundColor(this.tk().panel2);
            TextInput.fontColor(this.tk().txt);
            TextInput.onChange((v: string) => this.onInput(v));
            TextInput.onSubmit(() => {
                Rt.sendChar(this.rt(), '\n', ObservedObject.GetRawObject(this.mods), 'kb');
                this.burnMods();
            });
        }, TextInput);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel(t('mob.kbd.enter'));
            Button.height(36);
            Button.fontSize(12);
            Button.padding({ left: 12, right: 12 });
            Button.backgroundColor(this.tk().panel2);
            Button.fontColor(this.tk().txt);
            Button.onClick(() => {
                Rt.sendChar(this.rt(), '\n', ObservedObject.GetRawObject(this.mods), 'kb');
                this.burnMods();
            });
        }, Button);
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel(t('mob.kbd.clear'));
            Button.height(36);
            Button.fontSize(12);
            Button.padding({ left: 12, right: 12 });
            Button.backgroundColor(this.tk().panel2);
            Button.fontColor(this.tk().txt);
            Button.onClick(() => this.clearKb());
        }, Button);
        Button.pop();
        // IME 输入行
        Row.pop();
        Column.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
    }
}

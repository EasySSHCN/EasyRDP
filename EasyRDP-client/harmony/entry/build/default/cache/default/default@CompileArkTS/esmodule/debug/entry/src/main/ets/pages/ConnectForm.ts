if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface ConnectForm_Params {
    navStack?: NavPathStack;
    storeRev?: number;
    editingId?: string;
    host?: string;
    port?: string;
    user?: string;
    pass?: string;
    name?: string;
    showPass?: boolean;
    resMode?: string;
    groupId?: string;
    colorIdx?: number;
    gwOn?: boolean;
    gwAddr?: string;
    gwMode?: string;
    gwToken?: string;
    gwOtp?: string;
    gwBackups?: string[];
    gwFp?: string;
    gwHealth?: string;
    knockPre?: string;
    knockSeq?: string;
    spaKey?: string;
    depth?: number;
    clipOn?: boolean;
    postCmd?: string;
    resW?: string;
    resH?: string;
    secBasic?: boolean;
    secGw?: boolean;
    secKnock?: boolean;
    secAdv?: boolean;
    errHost?: string;
    errPort?: string;
}
import promptAction from "@ohos:promptAction";
import picker from "@ohos:file.picker";
import fs from "@ohos:file.fs";
import util from "@ohos:util";
import socket from "@ohos:net.socket";
import { Store } from "@bundle:cn.easyrdp.client/entry/ets/common/profile-store";
import type { ConnEntry, GroupEntry } from "@bundle:cn.easyrdp.client/entry/ets/common/profile-store";
import { Rt } from "@bundle:cn.easyrdp.client/entry/ets/common/session-runtime";
import { t } from "@bundle:cn.easyrdp.client/entry/ets/common/i18n";
import { tp } from "@bundle:cn.easyrdp.client/entry/ets/common/pending";
import { randomToken } from "@bundle:cn.easyrdp.client/entry/ets/common/feedbackclient";
import { curTokens, SZ_INPUT_H, SZ_PAGE_PAD } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
import type { ThemeTokens } from "@bundle:cn.easyrdp.client/entry/ets/common/design-tokens";
export class ConnectForm extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__navStack = this.initializeConsume('nav', "navStack");
        this.__storeRev = this.createStorageProp('store.rev', 0, "storeRev");
        this.__editingId = new ObservedPropertySimplePU('', this, "editingId");
        this.__host = new ObservedPropertySimplePU('', this, "host");
        this.__port = new ObservedPropertySimplePU('3389', this, "port");
        this.__user = new ObservedPropertySimplePU('', this, "user");
        this.__pass = new ObservedPropertySimplePU('', this, "pass");
        this.__name = new ObservedPropertySimplePU('', this, "name");
        this.__showPass = new ObservedPropertySimplePU(false, this, "showPass");
        this.__resMode = new ObservedPropertySimplePU('720p', this, "resMode");
        this.__groupId = new ObservedPropertySimplePU('', this, "groupId");
        this.__colorIdx = new ObservedPropertySimplePU(0, this, "colorIdx");
        this.__gwOn = new ObservedPropertySimplePU(false, this, "gwOn");
        this.__gwAddr = new ObservedPropertySimplePU('', this, "gwAddr");
        this.__gwMode = new ObservedPropertySimplePU('token', this, "gwMode");
        this.__gwToken = new ObservedPropertySimplePU('', this, "gwToken");
        this.__gwOtp = new ObservedPropertySimplePU('', this, "gwOtp");
        this.__gwBackups = new ObservedPropertyObjectPU([], this, "gwBackups");
        this.__gwFp = new ObservedPropertySimplePU('', this, "gwFp");
        this.__gwHealth = new ObservedPropertySimplePU('', this, "gwHealth");
        this.__knockPre = new ObservedPropertySimplePU('', this, "knockPre");
        this.__knockSeq = new ObservedPropertySimplePU('', this, "knockSeq");
        this.__spaKey = new ObservedPropertySimplePU('', this, "spaKey");
        this.__depth = new ObservedPropertySimplePU(32, this, "depth");
        this.__clipOn = new ObservedPropertySimplePU(true, this, "clipOn");
        this.__postCmd = new ObservedPropertySimplePU('', this, "postCmd");
        this.__resW = new ObservedPropertySimplePU('1920', this, "resW");
        this.__resH = new ObservedPropertySimplePU('1080', this, "resH");
        this.__secBasic = new ObservedPropertySimplePU(true, this, "secBasic");
        this.__secGw = new ObservedPropertySimplePU(false, this, "secGw");
        this.__secKnock = new ObservedPropertySimplePU(false, this, "secKnock");
        this.__secAdv = new ObservedPropertySimplePU(false, this, "secAdv");
        this.__errHost = new ObservedPropertySimplePU('', this, "errHost");
        this.__errPort = new ObservedPropertySimplePU('', this, "errPort");
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: ConnectForm_Params) {
        if (params.editingId !== undefined) {
            this.editingId = params.editingId;
        }
        if (params.host !== undefined) {
            this.host = params.host;
        }
        if (params.port !== undefined) {
            this.port = params.port;
        }
        if (params.user !== undefined) {
            this.user = params.user;
        }
        if (params.pass !== undefined) {
            this.pass = params.pass;
        }
        if (params.name !== undefined) {
            this.name = params.name;
        }
        if (params.showPass !== undefined) {
            this.showPass = params.showPass;
        }
        if (params.resMode !== undefined) {
            this.resMode = params.resMode;
        }
        if (params.groupId !== undefined) {
            this.groupId = params.groupId;
        }
        if (params.colorIdx !== undefined) {
            this.colorIdx = params.colorIdx;
        }
        if (params.gwOn !== undefined) {
            this.gwOn = params.gwOn;
        }
        if (params.gwAddr !== undefined) {
            this.gwAddr = params.gwAddr;
        }
        if (params.gwMode !== undefined) {
            this.gwMode = params.gwMode;
        }
        if (params.gwToken !== undefined) {
            this.gwToken = params.gwToken;
        }
        if (params.gwOtp !== undefined) {
            this.gwOtp = params.gwOtp;
        }
        if (params.gwBackups !== undefined) {
            this.gwBackups = params.gwBackups;
        }
        if (params.gwFp !== undefined) {
            this.gwFp = params.gwFp;
        }
        if (params.gwHealth !== undefined) {
            this.gwHealth = params.gwHealth;
        }
        if (params.knockPre !== undefined) {
            this.knockPre = params.knockPre;
        }
        if (params.knockSeq !== undefined) {
            this.knockSeq = params.knockSeq;
        }
        if (params.spaKey !== undefined) {
            this.spaKey = params.spaKey;
        }
        if (params.depth !== undefined) {
            this.depth = params.depth;
        }
        if (params.clipOn !== undefined) {
            this.clipOn = params.clipOn;
        }
        if (params.postCmd !== undefined) {
            this.postCmd = params.postCmd;
        }
        if (params.resW !== undefined) {
            this.resW = params.resW;
        }
        if (params.resH !== undefined) {
            this.resH = params.resH;
        }
        if (params.secBasic !== undefined) {
            this.secBasic = params.secBasic;
        }
        if (params.secGw !== undefined) {
            this.secGw = params.secGw;
        }
        if (params.secKnock !== undefined) {
            this.secKnock = params.secKnock;
        }
        if (params.secAdv !== undefined) {
            this.secAdv = params.secAdv;
        }
        if (params.errHost !== undefined) {
            this.errHost = params.errHost;
        }
        if (params.errPort !== undefined) {
            this.errPort = params.errPort;
        }
    }
    updateStateVars(params: ConnectForm_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__navStack.purgeDependencyOnElmtId(rmElmtId);
        this.__storeRev.purgeDependencyOnElmtId(rmElmtId);
        this.__editingId.purgeDependencyOnElmtId(rmElmtId);
        this.__host.purgeDependencyOnElmtId(rmElmtId);
        this.__port.purgeDependencyOnElmtId(rmElmtId);
        this.__user.purgeDependencyOnElmtId(rmElmtId);
        this.__pass.purgeDependencyOnElmtId(rmElmtId);
        this.__name.purgeDependencyOnElmtId(rmElmtId);
        this.__showPass.purgeDependencyOnElmtId(rmElmtId);
        this.__resMode.purgeDependencyOnElmtId(rmElmtId);
        this.__groupId.purgeDependencyOnElmtId(rmElmtId);
        this.__colorIdx.purgeDependencyOnElmtId(rmElmtId);
        this.__gwOn.purgeDependencyOnElmtId(rmElmtId);
        this.__gwAddr.purgeDependencyOnElmtId(rmElmtId);
        this.__gwMode.purgeDependencyOnElmtId(rmElmtId);
        this.__gwToken.purgeDependencyOnElmtId(rmElmtId);
        this.__gwOtp.purgeDependencyOnElmtId(rmElmtId);
        this.__gwBackups.purgeDependencyOnElmtId(rmElmtId);
        this.__gwFp.purgeDependencyOnElmtId(rmElmtId);
        this.__gwHealth.purgeDependencyOnElmtId(rmElmtId);
        this.__knockPre.purgeDependencyOnElmtId(rmElmtId);
        this.__knockSeq.purgeDependencyOnElmtId(rmElmtId);
        this.__spaKey.purgeDependencyOnElmtId(rmElmtId);
        this.__depth.purgeDependencyOnElmtId(rmElmtId);
        this.__clipOn.purgeDependencyOnElmtId(rmElmtId);
        this.__postCmd.purgeDependencyOnElmtId(rmElmtId);
        this.__resW.purgeDependencyOnElmtId(rmElmtId);
        this.__resH.purgeDependencyOnElmtId(rmElmtId);
        this.__secBasic.purgeDependencyOnElmtId(rmElmtId);
        this.__secGw.purgeDependencyOnElmtId(rmElmtId);
        this.__secKnock.purgeDependencyOnElmtId(rmElmtId);
        this.__secAdv.purgeDependencyOnElmtId(rmElmtId);
        this.__errHost.purgeDependencyOnElmtId(rmElmtId);
        this.__errPort.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__navStack.aboutToBeDeleted();
        this.__storeRev.aboutToBeDeleted();
        this.__editingId.aboutToBeDeleted();
        this.__host.aboutToBeDeleted();
        this.__port.aboutToBeDeleted();
        this.__user.aboutToBeDeleted();
        this.__pass.aboutToBeDeleted();
        this.__name.aboutToBeDeleted();
        this.__showPass.aboutToBeDeleted();
        this.__resMode.aboutToBeDeleted();
        this.__groupId.aboutToBeDeleted();
        this.__colorIdx.aboutToBeDeleted();
        this.__gwOn.aboutToBeDeleted();
        this.__gwAddr.aboutToBeDeleted();
        this.__gwMode.aboutToBeDeleted();
        this.__gwToken.aboutToBeDeleted();
        this.__gwOtp.aboutToBeDeleted();
        this.__gwBackups.aboutToBeDeleted();
        this.__gwFp.aboutToBeDeleted();
        this.__gwHealth.aboutToBeDeleted();
        this.__knockPre.aboutToBeDeleted();
        this.__knockSeq.aboutToBeDeleted();
        this.__spaKey.aboutToBeDeleted();
        this.__depth.aboutToBeDeleted();
        this.__clipOn.aboutToBeDeleted();
        this.__postCmd.aboutToBeDeleted();
        this.__resW.aboutToBeDeleted();
        this.__resH.aboutToBeDeleted();
        this.__secBasic.aboutToBeDeleted();
        this.__secGw.aboutToBeDeleted();
        this.__secKnock.aboutToBeDeleted();
        this.__secAdv.aboutToBeDeleted();
        this.__errHost.aboutToBeDeleted();
        this.__errPort.aboutToBeDeleted();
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
    private __editingId: ObservedPropertySimplePU<string>;
    get editingId() {
        return this.__editingId.get();
    }
    set editingId(newValue: string) {
        this.__editingId.set(newValue);
    }
    // 基本区
    private __host: ObservedPropertySimplePU<string>;
    get host() {
        return this.__host.get();
    }
    set host(newValue: string) {
        this.__host.set(newValue);
    }
    private __port: ObservedPropertySimplePU<string>;
    get port() {
        return this.__port.get();
    }
    set port(newValue: string) {
        this.__port.set(newValue);
    }
    private __user: ObservedPropertySimplePU<string>;
    get user() {
        return this.__user.get();
    }
    set user(newValue: string) {
        this.__user.set(newValue);
    }
    private __pass: ObservedPropertySimplePU<string>;
    get pass() {
        return this.__pass.get();
    }
    set pass(newValue: string) {
        this.__pass.set(newValue);
    }
    private __name: ObservedPropertySimplePU<string>;
    get name() {
        return this.__name.get();
    }
    set name(newValue: string) {
        this.__name.set(newValue);
    }
    private __showPass: ObservedPropertySimplePU<boolean>;
    get showPass() {
        return this.__showPass.get();
    }
    set showPass(newValue: boolean) {
        this.__showPass.set(newValue);
    }
    private __resMode: ObservedPropertySimplePU<string>;
    get resMode() {
        return this.__resMode.get();
    }
    set resMode(newValue: string) {
        this.__resMode.set(newValue);
    }
    private __groupId: ObservedPropertySimplePU<string>;
    get groupId() {
        return this.__groupId.get();
    }
    set groupId(newValue: string) {
        this.__groupId.set(newValue);
    }
    private __colorIdx: ObservedPropertySimplePU<number>;
    get colorIdx() {
        return this.__colorIdx.get();
    }
    set colorIdx(newValue: number) {
        this.__colorIdx.set(newValue);
    }
    // 网关区
    private __gwOn: ObservedPropertySimplePU<boolean>;
    get gwOn() {
        return this.__gwOn.get();
    }
    set gwOn(newValue: boolean) {
        this.__gwOn.set(newValue);
    }
    private __gwAddr: ObservedPropertySimplePU<string>;
    get gwAddr() {
        return this.__gwAddr.get();
    }
    set gwAddr(newValue: string) {
        this.__gwAddr.set(newValue);
    }
    private __gwMode: ObservedPropertySimplePU<string>;
    get gwMode() {
        return this.__gwMode.get();
    }
    set gwMode(newValue: string) {
        this.__gwMode.set(newValue);
    }
    private __gwToken: ObservedPropertySimplePU<string>;
    get gwToken() {
        return this.__gwToken.get();
    }
    set gwToken(newValue: string) {
        this.__gwToken.set(newValue);
    }
    private __gwOtp: ObservedPropertySimplePU<string>;
    get gwOtp() {
        return this.__gwOtp.get();
    }
    set gwOtp(newValue: string) {
        this.__gwOtp.set(newValue);
    }
    private __gwBackups: ObservedPropertyObjectPU<string[]>; // 备用网关列表（§5 M2 增删）
    get gwBackups() {
        return this.__gwBackups.get();
    }
    set gwBackups(newValue: string[]) {
        this.__gwBackups.set(newValue);
    }
    private __gwFp: ObservedPropertySimplePU<string>; // TOFU 已固定指纹（手动输入/固定）
    get gwFp() {
        return this.__gwFp.get();
    }
    set gwFp(newValue: string) {
        this.__gwFp.set(newValue);
    }
    private __gwHealth: ObservedPropertySimplePU<string>; // '' | running | ok | fail
    get gwHealth() {
        return this.__gwHealth.get();
    }
    set gwHealth(newValue: string) {
        this.__gwHealth.set(newValue);
    }
    // 敲门区
    private __knockPre: ObservedPropertySimplePU<string>;
    get knockPre() {
        return this.__knockPre.get();
    }
    set knockPre(newValue: string) {
        this.__knockPre.set(newValue);
    }
    private __knockSeq: ObservedPropertySimplePU<string>;
    get knockSeq() {
        return this.__knockSeq.get();
    }
    set knockSeq(newValue: string) {
        this.__knockSeq.set(newValue);
    }
    private __spaKey: ObservedPropertySimplePU<string>;
    get spaKey() {
        return this.__spaKey.get();
    }
    set spaKey(newValue: string) {
        this.__spaKey.set(newValue);
    }
    // 高级区
    private __depth: ObservedPropertySimplePU<number>;
    get depth() {
        return this.__depth.get();
    }
    set depth(newValue: number) {
        this.__depth.set(newValue);
    }
    private __clipOn: ObservedPropertySimplePU<boolean>;
    get clipOn() {
        return this.__clipOn.get();
    }
    set clipOn(newValue: boolean) {
        this.__clipOn.set(newValue);
    }
    private __postCmd: ObservedPropertySimplePU<string>;
    get postCmd() {
        return this.__postCmd.get();
    }
    set postCmd(newValue: string) {
        this.__postCmd.set(newValue);
    }
    // 自定义分辨率（§5 M2 分辨率「自定义」档）
    private __resW: ObservedPropertySimplePU<string>;
    get resW() {
        return this.__resW.get();
    }
    set resW(newValue: string) {
        this.__resW.set(newValue);
    }
    private __resH: ObservedPropertySimplePU<string>;
    get resH() {
        return this.__resH.get();
    }
    set resH(newValue: string) {
        this.__resH.set(newValue);
    }
    // 折叠
    private __secBasic: ObservedPropertySimplePU<boolean>;
    get secBasic() {
        return this.__secBasic.get();
    }
    set secBasic(newValue: boolean) {
        this.__secBasic.set(newValue);
    }
    private __secGw: ObservedPropertySimplePU<boolean>;
    get secGw() {
        return this.__secGw.get();
    }
    set secGw(newValue: boolean) {
        this.__secGw.set(newValue);
    }
    private __secKnock: ObservedPropertySimplePU<boolean>;
    get secKnock() {
        return this.__secKnock.get();
    }
    set secKnock(newValue: boolean) {
        this.__secKnock.set(newValue);
    }
    private __secAdv: ObservedPropertySimplePU<boolean>;
    get secAdv() {
        return this.__secAdv.get();
    }
    set secAdv(newValue: boolean) {
        this.__secAdv.set(newValue);
    }
    private __errHost: ObservedPropertySimplePU<string>;
    get errHost() {
        return this.__errHost.get();
    }
    set errHost(newValue: string) {
        this.__errHost.set(newValue);
    }
    private __errPort: ObservedPropertySimplePU<string>;
    get errPort() {
        return this.__errPort.get();
    }
    set errPort(newValue: string) {
        this.__errPort.set(newValue);
    }
    private tk(): ThemeTokens {
        return curTokens();
    }
    aboutToAppear(): void {
        // R-真机修复 P1(f1)：NavDestination 实例复用可能残留上一次的折叠态与焦点——
        // 进入表单强制复位为「基本区展开、其余折叠」，并清除全局残留焦点防 IME 自动弹出
        //（现象：连接 Tab + FAB 进入表单后短暂出现网关区 + IME，而非预期的顶部基本区）。
        this.secBasic = true;
        this.secGw = false;
        this.secKnock = false;
        this.secAdv = false;
        this.showPass = false;
        try {
            this.getUIContext().getFocusController().clearFocus();
        }
        catch (e) {
        }
        setTimeout(() => {
            // 转场动画结束后系统可能恢复残留焦点，二次兜底清除（350ms 内用户无法聚焦输入框）
            try {
                this.getUIContext().getFocusController().clearFocus();
            }
            catch (e) {
            }
        }, 350);
        const id = this.navStack.getParamByName('ConnectForm') as string | string[] | undefined;
        const connId = Array.isArray(id) ? `${id[0] ?? ''}` : `${id ?? ''}`;
        if (connId.length === 0) {
            // R-评审 P1-13：新建连接预填默认网关地址（设置页持久化值；gwOn 保持关，仅预填）
            this.gwAddr = Store.settings.gwDefault;
            return;
        }
        const c = Store.connById(connId);
        if (c === null) {
            return;
        }
        this.editingId = c.id;
        this.host = c.host;
        this.port = String(c.port);
        this.user = c.user;
        this.pass = Store.connPass(getContext(this), c.id);
        this.name = c.name;
        this.resMode = c.resMode;
        this.groupId = c.groupId;
        this.colorIdx = c.color;
        this.gwOn = c.gw.enabled;
        // R-评审 P1-13：连接自身未配置网关地址时，预填默认网关（gwOn 保持原状）
        this.gwAddr = c.gw.addr.length > 0 ? c.gw.addr : Store.settings.gwDefault;
        this.gwMode = c.gw.mode;
        this.gwToken = c.gw.token;
        this.gwOtp = c.gw.otp;
        this.gwBackups = c.gw.backupAddrs.slice();
        this.gwFp = c.gw.fp;
        this.knockPre = c.knock.preCmd;
        this.knockSeq = c.knock.knockd;
        this.spaKey = c.knock.spaKey;
        this.depth = c.adv.colorDepth;
        this.clipOn = c.adv.clipboard;
        this.postCmd = c.adv.postCmd;
        // 自定义分辨率回填（resMode = 'custom:WxH'）
        if (c.resMode.startsWith('custom:')) {
            const wh = c.resMode.substring(7).split('x');
            if (wh.length === 2) {
                this.resW = wh[0];
                this.resH = wh[1];
            }
        }
    }
    /* ── 网关地址解析（对齐桌面「完整地址粘贴解析」）──
     * 接受 https://host:port / http://host / wss://host:port / host:port，
     * 归一为 host:port（TLS 由协议头隐含：https/wss 默认 443、http/ws 默认 80，均在提示文案中说明）。 */
    private parseGwAddr(raw: string): string {
        let v = raw.trim();
        if (v.length === 0) {
            return '';
        }
        const lower = v.toLowerCase();
        let port = '443';
        if (lower.startsWith('https://')) {
            v = v.substring(8);
        }
        else if (lower.startsWith('http://')) {
            v = v.substring(7);
            port = '80';
        }
        else if (lower.startsWith('wss://')) {
            v = v.substring(6);
        }
        else if (lower.startsWith('ws://')) {
            v = v.substring(5);
            port = '80';
        }
        else {
            port = '';
        }
        // 去掉路径/查询
        const slash = v.indexOf('/');
        if (slash >= 0) {
            v = v.substring(0, slash);
        }
        const ci = v.lastIndexOf(':');
        if (ci > 0 && /^[0-9]+$/.test(v.substring(ci + 1))) {
            return v;
        }
        if (v.length === 0) {
            return '';
        }
        return port.length > 0 ? `${v}:${port}` : v;
    }
    /** 检测网关连通性（TCP 探测：主网关优先，失败按序试备用网关） */
    private async probeTcp(host: string, port: number): Promise<boolean> {
        try {
            const tcp: socket.TCPSocket = socket.constructTCPSocketInstance();
            const addr: socket.NetAddress = { address: host, port: port, family: 1 };
            const opts: socket.TCPConnectOptions = {
                address: addr,
                timeout: 4000
            };
            await tcp.connect(opts);
            tcp.close();
            return true;
        }
        catch (e) {
            return false;
        }
    }
    private async checkGw(): Promise<void> {
        this.gwHealth = 'running';
        const all: string[] = [];
        if (this.gwAddr.trim().length > 0) {
            all.push(this.parseGwAddr(this.gwAddr));
        }
        for (const b of this.gwBackups) {
            const nb = this.parseGwAddr(b);
            if (nb.length > 0) {
                all.push(nb);
            }
        }
        if (all.length === 0) {
            this.gwHealth = 'fail';
            promptAction.showToast({ message: t('form.gw.healthEmpty'), duration: 2000 });
            return;
        }
        for (const a of all) {
            const ci = a.lastIndexOf(':');
            const host = ci > 0 ? a.substring(0, ci) : a;
            const port = ci > 0 ? parseInt(a.substring(ci + 1)) : 443;
            const ok = await this.probeTcp(host, Number.isFinite(port) ? port : 443);
            if (ok) {
                this.gwHealth = 'ok';
                promptAction.showToast({ message: tp('mob.gw.healthOk', [a]), duration: 2000 });
                return;
            }
        }
        this.gwHealth = 'fail';
        promptAction.showToast({ message: t('form.gw.healthFail'), duration: 2000 });
    }
    /** knockd.conf 导入：解析 sequence 行 → 逗号序列 */
    private importKnockd(): void {
        try {
            const doc = new picker.DocumentSelectOptions();
            doc.maxSelectNumber = 1;
            const dp = new picker.DocumentViewPicker();
            dp.select(doc).then((uris: Array<string>) => {
                if (uris.length === 0) {
                    return;
                }
                try {
                    const f = fs.openSync(uris[0], fs.OpenMode.READ_ONLY);
                    const stat = fs.statSync(f.fd);
                    const buf = new ArrayBuffer(stat.size);
                    fs.readSync(f.fd, buf);
                    fs.closeSync(f);
                    const text = new util.TextDecoder('utf-8').decodeToString(new Uint8Array(buf));
                    // match 行取 sequence = 7000,8000,9000（knockd.conf 语法）
                    const m = text.match(/sequence\s*=\s*([0-9，,\s]+)/i);
                    if (m === null) {
                        promptAction.showToast({ message: t('mob.transfer.badjson'), duration: 2000 });
                        return;
                    }
                    const ports = m[1].split(/[,，\s]+/).filter((s: string) => s.length > 0);
                    this.knockSeq = ports.join(',');
                    promptAction.showToast({ message: tp('mob.knock.imported', [this.knockSeq]), duration: 2200 });
                }
                catch (e) {
                    promptAction.showToast({ message: t('mob.transfer.badjson'), duration: 2000 });
                }
            }).catch(() => {
            });
        }
        catch (e) {
        }
    }
    /** 一组常用组合键预置（scheme §6.5 桌面 SAS 菜单同源；点击即加入「我的组合键」） */
    private comboPresets(): string[] {
        return ['Win+D', 'Win+E', 'Win+R', 'Win+L', 'Alt+Tab', 'Ctrl+Shift+Esc'];
    }
    /** 预置 → VK 序列（0x5B Win / 0x11 Ctrl / 0x12 Alt / 0x10 Shift） */
    private addPreset(name: string): void {
        let mods: number[] = [];
        let key: number = 0;
        if (name === 'Win+D') {
            mods = [0x5B];
            key = 0x44;
        }
        else if (name === 'Win+E') {
            mods = [0x5B];
            key = 0x45;
        }
        else if (name === 'Win+R') {
            mods = [0x5B];
            key = 0x52;
        }
        else if (name === 'Win+L') {
            mods = [0x5B];
            key = 0x4C;
        }
        else if (name === 'Alt+Tab') {
            mods = [0x12];
            key = 0x09;
        }
        else if (name === 'Ctrl+Shift+Esc') {
            mods = [0x11, 0x10];
            key = 0x1B;
        }
        else {
            return;
        }
        const exists = Store.combos.find((c) => c.name === name);
        if (exists !== undefined) {
            promptAction.showToast({ message: t('mob.toast.saved'), duration: 1200 });
            return;
        }
        Store.upsertCombo(Store.newCombo(name, mods, key));
        promptAction.showToast({ message: t('mob.toast.saved'), duration: 1200 });
    }
    private validate(): boolean {
        this.errHost = this.host.trim().length === 0 ? t('err.hostEmpty') : '';
        const p = parseInt(this.port);
        this.errPort = !Number.isFinite(p) || p < 1 || p > 65535 ? t('err.badPort', [this.port]) : '';
        return this.errHost.length === 0 && this.errPort.length === 0;
    }
    /** 分辨率提交值：自定义档折叠为 'custom:WxH'（Rt.resolveResolution 解析；非法回 auto） */
    private resModeValue(): string {
        if (this.resMode === 'custom') {
            const w = parseInt(this.resW);
            const h = parseInt(this.resH);
            if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
                return `custom:${w}x${h}`;
            }
            return 'auto';
        }
        return this.resMode;
    }
    private buildConn(): ConnEntry {
        const p = parseInt(this.port);
        const c: ConnEntry = Store.newConn(this.name.trim(), this.host.trim(), Number.isFinite(p) ? p : 3389, this.user.trim(), this.resModeValue());
        if (this.editingId.length > 0) {
            const old = Store.connById(this.editingId);
            if (old !== null) {
                c.id = old.id;
                c.fav = old.fav;
                c.lastTs = old.lastTs;
            }
        }
        c.groupId = this.groupId;
        c.color = this.colorIdx;
        c.gw.enabled = this.gwOn;
        c.gw.addr = this.gwAddr;
        c.gw.mode = this.gwMode;
        c.gw.token = this.gwToken;
        c.gw.otp = this.gwOtp;
        c.gw.backupAddrs = this.gwBackups.slice();
        c.gw.fp = this.gwFp;
        c.knock.preCmd = this.knockPre;
        c.knock.knockd = this.knockSeq;
        c.knock.spaKey = this.spaKey;
        c.adv.colorDepth = this.depth;
        c.adv.clipboard = this.clipOn;
        c.adv.postCmd = this.postCmd;
        return c;
    }
    private saveOnly(): void {
        if (!this.validate()) {
            return;
        }
        const c = this.buildConn();
        Store.upsertConn(c);
        Store.saveConnPass(getContext(this), c.id, this.pass);
        promptAction.showToast({ message: t('mob.toast.saved'), duration: 1500 });
        this.navStack.pop();
    }
    private saveAndConnect(): void {
        if (!this.validate()) {
            return;
        }
        const c = this.buildConn();
        Store.upsertConn(c);
        Store.saveConnPass(getContext(this), c.id, this.pass);
        // 方案 §7-4 第二档：连接前身份校验（bioCreds 开启时；密码已在本页输入，
        // 故用 App 层 bioGate 单一校验，不重复触发 Asset challenge 读）
        Store.bioGate(t('mob.bio.hint')).then((ok: boolean) => {
            if (!ok) {
                promptAction.showToast({ message: tp('mob.bio.denied'), duration: 2000 });
                return;
            }
            const key = Rt.startFromConn(c.id, c.name, c.host, c.port, c.user, this.pass, c.resMode);
            this.navStack.pop();
            if (key > 0) {
                this.navStack.pushPathByName('ConnectProgress', key);
            }
            else {
                promptAction.showToast({ message: t('mob.session.cap'), duration: 2000 });
            }
        }).catch(() => {
        });
    }
    private sectionHead(title: string, summary: string, open: boolean, toggle: () => void, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 8 });
            Row.width('100%');
            Row.height(44);
            Row.onClick(toggle);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(open ? '▾' : '▸');
            Text.fontSize(13);
            Text.fontColor(this.tk().sub);
            Text.width(16);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(title);
            Text.fontSize(15);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor(this.tk().txt);
            Text.layoutWeight(1);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (summary.length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(summary);
                        Text.fontSize(12);
                        Text.fontColor(this.tk().sub);
                        Text.maxLines(1);
                        Text.textOverflow({ overflow: TextOverflow.Ellipsis });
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
    }
    private field(label: string, value: string, ph: string, onChange: (v: string) => void, isPass: boolean, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 4 });
            Column.alignItems(HorizontalAlign.Start);
            Column.width('100%');
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(label);
            Text.fontSize(13);
            Text.fontColor(this.tk().sub);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            TextInput.create({ text: value, placeholder: ph });
            TextInput.height(SZ_INPUT_H);
            TextInput.fontSize(14);
            TextInput.layoutWeight(1);
            TextInput.type(isPass && !this.showPass ? InputType.Password : InputType.Normal);
            TextInput.backgroundColor(this.tk().panel2);
            TextInput.fontColor(this.tk().txt);
            TextInput.placeholderColor(this.tk().sub);
            TextInput.onChange(onChange);
        }, TextInput);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (isPass) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(this.showPass ? '🙈' : '👁');
                        Text.fontSize(16);
                        Text.width(40);
                        Text.height(SZ_INPUT_H);
                        Text.textAlign(TextAlign.Center);
                        Text.onClick(() => {
                            this.showPass = !this.showPass;
                        });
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
        Column.pop();
    }
    private errLine(msg: string, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (msg.length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(msg);
                        Text.fontSize(12);
                        Text.fontColor(this.tk().bad);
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
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.height('100%');
            Column.backgroundColor(this.tk().bg);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 顶栏：返回 + 标题 + 保存
            Row.create({ space: 8 });
            // 顶栏：返回 + 标题 + 保存
            Row.width('100%');
            // 顶栏：返回 + 标题 + 保存
            Row.padding({ left: 8, right: 8, top: 8 });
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
            Text.create(this.editingId.length > 0 ? t('mob.form.title.edit') : t('mob.form.title.new'));
            Text.fontSize(17);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(this.tk().txt);
            Text.layoutWeight(1);
            Text.maxLines(1);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.action.save'));
            Text.fontSize(14);
            Text.fontColor(this.tk().acc);
            Text.padding({ left: 12, right: 12, top: 8, bottom: 8 });
            Text.onClick(() => this.saveOnly());
        }, Text);
        Text.pop();
        // 顶栏：返回 + 标题 + 保存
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
            // ── 基本 ──
            Column.create({ space: 8 });
            // ── 基本 ──
            Column.width('100%');
            // ── 基本 ──
            Column.padding(SZ_PAGE_PAD);
            // ── 基本 ──
            Column.borderRadius(14);
            // ── 基本 ──
            Column.backgroundColor(this.tk().panel);
        }, Column);
        this.sectionHead.bind(this)(t('mob.form.section.basic'), '', this.secBasic, () => {
            this.secBasic = !this.secBasic;
        });
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.secBasic) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.field.bind(this)(t('form.label.host'), this.host, '10.0.0.11', (v: string) => {
                        this.host = v;
                    }, false);
                    this.errLine.bind(this)(this.errHost);
                    this.field.bind(this)(t('form.label.port'), this.port, '3389', (v: string) => {
                        this.port = v;
                    }, false);
                    this.errLine.bind(this)(this.errPort);
                    this.field.bind(this)(t('form.label.username'), this.user, 'Administrator', (v: string) => {
                        this.user = v;
                    }, false);
                    this.field.bind(this)(t('form.label.password'), this.pass, '', (v: string) => {
                        this.pass = v;
                    }, true);
                    this.field.bind(this)(t('form.label.name'), this.name, t('mob.form.nameAuto'), (v: string) => {
                        this.name = v;
                    }, false);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        // 分组
                        Column.create({ space: 4 });
                        // 分组
                        Column.alignItems(HorizontalAlign.Start);
                        // 分组
                        Column.width('100%');
                    }, Column);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('form.label.group'));
                        Text.fontSize(13);
                        Text.fontColor(this.tk().sub);
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Scroll.create();
                        Scroll.scrollable(ScrollDirection.Horizontal);
                        Scroll.width('100%');
                    }, Scroll);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create({ space: 6 });
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.home.group.ungrouped'));
                        Text.fontSize(13);
                        Text.fontColor(this.groupId === '' ? '#ffffff' : this.tk().txt);
                        Text.padding({ left: 12, right: 12, top: 8, bottom: 8 });
                        Text.borderRadius(8);
                        Text.backgroundColor(this.groupId === '' ? this.tk().acc : this.tk().panel2);
                        Text.onClick(() => {
                            this.groupId = '';
                        });
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        ForEach.create();
                        const forEachItemGenFunction = _item => {
                            const g = _item;
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Text.create(g.name);
                                Text.fontSize(13);
                                Text.fontColor(this.groupId === g.id ? '#ffffff' : this.tk().txt);
                                Text.padding({ left: 12, right: 12, top: 8, bottom: 8 });
                                Text.borderRadius(8);
                                Text.backgroundColor(this.groupId === g.id ? this.tk().acc : this.tk().panel2);
                                Text.onClick(() => {
                                    this.groupId = g.id;
                                    this.colorIdx = g.color;
                                });
                            }, Text);
                            Text.pop();
                        };
                        this.forEachUpdateFunction(elmtId, Store.groups, forEachItemGenFunction, (g: GroupEntry) => `${g.id}:${this.groupId === g.id}`, false, false);
                    }, ForEach);
                    ForEach.pop();
                    Row.pop();
                    Scroll.pop();
                    // 分组
                    Column.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        // 分辨率预设（含竖屏比例 §7-8、自定义档 §5 M2）
                        Column.create({ space: 4 });
                        // 分辨率预设（含竖屏比例 §7-8、自定义档 §5 M2）
                        Column.alignItems(HorizontalAlign.Start);
                        // 分辨率预设（含竖屏比例 §7-8、自定义档 §5 M2）
                        Column.width('100%');
                    }, Column);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.form.res.label'));
                        Text.fontSize(13);
                        Text.fontColor(this.tk().sub);
                    }, Text);
                    Text.pop();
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
                            const m = _item;
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Text.create(m === '720p' ? t('mob.form.res.720p')
                                    : (m === '1080p' ? t('mob.form.res.1080p')
                                        : (m === 'auto' ? t('mob.form.res.followScreen')
                                            : (m === 'portrait' ? t('mob.form.res.portrait')
                                                : t('mob.form.res.custom')))));
                                Text.fontSize(13);
                                Text.fontColor(this.resMode === m ? '#ffffff' : this.tk().txt);
                                Text.padding({ left: 12, right: 12, top: 8, bottom: 8 });
                                Text.borderRadius(8);
                                Text.backgroundColor(this.resMode === m ? this.tk().acc : this.tk().panel2);
                                Text.onClick(() => {
                                    this.resMode = m;
                                });
                            }, Text);
                            Text.pop();
                        };
                        this.forEachUpdateFunction(elmtId, ['720p', '1080p', 'auto', 'portrait', 'custom'], forEachItemGenFunction, (m: string) => `${m}:${this.resMode === m}`, false, false);
                    }, ForEach);
                    ForEach.pop();
                    Row.pop();
                    Scroll.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        If.create();
                        // 自定义档：宽 × 高（对齐桌面 form.ph.cw / form.ph.ch）
                        if (this.resMode === 'custom') {
                            this.ifElseBranchUpdateFunction(0, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Row.create({ space: 8 });
                                    Row.width('100%');
                                }, Row);
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    TextInput.create({ text: this.resW, placeholder: t('form.ph.cw') });
                                    TextInput.height(40);
                                    TextInput.fontSize(13);
                                    TextInput.layoutWeight(1);
                                    TextInput.type(InputType.Number);
                                    TextInput.backgroundColor(this.tk().panel2);
                                    TextInput.fontColor(this.tk().txt);
                                    TextInput.onChange((v: string) => {
                                        this.resW = v;
                                    });
                                }, TextInput);
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create('×');
                                    Text.fontSize(13);
                                    Text.fontColor(this.tk().sub);
                                }, Text);
                                Text.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    TextInput.create({ text: this.resH, placeholder: t('form.ph.ch') });
                                    TextInput.height(40);
                                    TextInput.fontSize(13);
                                    TextInput.layoutWeight(1);
                                    TextInput.type(InputType.Number);
                                    TextInput.backgroundColor(this.tk().panel2);
                                    TextInput.fontColor(this.tk().txt);
                                    TextInput.onChange((v: string) => {
                                        this.resH = v;
                                    });
                                }, TextInput);
                                Row.pop();
                            });
                        }
                        else {
                            this.ifElseBranchUpdateFunction(1, () => {
                            });
                        }
                    }, If);
                    If.pop();
                    // 分辨率预设（含竖屏比例 §7-8、自定义档 §5 M2）
                    Column.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        // ── 基本 ──
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // ── 网关 ──
            Column.create({ space: 8 });
            // ── 网关 ──
            Column.width('100%');
            // ── 网关 ──
            Column.padding(SZ_PAGE_PAD);
            // ── 网关 ──
            Column.borderRadius(14);
            // ── 网关 ──
            Column.backgroundColor(this.tk().panel);
        }, Column);
        this.sectionHead.bind(this)(t('mob.form.section.gateway'), this.gwOn ? t('mob.form.summary.on') : t('mob.form.summary.off'), this.secGw, () => {
            this.secGw = !this.secGw;
        });
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.secGw) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create({ space: 8 });
                        Row.width('100%');
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.form.gw.enable'));
                        Text.fontSize(14);
                        Text.fontColor(this.tk().txt);
                        Text.layoutWeight(1);
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Toggle.create({ type: ToggleType.Switch, isOn: this.gwOn });
                        Toggle.selectedColor(this.tk().acc);
                        Toggle.onChange((on: boolean) => {
                            this.gwOn = on;
                        });
                    }, Toggle);
                    Toggle.pop();
                    Row.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        If.create();
                        if (this.gwOn) {
                            this.ifElseBranchUpdateFunction(0, () => {
                                // R-真机修复 P1：网关地址占位对齐桌面权威口径 form.ph.gwHost（官方云网关
                                // = easyrdp.cn，可粘贴完整 https:// 地址）——消除任何旧域名占位残留
                                this.field.bind(this)(t('mob.form.gw.addr'), this.gwAddr, t('form.ph.gwHost'), (v: string) => {
                                    this.gwAddr = v;
                                    // 完整地址粘贴解析（对齐桌面）：带协议头时即时归一为 host:port
                                    if (v.includes('://')) {
                                        const norm = this.parseGwAddr(v);
                                        if (norm.length > 0) {
                                            this.gwAddr = norm;
                                            promptAction.showToast({
                                                message: tp('mob.gw.pasteParsed', [norm]), duration: 1800
                                            });
                                        }
                                    }
                                }, false);
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    // 检测连通性（TCP 探测主/备网关）
                                    Row.create({ space: 10 });
                                    // 检测连通性（TCP 探测主/备网关）
                                    Row.width('100%');
                                }, Row);
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Button.createWithLabel(this.gwHealth === 'running' ? '…' : t('mob.gw.health.check'));
                                    Button.height(40);
                                    Button.fontSize(13);
                                    Button.layoutWeight(1);
                                    Button.backgroundColor(this.gwHealth === 'ok' ? this.tk().ok
                                        : (this.gwHealth === 'fail' ? this.tk().bad : this.tk().panel2));
                                    Button.fontColor(this.gwHealth === '' ? this.tk().txt : '#ffffff');
                                    Button.onClick(() => {
                                        this.checkGw();
                                    });
                                }, Button);
                                Button.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create(this.gwHealth === 'running' ? t('form.gw.healthRunning')
                                        : (this.gwHealth === 'fail' ? t('form.gw.healthFail') : ''));
                                    Text.fontSize(11);
                                    Text.fontColor(this.tk().sub);
                                    Text.layoutWeight(1);
                                }, Text);
                                Text.pop();
                                // 检测连通性（TCP 探测主/备网关）
                                Row.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    // 备用网关列表（增删；主网关失败时按序切换）
                                    Column.create({ space: 4 });
                                    // 备用网关列表（增删；主网关失败时按序切换）
                                    Column.width('100%');
                                    // 备用网关列表（增删；主网关失败时按序切换）
                                    Column.alignItems(HorizontalAlign.Start);
                                }, Column);
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create(t('form.gw.fbTitle'));
                                    Text.fontSize(11);
                                    Text.fontColor(this.tk().sub);
                                    Text.width('100%');
                                }, Text);
                                Text.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    ForEach.create();
                                    const forEachItemGenFunction = (_item, i: number) => {
                                        const b = _item;
                                        this.observeComponentCreation2((elmtId, isInitialRender) => {
                                            Row.create({ space: 8 });
                                            Row.width('100%');
                                        }, Row);
                                        this.observeComponentCreation2((elmtId, isInitialRender) => {
                                            TextInput.create({ text: b, placeholder: t('form.gw.fbHostPh') });
                                            TextInput.height(40);
                                            TextInput.fontSize(13);
                                            TextInput.layoutWeight(1);
                                            TextInput.backgroundColor(this.tk().panel2);
                                            TextInput.fontColor(this.tk().txt);
                                            TextInput.onChange((v: string) => {
                                                const next: string[] = this.gwBackups.slice();
                                                next[i] = v;
                                                this.gwBackups = next;
                                            });
                                        }, TextInput);
                                        this.observeComponentCreation2((elmtId, isInitialRender) => {
                                            Text.create('✕');
                                            Text.fontSize(14);
                                            Text.fontColor(this.tk().bad);
                                            Text.width(34);
                                            Text.height(40);
                                            Text.textAlign(TextAlign.Center);
                                            Text.onClick(() => {
                                                const next: string[] = this.gwBackups.slice();
                                                next.splice(i, 1);
                                                this.gwBackups = next;
                                            });
                                        }, Text);
                                        Text.pop();
                                        Row.pop();
                                    };
                                    this.forEachUpdateFunction(elmtId, this.gwBackups, forEachItemGenFunction, (b: string, i: number) => `${i}:${b}`, true, true);
                                }, ForEach);
                                ForEach.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create(t('form.gw.fbAdd'));
                                    Text.fontSize(12);
                                    Text.fontColor(this.tk().acc);
                                    Text.padding({ top: 4, bottom: 4 });
                                    Text.onClick(() => {
                                        this.gwBackups = this.gwBackups.concat(['']);
                                    });
                                }, Text);
                                Text.pop();
                                // 备用网关列表（增删；主网关失败时按序切换）
                                Column.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    // 认证方式（Token / 用户名密码，桌面 form.gw.authToken/authUserPass）
                                    Row.create({ space: 6 });
                                    // 认证方式（Token / 用户名密码，桌面 form.gw.authToken/authUserPass）
                                    Row.width('100%');
                                }, Row);
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create(t('form.gw.authToken'));
                                    Text.fontSize(13);
                                    Text.fontColor(this.gwMode === 'token' ? '#ffffff' : this.tk().txt);
                                    Text.padding({ left: 12, right: 12, top: 8, bottom: 8 });
                                    Text.borderRadius(8);
                                    Text.backgroundColor(this.gwMode === 'token' ? this.tk().acc : this.tk().panel2);
                                    Text.onClick(() => {
                                        this.gwMode = 'token';
                                    });
                                }, Text);
                                Text.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create(t('form.gw.authUserPass'));
                                    Text.fontSize(13);
                                    Text.fontColor(this.gwMode === 'password' ? '#ffffff' : this.tk().txt);
                                    Text.padding({ left: 12, right: 12, top: 8, bottom: 8 });
                                    Text.borderRadius(8);
                                    Text.backgroundColor(this.gwMode === 'password' ? this.tk().acc : this.tk().panel2);
                                    Text.onClick(() => {
                                        this.gwMode = 'password';
                                    });
                                }, Text);
                                Text.pop();
                                // 认证方式（Token / 用户名密码，桌面 form.gw.authToken/authUserPass）
                                Row.pop();
                                this.field.bind(this)(t('mob.form.gw.token'), this.gwToken, '', (v: string) => {
                                    this.gwToken = v;
                                }, false);
                                this.field.bind(this)(t('mob.form.gw.otp'), this.gwOtp, '123456', (v: string) => {
                                    this.gwOtp = v;
                                }, false);
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    // TOFU：已存指纹提示 + 手动固定输入（导出剥离指纹，见 profile-store.stripSecret）
                                    Column.create({ space: 4 });
                                    // TOFU：已存指纹提示 + 手动固定输入（导出剥离指纹，见 profile-store.stripSecret）
                                    Column.width('100%');
                                    // TOFU：已存指纹提示 + 手动固定输入（导出剥离指纹，见 profile-store.stripSecret）
                                    Column.alignItems(HorizontalAlign.Start);
                                }, Column);
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Row.create({ space: 8 });
                                    Row.width('100%');
                                }, Row);
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create(this.gwFp.length > 0 ? tp('mob.gw.fpPinned') : t('mob.form.gw.fpHint'));
                                    Text.fontSize(11);
                                    Text.fontColor(this.gwFp.length > 0 ? this.tk().ok : this.tk().sub);
                                    Text.layoutWeight(1);
                                    Text.maxLines(2);
                                }, Text);
                                Text.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    If.create();
                                    if (this.gwFp.length > 0) {
                                        this.ifElseBranchUpdateFunction(0, () => {
                                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                                Text.create(t('mob.fp.clear'));
                                                Text.fontSize(11);
                                                Text.fontColor(this.tk().bad);
                                                Text.onClick(() => {
                                                    this.gwFp = '';
                                                });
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
                                    TextInput.create({ text: this.gwFp, placeholder: tp('mob.gw.fpPh') });
                                    TextInput.height(40);
                                    TextInput.fontSize(12);
                                    TextInput.backgroundColor(this.tk().panel2);
                                    TextInput.fontColor(this.tk().txt);
                                    TextInput.onChange((v: string) => {
                                        this.gwFp = v.trim();
                                    });
                                }, TextInput);
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    If.create();
                                    if (this.gwFp.length > 0) {
                                        this.ifElseBranchUpdateFunction(0, () => {
                                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                                Text.create(tp('mob.gw.fpPin'));
                                                Text.fontSize(12);
                                                Text.fontColor(this.tk().acc);
                                                Text.onClick(() => {
                                                    Store.addFingerprint(this.gwFp);
                                                    promptAction.showToast({ message: tp('mob.gw.fpPinned'), duration: 1500 });
                                                });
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
                                // TOFU：已存指纹提示 + 手动固定输入（导出剥离指纹，见 profile-store.stripSecret）
                                Column.pop();
                            });
                        }
                        else {
                            this.ifElseBranchUpdateFunction(1, () => {
                            });
                        }
                    }, If);
                    If.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        // ── 网关 ──
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // ── 端口敲门 ──
            Column.create({ space: 8 });
            // ── 端口敲门 ──
            Column.width('100%');
            // ── 端口敲门 ──
            Column.padding(SZ_PAGE_PAD);
            // ── 端口敲门 ──
            Column.borderRadius(14);
            // ── 端口敲门 ──
            Column.backgroundColor(this.tk().panel);
        }, Column);
        this.sectionHead.bind(this)(t('mob.form.section.knock'), (this.knockPre.length > 0 || this.knockSeq.length > 0 || this.spaKey.length > 0)
            ? t('mob.form.summary.on') : t('mob.form.summary.off'), this.secKnock, () => {
            this.secKnock = !this.secKnock;
        });
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.secKnock) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.field.bind(this)(t('mob.form.knock.pre'), this.knockPre, '', (v: string) => {
                        this.knockPre = v;
                    }, false);
                    this.field.bind(this)(t('mob.form.knock.seq'), this.knockSeq, '6000,7000,8000', (v: string) => {
                        this.knockSeq = v;
                    }, false);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        // knockd.conf 文本导入（解析 sequence 行）
                        Text.create(tp('mob.knock.importKnockd'));
                        // knockd.conf 文本导入（解析 sequence 行）
                        Text.fontSize(12);
                        // knockd.conf 文本导入（解析 sequence 行）
                        Text.fontColor(this.tk().acc);
                        // knockd.conf 文本导入（解析 sequence 行）
                        Text.padding({ top: 2, bottom: 6 });
                        // knockd.conf 文本导入（解析 sequence 行）
                        Text.onClick(() => this.importKnockd());
                    }, Text);
                    // knockd.conf 文本导入（解析 sequence 行）
                    Text.pop();
                    this.field.bind(this)(t('mob.form.knock.spa'), this.spaKey, '', (v: string) => {
                        this.spaKey = v;
                    }, true);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        // fwknop SPA 密钥随机生成（32 字节 CSPRNG → base64url，去掉填充）
                        Text.create(tp('mob.knock.genSpa'));
                        // fwknop SPA 密钥随机生成（32 字节 CSPRNG → base64url，去掉填充）
                        Text.fontSize(12);
                        // fwknop SPA 密钥随机生成（32 字节 CSPRNG → base64url，去掉填充）
                        Text.fontColor(this.tk().acc);
                        // fwknop SPA 密钥随机生成（32 字节 CSPRNG → base64url，去掉填充）
                        Text.padding({ top: 2 });
                        // fwknop SPA 密钥随机生成（32 字节 CSPRNG → base64url，去掉填充）
                        Text.onClick(() => {
                            this.spaKey = randomToken(32);
                        });
                    }, Text);
                    // fwknop SPA 密钥随机生成（32 字节 CSPRNG → base64url，去掉填充）
                    Text.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        // ── 端口敲门 ──
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // ── 高级 ──
            Column.create({ space: 8 });
            // ── 高级 ──
            Column.width('100%');
            // ── 高级 ──
            Column.padding(SZ_PAGE_PAD);
            // ── 高级 ──
            Column.borderRadius(14);
            // ── 高级 ──
            Column.backgroundColor(this.tk().panel);
        }, Column);
        this.sectionHead.bind(this)(t('mob.form.section.advanced'), (this.depth !== 32 || !this.clipOn || this.postCmd.length > 0)
            ? t('mob.form.summary.on') : t('mob.form.summary.off'), this.secAdv, () => {
            this.secAdv = !this.secAdv;
        });
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.secAdv) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Column.create({ space: 4 });
                        Column.alignItems(HorizontalAlign.Start);
                        Column.width('100%');
                    }, Column);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.form.adv.depth'));
                        Text.fontSize(13);
                        Text.fontColor(this.tk().sub);
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create({ space: 6 });
                        Row.width('100%');
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        ForEach.create();
                        const forEachItemGenFunction = _item => {
                            const d = _item;
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Text.create(`${d}`);
                                Text.fontSize(13);
                                Text.fontColor(this.depth === d ? '#ffffff' : this.tk().txt);
                                Text.padding({ left: 14, right: 14, top: 8, bottom: 8 });
                                Text.borderRadius(8);
                                Text.backgroundColor(this.depth === d ? this.tk().acc : this.tk().panel2);
                                Text.onClick(() => {
                                    this.depth = d;
                                });
                            }, Text);
                            Text.pop();
                        };
                        this.forEachUpdateFunction(elmtId, [32, 24, 16], forEachItemGenFunction, (d: number) => `${d}:${this.depth === d}`, false, false);
                    }, ForEach);
                    ForEach.pop();
                    Row.pop();
                    Column.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create({ space: 8 });
                        Row.width('100%');
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(t('mob.form.adv.clip'));
                        Text.fontSize(14);
                        Text.fontColor(this.tk().txt);
                        Text.layoutWeight(1);
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Toggle.create({ type: ToggleType.Switch, isOn: this.clipOn });
                        Toggle.selectedColor(this.tk().acc);
                        Toggle.onChange((on: boolean) => {
                            this.clipOn = on;
                        });
                    }, Toggle);
                    Toggle.pop();
                    Row.pop();
                    this.field.bind(this)(t('mob.form.adv.post'), this.postCmd, '', (v: string) => {
                        this.postCmd = v;
                    }, false);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        // 组合键预置（§5 M2 高级区；点击即加入「我的组合键」，与组合键面板同源 Store.combos）
                        Column.create({ space: 4 });
                        // 组合键预置（§5 M2 高级区；点击即加入「我的组合键」，与组合键面板同源 Store.combos）
                        Column.width('100%');
                        // 组合键预置（§5 M2 高级区；点击即加入「我的组合键」，与组合键面板同源 Store.combos）
                        Column.alignItems(HorizontalAlign.Start);
                    }, Column);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(tp('mob.form.adv.comboPreset'));
                        Text.fontSize(11);
                        Text.fontColor(this.tk().sub);
                        Text.width('100%');
                    }, Text);
                    Text.pop();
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
                            const nm = _item;
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Text.create(nm);
                                Text.fontSize(12);
                                Text.fontColor(this.tk().txt);
                                Text.padding({ left: 12, right: 12, top: 6, bottom: 6 });
                                Text.borderRadius(8);
                                Text.backgroundColor(this.tk().panel2);
                                Text.onClick(() => this.addPreset(nm));
                            }, Text);
                            Text.pop();
                        };
                        this.forEachUpdateFunction(elmtId, this.comboPresets(), forEachItemGenFunction, (nm: string) => nm, false, false);
                    }, ForEach);
                    ForEach.pop();
                    Row.pop();
                    Scroll.pop();
                    // 组合键预置（§5 M2 高级区；点击即加入「我的组合键」，与组合键面板同源 Store.combos）
                    Column.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        // ── 高级 ──
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
            Blank.height(12);
        }, Blank);
        Blank.pop();
        Column.pop();
        Scroll.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 底部双按钮（主次分明）
            Row.create({ space: 12 });
            // 底部双按钮（主次分明）
            Row.width('100%');
            // 底部双按钮（主次分明）
            Row.padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 10, bottom: 16 });
            // 底部双按钮（主次分明）
            Row.backgroundColor(this.tk().panel);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithChild();
            Button.layoutWeight(1);
            Button.height(46);
            Button.backgroundColor(this.tk().panel2);
            Button.onClick(() => this.saveOnly());
        }, Button);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.action.save'));
            Text.fontSize(15);
            Text.maxFontSize(15);
            Text.minFontSize(12);
            Text.maxLines(1);
            Text.fontColor(this.tk().txt);
        }, Text);
        Text.pop();
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithChild();
            Button.layoutWeight(1.6);
            Button.height(46);
            Button.backgroundColor(this.tk().acc);
            Button.onClick(() => this.saveAndConnect());
        }, Button);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(t('mob.action.saveConnect'));
            Text.fontSize(15);
            Text.maxFontSize(15);
            Text.minFontSize(12);
            Text.maxLines(1);
            Text.fontColor('#ffffff');
        }, Text);
        Text.pop();
        Button.pop();
        // 底部双按钮（主次分明）
        Row.pop();
        Column.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
        this.__reInitializeConsume__Internal('nav', "navStack");
        this.__storeRev.resetSource();
    }
}

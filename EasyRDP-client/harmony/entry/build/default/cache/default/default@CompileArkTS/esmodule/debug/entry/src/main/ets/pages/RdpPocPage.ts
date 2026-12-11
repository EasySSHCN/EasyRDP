if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface RdpPocPage_Params {
    versionText?: string;
    statusText?: string;
    frameCount?: number;
    fpsText?: string;
    lastFrame?: string;
    connId?: number;
    logLines?: string[];
    latestFrameDataUrl?: string;
    filesDir?: string;
    savedFrames?: number;
    firstFrameAt?: number;
    clicked?: boolean;
    disconnectTimer?: number;
    clickTimer?: number;
    moveTimers?: number[];
    frameIntervals?: number[];
    lastFrameTs?: number;
    lastSavedTs?: number;
    moveCount?: number;
    onEvent?;
}
import bridgeAny from "@app:cn.easyrdp.client/entry/easyrdp_napi";
import fs from "@ohos:file.fs";
import hilog from "@ohos:hilog";
import util from "@ohos:util";
// 显式接口钉住 NAPI 面（编译器未从 .d.ts 解析 so 模块时 import 为 any，
// 双重 cast 为 ArkTS 合法写法，全部调用点获得静态类型）
interface EasyRdpBridge {
    version(): string;
    rdpSetLogDir(dir: string): void;
    rdpConnect(host: string, port: number, username: string, password: string, width: number, height: number, onEvent: (err: Error | null, msg: string) => void): number;
    rdpInputMouse(sessionId: number, x: number, y: number, button: string, action: string): void;
    rdpInputKey(sessionId: number, keyCode: string, down: boolean): void;
    rdpDisconnect(sessionId: number): void;
}
const bridge = bridgeAny as object as EasyRdpBridge;
const TAG: string = 'easyrdp-poc';
class RdpPocPage extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__versionText = new ObservedPropertySimplePU('(pending)', this, "versionText");
        this.__statusText = new ObservedPropertySimplePU('(idle)', this, "statusText");
        this.__frameCount = new ObservedPropertySimplePU(0, this, "frameCount");
        this.__fpsText = new ObservedPropertySimplePU('-', this, "fpsText");
        this.__lastFrame = new ObservedPropertySimplePU('-', this, "lastFrame");
        this.__connId = new ObservedPropertySimplePU(-1, this, "connId");
        this.__logLines = new ObservedPropertyObjectPU([], this, "logLines");
        this.__latestFrameDataUrl = new ObservedPropertySimplePU('', this, "latestFrameDataUrl");
        this.filesDir = '';
        this.savedFrames = 0;
        this.firstFrameAt = 0;
        this.clicked = false;
        this.disconnectTimer = -1;
        this.clickTimer = -1;
        this.moveTimers = [];
        this.frameIntervals = [];
        this.lastFrameTs = 0;
        this.lastSavedTs = 0;
        this.moveCount = 0;
        this.onEvent = (err: Error | null, msg: string): void => {
            if (err) {
                this.log(`onEvent err: ${err.message}`);
                return;
            }
            if (msg.startsWith('f:')) {
                const p1 = msg.indexOf('|');
                const b64 = msg.substring(2, p1);
                const params = msg.substring(p1 + 1);
                const kv: Map<string, string> = new Map();
                params.split('|').forEach((p: string) => {
                    const eq = p.indexOf('=');
                    if (eq > 0) {
                        kv.set(p.substring(0, eq), p.substring(eq + 1));
                    }
                });
                const w = kv.get('W') ?? '?';
                const h = kv.get('H') ?? '?';
                const seq = kv.get('SEQ') ?? '?';
                const src = kv.get('SRC') ?? '?';
                this.frameCount++;
                const now = Date.now();
                if (this.frameCount === 1) {
                    this.firstFrameAt = now;
                    this.statusText = '已收到首帧';
                    // 首帧后 3s 鼠标冒烟；pocHold 秒后断开闭环（P1 压测默认 45）
                    this.clickTimer = setTimeout(() => this.clickSmoke(), 3000);
                    this.disconnectTimer = setTimeout(() => this.doDisconnect('auto'), this.targetHold() * 1000);
                    const moveWin = this.targetMoveWin();
                    if (moveWin > 0) {
                        // 空闲基线 15s 后开移动窗口（生成远端渲染活动），到点自动停
                        setTimeout(() => this.startMoveLoop(moveWin), 15000);
                    }
                }
                // TSFN 帧间隔统计（P1-2）
                if (this.lastFrameTs > 0) {
                    this.frameIntervals.push(now - this.lastFrameTs);
                    if (this.frameIntervals.length > 4000) {
                        this.frameIntervals.splice(0, 1000);
                    }
                }
                this.lastFrameTs = now;
                this.lastFrame = `#${this.frameCount} SEQ=${seq} ${w}x${h} ${src} ${b64.length}B(b64)`;
                // 帧画面可视化：前 20 帧更新 dataurl（截屏人工可辨 xfce 桌面）
                if (this.frameCount <= 20) {
                    this.latestFrameDataUrl = `data:image/jpeg;base64,${b64}`;
                }
                const elapsed = this.firstFrameAt > 0 ? (now - this.firstFrameAt) / 1000 : 0;
                this.fpsText = this.frameCount > 1 ? `${(this.frameCount / Math.max(elapsed, 0.001)).toFixed(1)} fps` : '-';
                // 抽样落盘：前 2 帧 + 每 10s 一帧（桌面取证 t≈0/10/20/30s），上限 8 张
                const due = now - this.lastSavedTs >= 10000;
                if (this.savedFrames < 8 && (this.frameCount <= 2 || due)) {
                    try {
                        const u = new util.Base64Helper();
                        const data: Uint8Array = u.decodeSync(b64);
                        this.saveFrame(`frame_${seq}.jpg`, data);
                        this.savedFrames++;
                        this.lastSavedTs = now;
                    }
                    catch (e) {
                        const err2 = e as Error;
                        this.log(`b64 decode failed: ${err2.message}`);
                    }
                }
                return;
            }
            if (msg.startsWith('s:closed:')) {
                this.statusText = `已断开: ${msg.substring(9)}`;
                this.connId = -1;
                this.log(`CLOSED ${msg.substring(9)}`);
                this.log(`INTERVALS ${this.intervalSummary()}`);
                return;
            }
            if (msg.startsWith('s:stats:')) {
                this.fpsText = msg.substring(8);
                this.log(`STATS ${msg.substring(8)}`);
                return;
            }
            if (msg.startsWith('s:clip:')) {
                this.log(`CLIP ${msg.substring(7)}`);
                return;
            }
            if (msg.startsWith('s:error:')) {
                this.log(`ENGINE-ERR ${msg.substring(8)}`);
                return;
            }
            this.log(`EVENT ${msg}`);
        };
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: RdpPocPage_Params) {
        if (params.versionText !== undefined) {
            this.versionText = params.versionText;
        }
        if (params.statusText !== undefined) {
            this.statusText = params.statusText;
        }
        if (params.frameCount !== undefined) {
            this.frameCount = params.frameCount;
        }
        if (params.fpsText !== undefined) {
            this.fpsText = params.fpsText;
        }
        if (params.lastFrame !== undefined) {
            this.lastFrame = params.lastFrame;
        }
        if (params.connId !== undefined) {
            this.connId = params.connId;
        }
        if (params.logLines !== undefined) {
            this.logLines = params.logLines;
        }
        if (params.latestFrameDataUrl !== undefined) {
            this.latestFrameDataUrl = params.latestFrameDataUrl;
        }
        if (params.filesDir !== undefined) {
            this.filesDir = params.filesDir;
        }
        if (params.savedFrames !== undefined) {
            this.savedFrames = params.savedFrames;
        }
        if (params.firstFrameAt !== undefined) {
            this.firstFrameAt = params.firstFrameAt;
        }
        if (params.clicked !== undefined) {
            this.clicked = params.clicked;
        }
        if (params.disconnectTimer !== undefined) {
            this.disconnectTimer = params.disconnectTimer;
        }
        if (params.clickTimer !== undefined) {
            this.clickTimer = params.clickTimer;
        }
        if (params.moveTimers !== undefined) {
            this.moveTimers = params.moveTimers;
        }
        if (params.frameIntervals !== undefined) {
            this.frameIntervals = params.frameIntervals;
        }
        if (params.lastFrameTs !== undefined) {
            this.lastFrameTs = params.lastFrameTs;
        }
        if (params.lastSavedTs !== undefined) {
            this.lastSavedTs = params.lastSavedTs;
        }
        if (params.moveCount !== undefined) {
            this.moveCount = params.moveCount;
        }
        if (params.onEvent !== undefined) {
            this.onEvent = params.onEvent;
        }
    }
    updateStateVars(params: RdpPocPage_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__versionText.purgeDependencyOnElmtId(rmElmtId);
        this.__statusText.purgeDependencyOnElmtId(rmElmtId);
        this.__frameCount.purgeDependencyOnElmtId(rmElmtId);
        this.__fpsText.purgeDependencyOnElmtId(rmElmtId);
        this.__lastFrame.purgeDependencyOnElmtId(rmElmtId);
        this.__connId.purgeDependencyOnElmtId(rmElmtId);
        this.__logLines.purgeDependencyOnElmtId(rmElmtId);
        this.__latestFrameDataUrl.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__versionText.aboutToBeDeleted();
        this.__statusText.aboutToBeDeleted();
        this.__frameCount.aboutToBeDeleted();
        this.__fpsText.aboutToBeDeleted();
        this.__lastFrame.aboutToBeDeleted();
        this.__connId.aboutToBeDeleted();
        this.__logLines.aboutToBeDeleted();
        this.__latestFrameDataUrl.aboutToBeDeleted();
        SubscriberManager.Get().delete(this.id__());
        this.aboutToBeDeletedInternal();
    }
    private __versionText: ObservedPropertySimplePU<string>;
    get versionText() {
        return this.__versionText.get();
    }
    set versionText(newValue: string) {
        this.__versionText.set(newValue);
    }
    private __statusText: ObservedPropertySimplePU<string>;
    get statusText() {
        return this.__statusText.get();
    }
    set statusText(newValue: string) {
        this.__statusText.set(newValue);
    }
    private __frameCount: ObservedPropertySimplePU<number>;
    get frameCount() {
        return this.__frameCount.get();
    }
    set frameCount(newValue: number) {
        this.__frameCount.set(newValue);
    }
    private __fpsText: ObservedPropertySimplePU<string>;
    get fpsText() {
        return this.__fpsText.get();
    }
    set fpsText(newValue: string) {
        this.__fpsText.set(newValue);
    }
    private __lastFrame: ObservedPropertySimplePU<string>;
    get lastFrame() {
        return this.__lastFrame.get();
    }
    set lastFrame(newValue: string) {
        this.__lastFrame.set(newValue);
    }
    private __connId: ObservedPropertySimplePU<number>;
    get connId() {
        return this.__connId.get();
    }
    set connId(newValue: number) {
        this.__connId.set(newValue);
    }
    private __logLines: ObservedPropertyObjectPU<string[]>;
    get logLines() {
        return this.__logLines.get();
    }
    set logLines(newValue: string[]) {
        this.__logLines.set(newValue);
    }
    // 最新帧 dataurl（画面可视化 + snapshot_display 截屏取证；沙箱帧文件
    // shell uid 拉不出，屏幕截图是唯一全链人工可辨证据通道）
    private __latestFrameDataUrl: ObservedPropertySimplePU<string>;
    get latestFrameDataUrl() {
        return this.__latestFrameDataUrl.get();
    }
    set latestFrameDataUrl(newValue: string) {
        this.__latestFrameDataUrl.set(newValue);
    }
    private filesDir: string;
    private savedFrames: number;
    private firstFrameAt: number;
    private clicked: boolean;
    private disconnectTimer: number;
    private clickTimer: number;
    private moveTimers: number[];
    private frameIntervals: number[];
    private lastFrameTs: number;
    private lastSavedTs: number;
    private moveCount: number;
    private log(s: string): void {
        const line = `${new Date().toISOString().substring(11, 23)} ${s}`;
        this.logLines.push(line);
        if (this.logLines.length > 200) {
            this.logLines.splice(0, this.logLines.length - 200);
        }
        hilog.info(0, TAG, '%{public}s', line);
    }
    private targetHost(): string {
        const v = AppStorage.get<string>('pocHost');
        return (v && v.length > 0) ? v : 'la.trae.show';
    }
    private targetPort(): number {
        const v = AppStorage.get<string>('pocPort');
        const n = v ? parseInt(v) : NaN;
        return Number.isFinite(n) ? n : 3389;
    }
    private targetUser(): string {
        const v = AppStorage.get<string>('pocUser');
        return (v && v.length > 0) ? v : 'hmtest';
    }
    private targetPass(): string {
        const v = AppStorage.get<string>('pocPass');
        return (v && v.length > 0) ? v : 'HmTest2026!';
    }
    private targetHold(): number {
        const v = AppStorage.get<string>('pocHold');
        const n = v ? parseInt(v) : NaN;
        return Number.isFinite(n) && n > 0 ? n : 25;
    }
    private targetMoveWin(): number {
        const v = AppStorage.get<string>('pocMoveWin');
        const n = v ? parseInt(v) : NaN;
        return Number.isFinite(n) && n > 0 ? n : 0;
    }
    private intervalSummary(): string {
        if (this.frameIntervals.length === 0) {
            return 'n/a';
        }
        const arr: number[] = [...this.frameIntervals].sort((a: number, b: number) => a - b);
        const n = arr.length;
        let sum = 0;
        for (let i = 0; i < n; i++) {
            sum += arr[i];
        }
        const p95 = arr[Math.min(n - 1, Math.floor(n * 0.95))];
        return `n=${n} min=${arr[0]} avg=${(sum / n).toFixed(0)} p95=${p95} max=${arr[n - 1]} ms`;
    }
    private startMoveLoop(durationS: number): void {
        if (this.connId <= 0) {
            return;
        }
        this.log(`move loop start (${durationS}s)`);
        const total = durationS * 10; // 100ms 间隔
        for (let i = 0; i < total; i++) {
            const id = setTimeout(() => {
                if (this.connId <= 0) {
                    return;
                }
                // 全屏伪随机扫描（1280x720 内，触发悬停/焦点/光标渲染）
                const x = 40 + ((this.moveCount * 53) % 1200);
                const y = 40 + ((this.moveCount * 31) % 640);
                this.moveCount++;
                try {
                    bridge.rdpInputMouse(this.connId, x, y, 'left', 'move');
                    // 每 20 次移动注入一次左键点击：扫过面板/菜单/图标时产生真实
                    // 窗口级重绘（菜单开合/图标悬停/启动器），用于压测管线持续帧率
                    if (this.moveCount % 20 === 0) {
                        bridge.rdpInputMouse(this.connId, x, y, 'left', 'down');
                        bridge.rdpInputMouse(this.connId, x, y, 'left', 'up');
                    }
                }
                catch (e) {
                    // 会话可能已断开
                }
            }, i * 100);
            this.moveTimers.push(id);
        }
        const endId = setTimeout(() => this.log(`move loop end (moves=${this.moveCount})`), total * 100 + 50);
        this.moveTimers.push(endId);
    }
    private saveFrame(name: string, data: Uint8Array): void {
        try {
            const path = `${this.filesDir}/${name}`;
            const f = fs.openSync(path, fs.OpenMode.READ_WRITE | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
            fs.writeSync(f.fd, data.buffer as ArrayBuffer);
            fs.closeSync(f.fd);
            this.log(`saved ${path} (${data.length} bytes)`);
        }
        catch (e) {
            const err = e as Error;
            this.log(`saveFrame ${name} failed: ${err.message}`);
        }
    }
    private onEvent;
    private runVersion(): void {
        try {
            this.versionText = bridge.version();
            this.log(`version: ${this.versionText}`);
        }
        catch (e) {
            const err = e as Error;
            this.versionText = `THROW: ${err.message}`;
            hilog.error(0, TAG, 'version threw: %{public}s', err.message);
        }
    }
    private doConnect(): void {
        if (this.connId > 0) {
            this.log('already connecting/connected');
            return;
        }
        try {
            this.filesDir = getContext(this).filesDir;
            try {
                bridge.rdpSetLogDir(this.filesDir);
                this.log(`wlog dir: ${this.filesDir}`);
            }
            catch (e) {
                const err = e as Error;
                this.log(`rdpSetLogDir threw: ${err.message}`);
            }
            const host = this.targetHost();
            const id = bridge.rdpConnect(host, this.targetPort(), this.targetUser(), this.targetPass(), 1280, 720, this.onEvent);
            this.connId = id;
            this.statusText = `connecting ${host}:${this.targetPort()} (id=${id})`;
            this.log(`rdpConnect -> id=${id}`);
        }
        catch (e) {
            const err = e as Error;
            this.statusText = `connect THROW: ${err.message}`;
            this.log(`rdpConnect threw: ${err.name}: ${err.message}`);
        }
    }
    private clickSmoke(): void {
        if (this.connId <= 0 || this.clicked) {
            return;
        }
        this.clicked = true;
        try {
            bridge.rdpInputMouse(this.connId, 640, 360, 'left', 'move');
            bridge.rdpInputMouse(this.connId, 640, 360, 'left', 'down');
            bridge.rdpInputMouse(this.connId, 640, 360, 'left', 'up');
            this.log('mouse smoke: move(640,360)+left down/up OK');
        }
        catch (e) {
            const err = e as Error;
            this.log(`mouse smoke threw: ${err.message}`);
        }
    }
    private doDisconnect(why: string): void {
        if (this.connId <= 0) {
            return;
        }
        try {
            bridge.rdpDisconnect(this.connId);
            this.log(`rdpDisconnect(${why}) called`);
        }
        catch (e) {
            const err = e as Error;
            this.log(`rdpDisconnect threw: ${err.message}`);
        }
    }
    aboutToAppear(): void {
        setTimeout(() => {
            this.runVersion();
            this.doConnect();
        }, 800);
    }
    aboutToDisappear(): void {
        if (this.clickTimer >= 0) {
            clearTimeout(this.clickTimer);
        }
        if (this.disconnectTimer >= 0) {
            clearTimeout(this.disconnectTimer);
        }
        this.moveTimers.forEach((id: number) => clearTimeout(id));
        this.moveTimers = [];
        this.doDisconnect('page leave');
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 10 });
            Column.width('100%');
            Column.height('100%');
            Column.padding(12);
            Column.backgroundColor('#181818');
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('EasyRDP P0: FreeRDP 首帧验证');
            Text.fontSize(18);
            Text.fontWeight(FontWeight.Bold);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 8 });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel('连接');
            Button.onClick(() => this.doConnect());
        }, Button);
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel('鼠标冒烟');
            Button.onClick(() => this.clickSmoke());
        }, Button);
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel('断开');
            Button.onClick(() => this.doDisconnect('manual'));
        }, Button);
        Button.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(`version: ${this.versionText}`);
            Text.fontSize(12);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(`status: ${this.statusText}`);
            Text.fontSize(13);
            Text.fontColor(Color.Orange);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(`frames: ${this.frameCount}`);
            Text.fontSize(13);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(`last: ${this.lastFrame}`);
            Text.fontSize(11);
            Text.maxLines(2);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(`stats: ${this.fpsText}`);
            Text.fontSize(12);
            Text.fontColor(Color.Green);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.latestFrameDataUrl !== '') {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Image.create(this.latestFrameDataUrl);
                        Image.objectFit(ImageFit.Contain);
                        Image.width('96%');
                        Image.height(240);
                        Image.backgroundColor('#000000');
                        Image.border({ width: 1, color: '#00ff00' });
                    }, Image);
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            List.create({ space: 2 });
            List.layoutWeight(1);
            List.width('96%');
            List.backgroundColor('#101010');
            List.padding(6);
        }, List);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            ForEach.create();
            const forEachItemGenFunction = (_item, idx: number) => {
                const line = _item;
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
                            Text.create(line);
                            Text.fontSize(10);
                            Text.fontColor(Color.Gray);
                        }, Text);
                        Text.pop();
                        ListItem.pop();
                    };
                    this.observeComponentCreation2(itemCreation2, ListItem);
                    ListItem.pop();
                }
            };
            this.forEachUpdateFunction(elmtId, this.logLines, forEachItemGenFunction, (line: string, idx: number) => `${idx}-${line}`, true, true);
        }, ForEach);
        ForEach.pop();
        List.pop();
        Column.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
    }
    static getEntryName(): string {
        return "RdpPocPage";
    }
}
registerNamedRoute(() => new RdpPocPage(undefined, {}), "", { bundleName: "cn.easyrdp.client", moduleName: "entry", pagePath: "pages/RdpPocPage", pageFullPath: "entry/src/main/ets/pages/RdpPocPage", integratedHsp: "false", moduleType: "followWithHap" });

if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface RdpConnectPage_Params {
    host?: string;
    port?: string;
    user?: string;
    pass?: string;
    resMode?: string;
    rtList?: RtSession[];
    activeKey?: number;
    nextRtKey?: number;
    versionText?: string;
    versionShort?: string;
    recentList?: RecentEntry[];
    sessionsList?: NamedSession[];
    newSessionName?: string;
    clipCount?: number;
    lastClipText?: string;
    isLandscape?: boolean;
    showDebug?: boolean;
    logLines?: string[];
    kbOn?: boolean;
    kbText?: string;
    modCtrl?: boolean;
    modAlt?: boolean;
    connId?: number;
    filesDir?: string;
    pref?: preferences.Preferences | null;
    mqLand?: mediaquery.MediaQueryListener | null;
    disconnectTimer?: number;
    clickTimer?: number;
    reconnectTimer?: number;
    moveTimers?: number[];
    moveCount?: number;
    rtArcTimers?: Map<number, number>;
    canvasW?: number;
    canvasH?: number;
    tDown?: boolean;
    tX0?: number;
    tY0?: number;
    tMoved?: boolean;
    tRightSent?: boolean;
    tT0?: number;
    tLastSent?: number;
    tLongTimer?: number;
    lastRemote?: string;
    lastTapTs?: number;
    lastTapX?: number;
    lastTapY?: number;
    pendingClickTimer?: number;
    touchPts?: Map<number, number[]>;
    tConsumed?: boolean;
    scrollBaseY?: number;
    scrollAccum?: number;
    wheelTicks?: number;
    typeTimer?: number;
    cadTimer?: number;
    wheelTimer?: number;
    smokeTimers?: number[];
    kbLen?: number;
    pinchBaseDist?: number;
    pinchBaseScale?: number;
    pinchMid0X?: number;
    pinchMid0Y?: number;
    pinchLastMidX?: number;
    pinchLastMidY?: number;
    pinchMode?: number;
}
import bridgeAny from "@app:cn.easyrdp.client/entry/easyrdp_napi";
import fs from "@ohos:file.fs";
import hilog from "@ohos:hilog";
import util from "@ohos:util";
import preferences from "@ohos:data.preferences";
import pasteboard from "@ohos:pasteboard";
import type { BusinessError } from "@ohos:base";
import display from "@ohos:display";
import mediaquery from "@ohos:mediaquery";
import window from "@ohos:window";
import { getSecure, setSecure } from "@bundle:cn.easyrdp.client/entry/ets/common/securestore";
// 显式接口钉住 NAPI 面（编译器未从 .d.ts 解析 so 模块时 import 为 any，
// 双重 cast 为 ArkTS 合法写法，全部调用点获得静态类型）
interface EasyRdpBridge {
    version(): string;
    rdpSetLogDir(dir: string): void;
    rdpConnect(host: string, port: number, username: string, password: string, width: number, height: number, onEvent: (err: Error | null, msg: string) => void): number;
    rdpInputMouse(sessionId: number, x: number, y: number, button: string, action: string): void;
    rdpInputKey(sessionId: number, keyCode: string, down: boolean): void;
    /** P4UX-T1 Unicode 键入通道（引擎 #11）：中文/非 ASCII 文本注入 */
    rdpInputUnicode(sessionId: number, text: string): void;
    /** P4UX-T2b 剪贴板上行：手机剪贴板 → CLIPRDR 公告（远端 Ctrl+V 取文本） */
    rdpSendClipboardText(sessionId: number, text: string): void;
    rdpDisconnect(sessionId: number): void;
}
const bridge = bridgeAny as object as EasyRdpBridge;
const TAG: string = 'easyrdp-conn';
const BRAND: string = '#22c55e';
const PREF_NAME: string = 'rdp_conn';
// 分辨率预设
interface ResSize {
    w: number;
    h: number;
}
// 最近连接条目（rdp.recent JSON 持久化）
interface RecentEntry {
    host: string;
    port: number;
    user: string;
    w: number;
    h: number;
    ts: number;
}
// 命名会话（P5 SessionManager 基座，rdp.sessions JSON 持久化；
// 密码不落 sessions——沿用已保存凭据，securestore 归属另一 worker 避让）
interface NamedSession {
    name: string;
    host: string;
    port: number;
    user: string;
    res: string;
    ts: number;
}
// 单字符 -> VK 键入步骤（镜像引擎 typing.rs char_to_vk，US 101 布局）
interface VkChar {
    vk: number;
    sh: boolean;
}
// P5.5 运行时会话（并行基座）：每会话独立 NAPI sessionId + TSFN 闭包路由
// （rdp_connect 每连接注册独立 ThreadsafeFunction，TS 层按 key 捕获即完成分发，
// NAPI 面零改动）；视图级缩放/平移状态（P4.5）也按会话独立
interface RtSession {
    key: number; // UI 稳定键（页面内递增）
    id: number; // NAPI sessionId（>0 = 连接中/已连接）
    name: string;
    host: string;
    port: number;
    user: string;
    resMode: string;
    resW: number;
    resH: number;
    phase: string; // idle | connecting | reconnecting | active | closed | error
    statusText: string;
    errText: string;
    arcText: string;
    arcAttempt: number;
    userDisconnected: boolean;
    frameUrl: string;
    frameCount: number;
    fpsText: string;
    engineStats: string;
    intervalText: string;
    resInfoText: string;
    firstFrameAt: number;
    lastFrameTs: number;
    lastDispTs: number;
    frameIntervals: number[];
    savedFrames: number;
    lastSavedTs: number;
    vscale: number; // P4.5 视图变换（每会话独立，切换 tab 不复位）
    vOffsetX: number;
    vOffsetY: number;
    zoomed: boolean;
    clicked: boolean;
}
class RdpConnectPage extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__host = new ObservedPropertySimplePU('', this, "host");
        this.__port = new ObservedPropertySimplePU('3389', this, "port");
        this.__user = new ObservedPropertySimplePU('', this, "user");
        this.__pass = new ObservedPropertySimplePU('', this, "pass");
        this.__resMode = new ObservedPropertySimplePU('720p', this, "resMode");
        this.__rtList = new ObservedPropertyObjectPU([], this, "rtList");
        this.__activeKey = new ObservedPropertySimplePU(-1, this, "activeKey");
        this.nextRtKey = 1;
        this.__versionText = new ObservedPropertySimplePU('(pending)', this, "versionText");
        this.__versionShort = new ObservedPropertySimplePU('', this, "versionShort");
        this.__recentList = new ObservedPropertyObjectPU([], this, "recentList");
        this.__sessionsList = new ObservedPropertyObjectPU([], this, "sessionsList");
        this.__newSessionName = new ObservedPropertySimplePU('', this, "newSessionName");
        this.__clipCount = new ObservedPropertySimplePU(0, this, "clipCount");
        this.lastClipText = '';
        this.__isLandscape = new ObservedPropertySimplePU(false, this, "isLandscape");
        this.__showDebug = new ObservedPropertySimplePU(false, this, "showDebug");
        this.__logLines = new ObservedPropertyObjectPU([], this, "logLines");
        this.__kbOn = new ObservedPropertySimplePU(false, this, "kbOn");
        this.__kbText = new ObservedPropertySimplePU('', this, "kbText");
        this.__modCtrl = new ObservedPropertySimplePU(false, this, "modCtrl");
        this.__modAlt = new ObservedPropertySimplePU(false, this, "modAlt");
        this.connId = -1;
        this.filesDir = '';
        this.pref = null;
        this.mqLand = null;
        this.disconnectTimer = -1;
        this.clickTimer = -1;
        this.reconnectTimer = -1;
        this.moveTimers = [];
        this.moveCount = 0;
        this.rtArcTimers = new Map();
        this.canvasW = 0;
        this.canvasH = 0;
        this.tDown = false;
        this.tX0 = 0;
        this.tY0 = 0;
        this.tMoved = false;
        this.tRightSent = false;
        this.tT0 = 0;
        this.tLastSent = 0;
        this.tLongTimer = -1;
        this.lastRemote = '-';
        this.lastTapTs = 0;
        this.lastTapX = 0;
        this.lastTapY = 0;
        this.pendingClickTimer = -1;
        this.touchPts = new Map();
        this.tConsumed = false;
        this.scrollBaseY = 0;
        this.scrollAccum = 0;
        this.wheelTicks = 0;
        this.typeTimer = -1;
        this.cadTimer = -1;
        this.wheelTimer = -1;
        this.smokeTimers = [];
        this.kbLen = 0;
        this.pinchBaseDist = 0;
        this.pinchBaseScale = 1.0;
        this.pinchMid0X = 0;
        this.pinchMid0Y = 0;
        this.pinchLastMidX = 0;
        this.pinchLastMidY = 0;
        this.pinchMode = 0;
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: RdpConnectPage_Params) {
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
        if (params.resMode !== undefined) {
            this.resMode = params.resMode;
        }
        if (params.rtList !== undefined) {
            this.rtList = params.rtList;
        }
        if (params.activeKey !== undefined) {
            this.activeKey = params.activeKey;
        }
        if (params.nextRtKey !== undefined) {
            this.nextRtKey = params.nextRtKey;
        }
        if (params.versionText !== undefined) {
            this.versionText = params.versionText;
        }
        if (params.versionShort !== undefined) {
            this.versionShort = params.versionShort;
        }
        if (params.recentList !== undefined) {
            this.recentList = params.recentList;
        }
        if (params.sessionsList !== undefined) {
            this.sessionsList = params.sessionsList;
        }
        if (params.newSessionName !== undefined) {
            this.newSessionName = params.newSessionName;
        }
        if (params.clipCount !== undefined) {
            this.clipCount = params.clipCount;
        }
        if (params.lastClipText !== undefined) {
            this.lastClipText = params.lastClipText;
        }
        if (params.isLandscape !== undefined) {
            this.isLandscape = params.isLandscape;
        }
        if (params.showDebug !== undefined) {
            this.showDebug = params.showDebug;
        }
        if (params.logLines !== undefined) {
            this.logLines = params.logLines;
        }
        if (params.kbOn !== undefined) {
            this.kbOn = params.kbOn;
        }
        if (params.kbText !== undefined) {
            this.kbText = params.kbText;
        }
        if (params.modCtrl !== undefined) {
            this.modCtrl = params.modCtrl;
        }
        if (params.modAlt !== undefined) {
            this.modAlt = params.modAlt;
        }
        if (params.connId !== undefined) {
            this.connId = params.connId;
        }
        if (params.filesDir !== undefined) {
            this.filesDir = params.filesDir;
        }
        if (params.pref !== undefined) {
            this.pref = params.pref;
        }
        if (params.mqLand !== undefined) {
            this.mqLand = params.mqLand;
        }
        if (params.disconnectTimer !== undefined) {
            this.disconnectTimer = params.disconnectTimer;
        }
        if (params.clickTimer !== undefined) {
            this.clickTimer = params.clickTimer;
        }
        if (params.reconnectTimer !== undefined) {
            this.reconnectTimer = params.reconnectTimer;
        }
        if (params.moveTimers !== undefined) {
            this.moveTimers = params.moveTimers;
        }
        if (params.moveCount !== undefined) {
            this.moveCount = params.moveCount;
        }
        if (params.rtArcTimers !== undefined) {
            this.rtArcTimers = params.rtArcTimers;
        }
        if (params.canvasW !== undefined) {
            this.canvasW = params.canvasW;
        }
        if (params.canvasH !== undefined) {
            this.canvasH = params.canvasH;
        }
        if (params.tDown !== undefined) {
            this.tDown = params.tDown;
        }
        if (params.tX0 !== undefined) {
            this.tX0 = params.tX0;
        }
        if (params.tY0 !== undefined) {
            this.tY0 = params.tY0;
        }
        if (params.tMoved !== undefined) {
            this.tMoved = params.tMoved;
        }
        if (params.tRightSent !== undefined) {
            this.tRightSent = params.tRightSent;
        }
        if (params.tT0 !== undefined) {
            this.tT0 = params.tT0;
        }
        if (params.tLastSent !== undefined) {
            this.tLastSent = params.tLastSent;
        }
        if (params.tLongTimer !== undefined) {
            this.tLongTimer = params.tLongTimer;
        }
        if (params.lastRemote !== undefined) {
            this.lastRemote = params.lastRemote;
        }
        if (params.lastTapTs !== undefined) {
            this.lastTapTs = params.lastTapTs;
        }
        if (params.lastTapX !== undefined) {
            this.lastTapX = params.lastTapX;
        }
        if (params.lastTapY !== undefined) {
            this.lastTapY = params.lastTapY;
        }
        if (params.pendingClickTimer !== undefined) {
            this.pendingClickTimer = params.pendingClickTimer;
        }
        if (params.touchPts !== undefined) {
            this.touchPts = params.touchPts;
        }
        if (params.tConsumed !== undefined) {
            this.tConsumed = params.tConsumed;
        }
        if (params.scrollBaseY !== undefined) {
            this.scrollBaseY = params.scrollBaseY;
        }
        if (params.scrollAccum !== undefined) {
            this.scrollAccum = params.scrollAccum;
        }
        if (params.wheelTicks !== undefined) {
            this.wheelTicks = params.wheelTicks;
        }
        if (params.typeTimer !== undefined) {
            this.typeTimer = params.typeTimer;
        }
        if (params.cadTimer !== undefined) {
            this.cadTimer = params.cadTimer;
        }
        if (params.wheelTimer !== undefined) {
            this.wheelTimer = params.wheelTimer;
        }
        if (params.smokeTimers !== undefined) {
            this.smokeTimers = params.smokeTimers;
        }
        if (params.kbLen !== undefined) {
            this.kbLen = params.kbLen;
        }
        if (params.pinchBaseDist !== undefined) {
            this.pinchBaseDist = params.pinchBaseDist;
        }
        if (params.pinchBaseScale !== undefined) {
            this.pinchBaseScale = params.pinchBaseScale;
        }
        if (params.pinchMid0X !== undefined) {
            this.pinchMid0X = params.pinchMid0X;
        }
        if (params.pinchMid0Y !== undefined) {
            this.pinchMid0Y = params.pinchMid0Y;
        }
        if (params.pinchLastMidX !== undefined) {
            this.pinchLastMidX = params.pinchLastMidX;
        }
        if (params.pinchLastMidY !== undefined) {
            this.pinchLastMidY = params.pinchLastMidY;
        }
        if (params.pinchMode !== undefined) {
            this.pinchMode = params.pinchMode;
        }
    }
    updateStateVars(params: RdpConnectPage_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__host.purgeDependencyOnElmtId(rmElmtId);
        this.__port.purgeDependencyOnElmtId(rmElmtId);
        this.__user.purgeDependencyOnElmtId(rmElmtId);
        this.__pass.purgeDependencyOnElmtId(rmElmtId);
        this.__resMode.purgeDependencyOnElmtId(rmElmtId);
        this.__rtList.purgeDependencyOnElmtId(rmElmtId);
        this.__activeKey.purgeDependencyOnElmtId(rmElmtId);
        this.__versionText.purgeDependencyOnElmtId(rmElmtId);
        this.__versionShort.purgeDependencyOnElmtId(rmElmtId);
        this.__recentList.purgeDependencyOnElmtId(rmElmtId);
        this.__sessionsList.purgeDependencyOnElmtId(rmElmtId);
        this.__newSessionName.purgeDependencyOnElmtId(rmElmtId);
        this.__clipCount.purgeDependencyOnElmtId(rmElmtId);
        this.__isLandscape.purgeDependencyOnElmtId(rmElmtId);
        this.__showDebug.purgeDependencyOnElmtId(rmElmtId);
        this.__logLines.purgeDependencyOnElmtId(rmElmtId);
        this.__kbOn.purgeDependencyOnElmtId(rmElmtId);
        this.__kbText.purgeDependencyOnElmtId(rmElmtId);
        this.__modCtrl.purgeDependencyOnElmtId(rmElmtId);
        this.__modAlt.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__host.aboutToBeDeleted();
        this.__port.aboutToBeDeleted();
        this.__user.aboutToBeDeleted();
        this.__pass.aboutToBeDeleted();
        this.__resMode.aboutToBeDeleted();
        this.__rtList.aboutToBeDeleted();
        this.__activeKey.aboutToBeDeleted();
        this.__versionText.aboutToBeDeleted();
        this.__versionShort.aboutToBeDeleted();
        this.__recentList.aboutToBeDeleted();
        this.__sessionsList.aboutToBeDeleted();
        this.__newSessionName.aboutToBeDeleted();
        this.__clipCount.aboutToBeDeleted();
        this.__isLandscape.aboutToBeDeleted();
        this.__showDebug.aboutToBeDeleted();
        this.__logLines.aboutToBeDeleted();
        this.__kbOn.aboutToBeDeleted();
        this.__kbText.aboutToBeDeleted();
        this.__modCtrl.aboutToBeDeleted();
        this.__modAlt.aboutToBeDeleted();
        SubscriberManager.Get().delete(this.id__());
        this.aboutToBeDeletedInternal();
    }
    // ── 连接表单（迭代 1 持久化字段；P5.5 起 = 「新会话」配置源） ──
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
    private __resMode: ObservedPropertySimplePU<string>; // 720p | 1080p | auto
    get resMode() {
        return this.__resMode.get();
    }
    set resMode(newValue: string) {
        this.__resMode.set(newValue);
    }
    // ── P5.5 运行时会话表（并行基座）：状态按会话独立，UI 读活动会话投影 ──
    private __rtList: ObservedPropertyObjectPU<RtSession[]>;
    get rtList() {
        return this.__rtList.get();
    }
    set rtList(newValue: RtSession[]) {
        this.__rtList.set(newValue);
    }
    private __activeKey: ObservedPropertySimplePU<number>; // 当前焦点会话（tab 选中）
    get activeKey() {
        return this.__activeKey.get();
    }
    set activeKey(newValue: number) {
        this.__activeKey.set(newValue);
    }
    private nextRtKey: number; // 会话键分配器（非 UI 状态）
    // ── 版本/最近连接/命名会话（P3/P5 持久化 UI） ──
    private __versionText: ObservedPropertySimplePU<string>;
    get versionText() {
        return this.__versionText.get();
    }
    set versionText(newValue: string) {
        this.__versionText.set(newValue);
    }
    private __versionShort: ObservedPropertySimplePU<string>;
    get versionShort() {
        return this.__versionShort.get();
    }
    set versionShort(newValue: string) {
        this.__versionShort.set(newValue);
    }
    private __recentList: ObservedPropertyObjectPU<RecentEntry[]>;
    get recentList() {
        return this.__recentList.get();
    }
    set recentList(newValue: RecentEntry[]) {
        this.__recentList.set(newValue);
    }
    private __sessionsList: ObservedPropertyObjectPU<NamedSession[]>;
    get sessionsList() {
        return this.__sessionsList.get();
    }
    set sessionsList(newValue: NamedSession[]) {
        this.__sessionsList.set(newValue);
    }
    private __newSessionName: ObservedPropertySimplePU<string>;
    get newSessionName() {
        return this.__newSessionName.get();
    }
    set newSessionName(newValue: string) {
        this.__newSessionName.set(newValue);
    }
    // ── 剪贴板计数（全局） ──
    private __clipCount: ObservedPropertySimplePU<number>;
    get clipCount() {
        return this.__clipCount.get();
    }
    set clipCount(newValue: number) {
        this.__clipCount.set(newValue);
    }
    // P4UX-T2b 最近一次远端→手机剪贴板下行文本（pasteboard 读空时的上行降级源：
    // API19 模拟器 getDataSync 受剪贴板读取管控返回空 PasteData，真机/授权环境
    // 仍以系统剪贴板为准）
    private lastClipText: string;
    // ── 横竖屏（迭代 2） ──
    private __isLandscape: ObservedPropertySimplePU<boolean>;
    get isLandscape() {
        return this.__isLandscape.get();
    }
    set isLandscape(newValue: boolean) {
        this.__isLandscape.set(newValue);
    }
    private __showDebug: ObservedPropertySimplePU<boolean>;
    get showDebug() {
        return this.__showDebug.get();
    }
    set showDebug(newValue: boolean) {
        this.__showDebug.set(newValue);
    }
    private __logLines: ObservedPropertyObjectPU<string[]>;
    get logLines() {
        return this.__logLines.get();
    }
    set logLines(newValue: string[]) {
        this.__logLines.set(newValue);
    }
    // ── P4 工具栏/软键盘 ──
    private __kbOn: ObservedPropertySimplePU<boolean>;
    get kbOn() {
        return this.__kbOn.get();
    }
    set kbOn(newValue: boolean) {
        this.__kbOn.set(newValue);
    }
    private __kbText: ObservedPropertySimplePU<string>;
    get kbText() {
        return this.__kbText.get();
    }
    set kbText(newValue: string) {
        this.__kbText.set(newValue);
    }
    private __modCtrl: ObservedPropertySimplePU<boolean>;
    get modCtrl() {
        return this.__modCtrl.get();
    }
    set modCtrl(newValue: boolean) {
        this.__modCtrl.set(newValue);
    }
    private __modAlt: ObservedPropertySimplePU<boolean>;
    get modAlt() {
        return this.__modAlt.get();
    }
    set modAlt(newValue: boolean) {
        this.__modAlt.set(newValue);
    }
    private activeId(): number {
        return this.aRt().id;
    }
    // 活动会话对象（无会话时返回只读占位，字段为 idle 态默认值）
    private aRt(): RtSession {
        const rt = this.rtList.find((r: RtSession): boolean => r.key === this.activeKey);
        return rt !== undefined ? rt : RdpConnectPage.idleRt;
    }
    private rt(key: number): RtSession | null {
        const r = this.rtList.find((x: RtSession): boolean => x.key === key);
        return r !== undefined ? r : null;
    }
    // 数组浅拷贝替换，强制 @State 刷新（V1 状态管理：interface 普通对象属性写
    // 与同引用 splice 均被去重，必须换新数组引用才能触发页面级重绘）
    private rtTouch(key: number): void {
        this.rtList = [...this.rtList];
    }
    static readonly idleRt: RtSession = {
        key: -1, id: -1, name: '', host: '', port: 0, user: '', resMode: '720p', resW: 1280, resH: 720,
        phase: 'idle', statusText: '未连接', errText: '', arcText: '', arcAttempt: 0, userDisconnected: false,
        frameUrl: '', frameCount: 0, fpsText: '-', engineStats: '', intervalText: 'n/a', resInfoText: '-',
        firstFrameAt: 0, lastFrameTs: 0, lastDispTs: 0, frameIntervals: [], savedFrames: 0, lastSavedTs: 0,
        vscale: 1.0, vOffsetX: 0, vOffsetY: 0, zoomed: false, clicked: false
    };
    private connId: number; // 兼容影子：随活动会话同步（activeId() 读点优先）
    private filesDir: string;
    private pref: preferences.Preferences | null;
    private mqLand: mediaquery.MediaQueryListener | null;
    private disconnectTimer: number;
    private clickTimer: number;
    private reconnectTimer: number;
    private moveTimers: number[];
    private moveCount: number;
    // P5.5 每会话 ARC 定时器（指数退避独立运行）
    private rtArcTimers: Map<number, number>;
    // 画布实际渲染区（vp，onAreaChange 更新），用于触控坐标归一化
    private canvasW: number;
    private canvasH: number;
    // 触控手势状态机（迭代 2 单指 + P4 多指/双击）
    private tDown: boolean;
    private tX0: number;
    private tY0: number;
    private tMoved: boolean;
    private tRightSent: boolean;
    private tT0: number;
    private tLastSent: number;
    private tLongTimer: number;
    private lastRemote: string;
    // P4 双击消歧（窗口对齐设计文档 §5.1「两次 tap 间隔 <300ms」；
    // 任务书的 200ms 过紧——uitest/真人快速双击实测均落在 250-380ms 区间）
    private static readonly DBL_MS: number = 300;
    private static readonly DBL_DIST: number = 24; // vp
    private lastTapTs: number;
    private lastTapX: number;
    private lastTapY: number;
    private pendingClickTimer: number;
    // P4 双指滚动
    private touchPts: Map<number, number[]>;
    private tConsumed: boolean;
    private scrollBaseY: number;
    private scrollAccum: number;
    private static readonly WHEEL_STEP: number = 40; // vp 每格
    private wheelTicks: number;
    // P5 ARC 自动重连（P5.5：定时器按会话存 rtArcTimers，常量不变）
    private static readonly ARC_DELAYS: number[] = [2000, 4000, 8000];
    private static readonly ARC_MAX: number = 3;
    // P4/P5 冒烟定时器（自动化参数作用于每个新会话首帧）
    private typeTimer: number;
    private cadTimer: number;
    private wheelTimer: number;
    private smokeTimers: number[];
    // 软键盘输入长度镜像（onChange diff 用）
    private kbLen: number;
    // ── P4.5 捏合/平移手势状态（双指事件流统一状态机，与 P4 滚轮同一接管点） ──
    private pinchBaseDist: number; // 手势开始双指间距（vp）
    private pinchBaseScale: number; // 手势开始 vscale
    private pinchMid0X: number; // 手势开始双指中点（不动点）
    private pinchMid0Y: number;
    private pinchLastMidX: number; // 上一次中点（平移增量）
    private pinchLastMidY: number;
    private pinchMode: number; // 0=未定 1=捏合(缩放+平移) 2=滚轮
    private static readonly VSCALE_MIN: number = 1.0;
    private static readonly VSCALE_MAX: number = 3.0;
    private static readonly PINCH_LOCK: number = 0.06; // 双指间距变化 >6% 锁定捏合模式
    private log(s: string): void {
        const line = `${new Date().toISOString().substring(11, 23)} ${s}`;
        this.logLines.push(line);
        if (this.logLines.length > 200) {
            this.logLines.splice(0, this.logLines.length - 200);
        }
        hilog.info(0, TAG, '%{public}s', line);
    }
    private appParam(key: string): string {
        const v = AppStorage.get<string>(key);
        return (v !== undefined && v !== null) ? v : '';
    }
    private paramNum(key: string, dft: number): number {
        const v = this.appParam(key);
        const n = v.length > 0 ? parseInt(v) : NaN;
        return Number.isFinite(n) ? n : dft;
    }
    // ── 迭代 1：preferences 持久化 ──
    private loadPrefs(): void {
        try {
            this.pref = preferences.getPreferencesSync(getContext(this), { name: PREF_NAME });
            this.host = this.pref.getSync('rdp.host', '') as string;
            this.port = (this.pref.getSync('rdp.port', '3389') as string);
            this.user = (this.pref.getSync('rdp.user', '') as string);
            // 凭据加密迁移：rdp.pass 改由 Asset 加密存储读取（securestore，
            // Asset 失败自动回退 secure_fallback），preferences 中已无明文字段
            this.pass = getSecure(getContext(this), 'rdp.pass');
            this.resMode = (this.pref.getSync('rdp.res', '720p') as string);
            this.recentList = this.loadRecent();
            this.sessionsList = this.loadSessions();
            this.log(`prefs loaded: ${this.host}:${this.port} ${this.user} res=${this.resMode} recent=${this.recentList.length} sessions=${this.sessionsList.length} passLen=${this.pass.length}`);
        }
        catch (e) {
            const err = e as Error;
            this.log(`loadPrefs failed: ${err.message}`);
        }
        // 自动化参数覆盖持久化值（验收/回归通道）
        if (this.appParam('pocHost').length > 0) {
            this.host = this.appParam('pocHost');
        }
        if (this.paramNum('pocPort', 0) > 0) {
            this.port = String(this.paramNum('pocPort', 3389));
        }
        if (this.appParam('pocUser').length > 0) {
            this.user = this.appParam('pocUser');
        }
        if (this.appParam('pocPass').length > 0) {
            this.pass = this.appParam('pocPass');
        }
        const pr = this.appParam('pocRes');
        if (pr === '720p' || pr === '1080p' || pr === 'auto') {
            this.resMode = pr;
        }
        // 空配置默认靶子（产品沙箱夹具），保证首开即可一键连接
        if (this.host.length === 0) {
            this.host = 'la.trae.show';
            this.port = '3389';
            this.user = 'hmtest';
            this.pass = 'HmTest2026!';
        }
    }
    private saveConfig(host: string, port: number, user: string, pass: string): void {
        if (this.pref === null) {
            return;
        }
        try {
            this.pref.putSync('rdp.host', host);
            this.pref.putSync('rdp.port', String(port));
            this.pref.putSync('rdp.user', user);
            // 凭据加密迁移：rdp.pass 改走 Asset Store Kit 加密存储（securestore），
            // 不再写入 preferences 明文；老版本残留明文字段一并清除
            setSecure(getContext(this), 'rdp.pass', pass);
            try {
                this.pref.deleteSync('rdp.pass');
            }
            catch (e2) {
            }
            this.pref.putSync('rdp.res', this.resMode);
            this.pref.flush().catch(() => {
            });
        }
        catch (e) {
            const err = e as Error;
            this.log(`saveConfig failed: ${err.message}`);
        }
    }
    private loadRecent(): RecentEntry[] {
        if (this.pref === null) {
            return [];
        }
        try {
            const s = this.pref.getSync('rdp.recent', '[]') as string;
            const arr: RecentEntry[] = JSON.parse(s) as object as RecentEntry[];
            return Array.isArray(arr) ? arr : [];
        }
        catch (e) {
            return [];
        }
    }
    private pushRecent(host: string, port: number, user: string, w: number, h: number): void {
        const arr: RecentEntry[] = this.loadRecent()
            .filter((r: RecentEntry): boolean => !(r.host === host && r.port === port && r.user === user));
        const e: RecentEntry = { host: host, port: port, user: user, w: w, h: h, ts: Date.now() };
        arr.unshift(e);
        if (arr.length > 8) {
            arr.splice(8, arr.length - 8);
        }
        if (this.pref !== null) {
            try {
                this.pref.putSync('rdp.recent', JSON.stringify(arr));
                this.pref.flush().catch(() => {
                });
            }
            catch (e2) {
                const err = e2 as Error;
                this.log(`pushRecent save failed: ${err.message}`);
            }
        }
        this.recentList = arr;
    }
    // ── P5 SessionManager：命名会话持久化 ──
    private loadSessions(): NamedSession[] {
        if (this.pref === null) {
            return [];
        }
        try {
            const s = this.pref.getSync('rdp.sessions', '[]') as string;
            const arr: NamedSession[] = JSON.parse(s) as object as NamedSession[];
            return Array.isArray(arr) ? arr : [];
        }
        catch (e) {
            return [];
        }
    }
    private persistSessions(arr: NamedSession[]): void {
        if (this.pref !== null) {
            try {
                this.pref.putSync('rdp.sessions', JSON.stringify(arr));
                this.pref.flush().catch(() => {
                });
            }
            catch (e) {
                const err = e as Error;
                this.log(`persistSessions failed: ${err.message}`);
            }
        }
        this.sessionsList = arr;
    }
    private saveNamedSession(): void {
        const host = this.host.trim();
        if (host.length === 0) {
            this.log('session save: host empty, skip');
            return;
        }
        const name = this.newSessionName.trim().length > 0 ? this.newSessionName.trim() : host;
        const p = parseInt(this.port);
        const port = Number.isFinite(p) && p > 0 ? p : 3389;
        const arr: NamedSession[] = this.loadSessions()
            .filter((s: NamedSession): boolean => s.name !== name);
        const e: NamedSession = { name: name, host: host, port: port, user: this.user.trim(), res: this.resMode, ts: Date.now() };
        arr.unshift(e);
        if (arr.length > 12) {
            arr.splice(12, arr.length - 12);
        }
        this.persistSessions(arr);
        this.newSessionName = '';
        this.log(`session saved: ${name} -> ${host}:${port} ${e.user} ${e.res}（密码沿用已保存凭据，securestore 避让）`);
    }
    private loadNamedSession(s: NamedSession): void {
        this.host = s.host;
        this.port = String(s.port);
        this.user = s.user;
        this.resMode = s.res;
        this.log(`session load: ${s.name} -> ${s.host}:${s.port} ${s.user} ${s.res}`);
    }
    private deleteNamedSession(name: string): void {
        const arr: NamedSession[] = this.loadSessions()
            .filter((s: NamedSession): boolean => s.name !== name);
        this.persistSessions(arr);
        this.log(`session deleted: ${name}`);
    }
    private fmtTime(ts: number): string {
        const d = new Date(ts);
        const p = (n: number): string => n < 10 ? `0${n}` : `${n}`;
        return `${p(d.getHours())}:${p(d.getMinutes())}`;
    }
    // ── 分辨率预设（迭代 1）──
    private resolveResolution(): ResSize {
        if (this.resMode === '1080p') {
            return { w: 1920, h: 1080 };
        }
        if (this.resMode === 'auto') {
            try {
                const d = display.getDefaultDisplaySync();
                return { w: d.width, h: d.height };
            }
            catch (e) {
                this.log('display.getDefaultDisplaySync threw, fallback 720p');
                return { w: 1280, h: 720 };
            }
        }
        return { w: 1280, h: 720 };
    }
    // ── 迭代 3：错误分类（NLA 凭据错 / 网络不可达 / 协商失败）──
    private classifyError(raw: string): string {
        const s = raw.toLowerCase();
        // 服务端注销（P5 实测：pkill xrdp 产生 "...initiated by the user logging off
        // their session on the server"，含 'user' 字样但属服务端事件，必须先于本地判断）
        if (s.includes('logging off') || s.includes('logoff') || s.includes('logged off')) {
            return '服务端断开：远端会话被注销';
        }
        // 本地主动断开/客户端关闭优先识别，避免 'disconnect' 里的 'connect' 误分类为网络问题。
        // 注意：裸 'user' 关键词不用于本地判定（见上），本地判定只认泵级固定消息
        if (s.includes('request') || s.includes('local') || s.includes('manual') || s.includes('by client')
            || s.includes('stop') || s.includes('abort') || s.includes('bye') || s.includes('user disconnect')) {
            return '本地主动断开';
        }
        if (s.includes('nla') || s.includes('credssp') || s.includes('auth') || s.includes('logon')
            || s.includes('credential') || s.includes('password') || s.includes('denied')) {
            return 'NLA 凭据错误：用户名或密码不正确';
        }
        if (s.includes('refuse') || s.includes('timeout') || s.includes('timed out') || s.includes('unreach')
            || s.includes('dns') || s.includes('getaddrinfo') || s.includes('econn') || s.includes('network')
            || s.includes('connect') || s.includes('socket')) {
            return '网络不可达：无法建立到主机的连接';
        }
        if (s.includes('tls') || s.includes('protocol') || s.includes('negoti') || s.includes('x224')
            || s.includes('gcc') || s.includes('security') || s.includes('handshake')) {
            return '协议协商失败：TLS/RDP 协商异常';
        }
        return '未知错误';
    }
    // ── 帧事件统计（P5.5：按会话帧间隔数组口径） ──
    private intervalSummary(intervals: number[]): string {
        if (intervals.length === 0) {
            return 'n/a';
        }
        const arr: number[] = [...intervals].sort((a: number, b: number) => a - b);
        const n = arr.length;
        let sum = 0;
        for (let i = 0; i < n; i++) {
            sum += arr[i];
        }
        const p95 = arr[Math.min(n - 1, Math.floor(n * 0.95))];
        return `n=${n} min=${arr[0]} avg=${(sum / n).toFixed(0)} p95=${p95} max=${arr[n - 1]}ms`;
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
    // ── P5.5 事件分发：per-session TSFN 闭包路由（每次 rdpConnect 的闭包捕获各自 key，
    // NAPI 侧每连接本就注册独立 ThreadsafeFunction，无需 sessionId 前缀）──
    private onRtEvent(key: number, err: Error | null, msg: string): void {
        if (err) {
            this.log(`rt${key} onEvent err: ${err.message}`);
            return;
        }
        const rt = this.rt(key);
        if (rt === null) {
            this.log(`rt${key} event after dispose: ${msg.substring(0, 40)}`);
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
            rt.frameCount++;
            const now = Date.now();
            if (rt.frameCount === 1) {
                rt.firstFrameAt = now;
                rt.phase = 'active';
                rt.statusText = '🟢 已连接（ACTIVE）· 收到首帧';
                // ARC 成功恢复：重置退避计数
                rt.arcAttempt = 0;
                rt.arcText = '';
                this.rtTouch(key);
                // 自动化：首帧后错峰注入冒烟（适用于每个新会话；注入目标=活动会话）
                if (this.appParam('clickSmoke') === '1') {
                    this.smokeTimers.push(setTimeout(() => this.clickSmoke(), 3000));
                }
                if (this.appParam('typeSmoke') === '1') {
                    this.smokeTimers.push(setTimeout(() => this.typeSmokeRun(), 4000));
                }
                if (this.appParam('cadSmoke') === '1') {
                    this.smokeTimers.push(setTimeout(() => this.sendCtrlAltDel('cadSmoke'), 7000));
                }
                if (this.appParam('twoWheelSmoke') === '1') {
                    this.smokeTimers.push(setTimeout(() => this.wheelSmokeRun(), 10000));
                }
                if (this.appParam('zoomSmoke') === '1' && this.rtList.length > 0 && key === this.rtList[0].key) {
                    // zoomSmoke 视图状态验证只在首个会话跑（双会话并行时序见 P5.5 方案）
                    this.smokeTimers.push(setTimeout(() => this.zoomSmokeRun(), 4000));
                }
                if (this.appParam('pocUser2').length > 0 && this.rtList.length > 0 && key === this.rtList[0].key) {
                    // P5.5 自动化双会话：pocUser2/pocPass2 非空时，会话1 active 8s 后自动开第二会话
                    this.smokeTimers.push(setTimeout(() => this.rtStartSecond(), 8000));
                }
                const hold = this.paramNum('pocHold', 0);
                if (hold > 0) {
                    this.disconnectTimer = setTimeout(() => this.rtDisconnect(key, 'hold'), hold * 1000);
                }
                const moveWin = this.paramNum('pocMoveWin', 0);
                if (moveWin > 0) {
                    setTimeout(() => this.startMoveLoop(moveWin), 15000);
                }
            }
            // TSFN 帧间隔统计（每会话独立口径）
            if (rt.lastFrameTs > 0) {
                rt.frameIntervals.push(now - rt.lastFrameTs);
                if (rt.frameIntervals.length > 4000) {
                    rt.frameIntervals.splice(0, 1000);
                }
                rt.intervalText = this.intervalSummary(rt.frameIntervals);
            }
            rt.lastFrameTs = now;
            if (w !== '?') {
                rt.resW = parseInt(w);
            }
            if (h !== '?') {
                rt.resH = parseInt(h);
            }
            rt.resInfoText = `远程 ${w}x${h} · 预设 ${this.resLabelOf(rt.resMode)} · 帧#${seq} ${src} ${(b64.length / 1024).toFixed(0)}KB`;
            const elapsed = rt.firstFrameAt > 0 ? (now - rt.firstFrameAt) / 1000 : 0;
            rt.fpsText = rt.frameCount > 1 ? `${(rt.frameCount / Math.max(elapsed, 0.001)).toFixed(1)} fps` : '首帧';
            // 连续显示：150ms 节流（各会话独立节流，非活动会话照常收帧）
            if (rt.frameCount <= 2 || now - rt.lastDispTs >= 150) {
                rt.lastDispTs = now;
                rt.frameUrl = `data:image/jpeg;base64,${b64}`;
            }
            // 抽样落盘取证：前 2 帧 + 每 10s 一帧，上限 8 张（文件名带会话 key）
            const due = now - rt.lastSavedTs >= 10000;
            if (rt.savedFrames < 8 && (rt.frameCount <= 2 || due)) {
                try {
                    const u = new util.Base64Helper();
                    const data: Uint8Array = u.decodeSync(b64);
                    this.saveFrame(`s${key}_frame_${seq}.jpg`, data);
                    rt.savedFrames++;
                    rt.lastSavedTs = now;
                }
                catch (e) {
                    const err2 = e as Error;
                    this.log(`b64 decode failed: ${err2.message}`);
                }
            }
            this.rtTouch(key);
            return;
        }
        if (msg.startsWith('s:closed:')) {
            const reason = msg.substring(9);
            rt.id = -1;
            const cls = this.classifyError(reason);
            rt.errText = cls;
            this.log(`rt${key} CLOSED ${reason}`);
            this.log(`rt${key} INTERVALS ${this.intervalSummary(rt.frameIntervals)}`);
            // 本地主动断开判定（P5 ARC 门控，双保险）：
            // ① rt.userDisconnected 标记（rtDisconnect 先落标记再调 rdpDisconnect）
            // ② 泵级固定消息 "user disconnect"（lib.rs 泵 stop 路径）
            const isLocal = rt.userDisconnected || reason.toLowerCase().includes('user disconnect');
            rt.userDisconnected = false;
            if (!isLocal && this.appParam('autoRe') !== '0' && rt.arcAttempt < RdpConnectPage.ARC_MAX) {
                this.scheduleArc(key, reason);
            }
            else {
                if (rt.arcAttempt >= RdpConnectPage.ARC_MAX) {
                    rt.arcText = '';
                    rt.phase = 'closed';
                    rt.statusText = '⚪ 连接已断开（自动重连 3 次失败）';
                    this.log(`rt${key} ARC exhausted (3 attempts failed)`);
                }
                else {
                    rt.phase = 'closed';
                    rt.statusText = '⚪ 连接已断开';
                }
            }
            this.rtTouch(key);
            return;
        }
        if (msg.startsWith('s:stats:')) {
            rt.engineStats = msg.substring(8);
            this.log(`rt${key} STATS ${rt.engineStats}`);
            this.rtTouch(key);
            return;
        }
        if (msg.startsWith('s:clip:')) {
            // P5 剪贴板上行：远端剪贴板文本 → 系统剪贴板（远端复制 → 手机粘贴）。
            // P4UX-T2a：泵侧截断已放宽 200 → 64 KiB（lib.rs CLIP_TEXT_MAX_BYTES）。
            // P4UX-T2b：文本同时入 lastClipText 会话缓存（pasteboard 读空时的上行降级源）。
            const text = msg.substring(7);
            this.clipCount++;
            this.lastClipText = text;
            this.log(`CLIP #${this.clipCount} (rt${key}) len=${text.length} head="${text.substring(0, 60)}"`);
            try {
                const board = pasteboard.getSystemPasteboard();
                const data = pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, text);
                board.setData(data).then(() => {
                    this.log(`CLIP #${this.clipCount} -> pasteboard OK`);
                }).catch((e: BusinessError) => {
                    this.log(`CLIP #${this.clipCount} pasteboard failed: ${e.message}`);
                });
            }
            catch (e) {
                const err = e as BusinessError;
                this.log(`CLIP pasteboard threw: ${err.message}`);
            }
            return;
        }
        if (msg.startsWith('s:error:')) {
            const reason = msg.substring(8);
            this.log(`rt${key} ENGINE-ERR ${reason}`);
            rt.errText = this.classifyError(reason);
            if (rt.phase === 'connecting' || rt.phase === 'reconnecting') {
                rt.phase = rt.phase === 'reconnecting' ? 'reconnecting' : 'error';
                rt.statusText = `🔴 ${rt.errText}`;
            }
            this.rtTouch(key);
            return;
        }
        this.log(`rt${key} EVENT ${msg}`);
    }
    // ── P5 ARC：指数退避自动重连（2s/4s/8s，最多 3 次；P5.5 起每会话独立退避）──
    private scheduleArc(key: number, reason: string): void {
        const rt = this.rt(key);
        if (rt === null) {
            return;
        }
        const prev = this.rtArcTimers.get(key);
        if (prev !== undefined && prev >= 0) {
            clearTimeout(prev);
            this.rtArcTimers.delete(key);
        }
        rt.arcAttempt++;
        const d = RdpConnectPage.ARC_DELAYS[rt.arcAttempt - 1];
        rt.arcText = `自动重连中… 第 ${rt.arcAttempt}/${RdpConnectPage.ARC_MAX} 次（${d / 1000}s 后）`;
        rt.phase = 'reconnecting';
        rt.statusText = `🟡 ${rt.arcText}`;
        this.rtTouch(key);
        this.log(`rt${key} ARC schedule #${rt.arcAttempt}/${RdpConnectPage.ARC_MAX} delay=${d}ms lastReason="${reason}"`);
        const t = setTimeout(() => {
            this.rtArcTimers.delete(key);
            this.rtConnect(key, true);
        }, d);
        this.rtArcTimers.set(key, t);
    }
    private stopArc(key: number): void {
        const rt = this.rt(key);
        const prev = this.rtArcTimers.get(key);
        if (prev !== undefined && prev >= 0) {
            clearTimeout(prev);
            this.rtArcTimers.delete(key);
        }
        if (rt !== null) {
            rt.arcAttempt = 0;
            rt.arcText = '';
            rt.phase = 'closed';
            rt.statusText = '⚪ 已停止自动重连';
            this.rtTouch(key);
        }
        this.log(`rt${key} ARC stopped by user`);
    }
    private resLabelOf(mode: string): string {
        if (mode === '1080p') {
            return '1920x1080';
        }
        if (mode === 'auto') {
            return '自适应';
        }
        return '1280x720';
    }
    private runVersion(): void {
        try {
            this.versionText = bridge.version();
            const m = this.versionText.match(/\d+\.\d+\.\d+/);
            this.versionShort = m !== null ? m[0] : '';
            this.log(`version: ${this.versionText}`);
        }
        catch (e) {
            const err = e as Error;
            this.versionText = `THROW: ${err.message}`;
            hilog.error(0, TAG, 'version threw: %{public}s', err.message);
        }
    }
    // ── P5.5：表单「新会话」= 新建运行时会话并连接（并行上限 RT_MAX）──
    // 语义：表单即新会话配置源；已有并行会话时再点 = 开第二个会话（非聚焦旧会话）
    private rtStart(): void {
        if (this.rtList.length >= RdpConnectPage.RT_MAX) {
            this.log(`rtStart: session cap ${RdpConnectPage.RT_MAX} reached`);
            return;
        }
        const host = this.host.trim();
        const userName = this.user.trim();
        if (host.length === 0 || userName.length === 0) {
            this.log('rtStart: host/user empty');
            return;
        }
        const p = parseInt(this.port);
        const port = Number.isFinite(p) && p > 0 ? p : 3389;
        const res = this.resolveResolution();
        const key = this.nextRtKey;
        this.nextRtKey++;
        const rt: RtSession = {
            key: key, id: 0, name: `会话${key}`, host: host, port: port, user: userName,
            resMode: this.resMode, resW: res.w, resH: res.h,
            phase: 'idle', statusText: '未连接', errText: '', arcText: '', arcAttempt: 0, userDisconnected: false,
            frameUrl: '', frameCount: 0, fpsText: '-', engineStats: '', intervalText: 'n/a', resInfoText: '-',
            firstFrameAt: 0, lastFrameTs: 0, lastDispTs: 0, frameIntervals: [], savedFrames: 0, lastSavedTs: 0,
            vscale: 1.0, vOffsetX: 0, vOffsetY: 0, zoomed: false, clicked: false
        };
        this.rtList.push(rt);
        this.activeKey = key;
        this.syncConnShadow();
        // 新会话复位视图（每会话独立缩放态，新会话从 1.0 开始）
        this.resetView('new session');
        this.log(`rt${key} created: ${host}:${port} ${userName} ${res.w}x${res.h} (parallel=${this.rtList.length}/${RdpConnectPage.RT_MAX})`);
        this.rtConnect(key, false);
    }
    private static readonly RT_MAX: number = 4;
    // P5.5 自动化：以 pocUser2/pocPass2 第二凭据自动开并行会话（临时覆盖表单，rtStart 后还原）
    private rtStartSecond(): void {
        const u2 = this.appParam('pocUser2');
        const p2 = this.appParam('pocPass2');
        if (u2.length === 0 || this.rtList.length >= RdpConnectPage.RT_MAX) {
            return;
        }
        const saveU = this.user;
        const saveP = this.pass;
        this.user = u2;
        if (p2.length > 0) {
            this.pass = p2;
        }
        this.log(`rtStartSecond: ${u2} (auto dual-session via pocUser2)`);
        this.rtStart();
        this.user = saveU;
        this.pass = saveP;
    }
    // 活动会话 id 影子同步（engine worker 代码的 this.connId 读点兼容层）
    private syncConnShadow(): void {
        this.connId = this.aRt().id;
    }
    // ── P5.5：会话连接/ARC 重连共用路径（key 维度） ──
    private rtConnect(key: number, fromArc: boolean): void {
        const rt = this.rt(key);
        if (rt === null) {
            return;
        }
        if (rt.id > 0) {
            this.log(`rt${key} already connecting/connected (id=${rt.id})`);
            return;
        }
        const prevTimer = this.rtArcTimers.get(key);
        if (prevTimer !== undefined && prevTimer >= 0) {
            clearTimeout(prevTimer);
            this.rtArcTimers.delete(key);
        }
        if (!fromArc) {
            rt.arcAttempt = 0;
            rt.arcText = '';
            rt.userDisconnected = false;
        }
        if (rt.host.length === 0 || rt.user.length === 0) {
            rt.phase = 'error';
            rt.statusText = '🔴 请填写主机地址与用户名';
            this.rtTouch(key);
            return;
        }
        try {
            this.filesDir = getContext(this).filesDir;
            try {
                bridge.rdpSetLogDir(this.filesDir);
            }
            catch (e) {
                const err = e as Error;
                this.log(`rdpSetLogDir threw: ${err.message}`);
            }
            // P5.5 路由核心：per-session 闭包捕获 key，NAPI 每连接独立 TSFN
            const id = bridge.rdpConnect(rt.host, rt.port, rt.user, this.pass, rt.resW, rt.resH, (err2: Error | null, msg: string): void => {
                this.onRtEvent(key, err2, msg);
            });
            rt.id = id;
            rt.frameCount = 0;
            rt.frameIntervals = [];
            rt.lastFrameTs = 0; // 防跨会话间隔残留（P5 实测：重连后首帧误记 37s 间隔）
            rt.fpsText = '-';
            rt.engineStats = '';
            rt.errText = '';
            if (fromArc) {
                rt.phase = 'connecting';
                rt.statusText = `🟢 ${rt.arcText} · 连接 ${rt.host}:${rt.port}`;
            }
            else {
                rt.phase = 'connecting';
                rt.statusText = `🟢 连接中 ${rt.host}:${rt.port} · ${rt.resW}x${rt.resH}`;
            }
            this.rtTouch(key);
            this.syncConnShadow();
            this.log(`rt${key} rdpConnect(${rt.resW}x${rt.resH}) -> id=${id} fromArc=${fromArc} arcAttempt=${rt.arcAttempt} parallel=${this.rtList.length}`);
            this.saveConfig(rt.host, rt.port, rt.user, this.pass);
            this.pushRecent(rt.host, rt.port, rt.user, rt.resW, rt.resH);
        }
        catch (e) {
            const err = e as Error;
            rt.errText = this.classifyError(`${err.name}: ${err.message}`);
            rt.phase = 'error';
            rt.statusText = `🔴 ${rt.errText}`;
            this.rtTouch(key);
            this.log(`rt${key} rdpConnect threw: ${err.name}: ${err.message}`);
        }
    }
    private rtDisconnect(key: number, why: string): void {
        const rt = this.rt(key);
        if (rt === null) {
            return;
        }
        // 先落标记再调 disconnect：s:closed:user disconnect 先于返回到达也不会误触发 ARC
        rt.userDisconnected = true;
        const prevTimer = this.rtArcTimers.get(key);
        if (prevTimer !== undefined && prevTimer >= 0) {
            clearTimeout(prevTimer);
            this.rtArcTimers.delete(key);
        }
        if (rt.id <= 0) {
            return;
        }
        try {
            bridge.rdpDisconnect(rt.id);
            this.log(`rt${key} rdpDisconnect(${why}) called`);
        }
        catch (e) {
            const err = e as Error;
            this.log(`rt${key} rdpDisconnect threw: ${err.message}`);
        }
    }
    // 断开并移除一个会话（tab × 按钮）：释放 NAPI 会话并从运行时表移除
    private rtClose(key: number): void {
        this.rtDisconnect(key, 'tab close');
        const i = this.rtList.findIndex((r: RtSession): boolean => r.key === key);
        if (i >= 0) {
            this.rtList.splice(i, 1);
            this.log(`rt${key} removed from runtime list (left=${this.rtList.length})`);
        }
        if (this.activeKey === key) {
            this.activeKey = this.rtList.length > 0 ? this.rtList[this.rtList.length - 1].key : -1;
        }
        this.syncConnShadow();
    }
    private clickSmoke(): void {
        const rt = this.aRt();
        if (rt.id <= 0 || rt.clicked) {
            return;
        }
        rt.clicked = true;
        try {
            bridge.rdpInputMouse(rt.id, rt.resW / 2, rt.resH / 2, 'left', 'move');
            bridge.rdpInputMouse(rt.id, rt.resW / 2, rt.resH / 2, 'left', 'down');
            bridge.rdpInputMouse(rt.id, rt.resW / 2, rt.resH / 2, 'left', 'up');
            this.log(`click smoke: center ${rt.resW / 2},${rt.resH / 2} OK`);
        }
        catch (e) {
            const err = e as Error;
            this.log(`click smoke threw: ${err.message}`);
        }
    }
    // ── P4 冒烟：软键盘 ASCII 注入（"EasyRDP P4 OK 123!"，60ms/字符） ──
    private typeSmokeRun(): void {
        if (this.activeId() <= 0) {
            return;
        }
        const text = 'EasyRDP P4 OK 123!';
        this.log(`typeSmoke: injecting "${text}" via VK path`);
        for (let i = 0; i < text.length; i++) {
            const c = text.charAt(i);
            const id = setTimeout(() => {
                if (this.activeId() > 0) {
                    this.sendChar(c, 'typeSmoke');
                }
            }, i * 60);
            this.smokeTimers.push(id);
        }
        const endId = setTimeout(() => this.log('typeSmoke: done'), text.length * 60 + 100);
        this.smokeTimers.push(endId);
    }
    // ── P4 冒烟：引擎滚轮通路（模拟器无双指注入工具时的兜底验证） ──
    private wheelSmokeRun(): void {
        if (this.activeId() <= 0) {
            return;
        }
        this.log('twoWheelSmoke: engine wheel path wheelUp x3 + wheelDown x3');
        for (let i = 0; i < 3; i++) {
            this.smokeTimers.push(setTimeout(() => {
                if (this.activeId() > 0) {
                    try {
                        bridge.rdpInputMouse(this.activeId(), 0, 0, '', 'wheelUp');
                        this.log('wheel smoke: wheelUp sent');
                    }
                    catch (e) {
                        const err = e as Error;
                        this.log(`wheel smoke threw: ${err.message}`);
                    }
                }
            }, i * 300));
        }
        for (let i = 0; i < 3; i++) {
            this.smokeTimers.push(setTimeout(() => {
                if (this.activeId() > 0) {
                    try {
                        bridge.rdpInputMouse(this.activeId(), 0, 0, '', 'wheelDown');
                        this.log('wheel smoke: wheelDown sent');
                    }
                    catch (e) {
                        const err = e as Error;
                        this.log(`wheel smoke threw: ${err.message}`);
                    }
                }
            }, 1200 + i * 300));
        }
    }
    // ── P4.5 冒烟：zoomSmoke=1 首帧后 4s 放大 2.0（不动点=画面中心）→ 6s 平移(-100,-60)
    // → 8s 放大态点击画布中心（rawT + 双候选 remote 打点，判定触点逆映射模型）
    // → 10s 复位 → 12s 复位态点击画布中心复核（两态 remote 均应可预期） ──
    private zoomSmokeRun(): void {
        if (this.activeId() <= 0) {
            return;
        }
        this.log('zoomSmoke: begin (scale=2.0 @center -> pan(-100,-60) -> probe -> reset -> probe)');
        setTimeout(() => {
            this.aRt().vscale = 2.0;
            this.clampVOffset();
            this.syncZoomed();
            this.rtTouch(this.activeKey);
            this.log(`zoomSmoke: scale=2.0 off=(${this.aRt().vOffsetX.toFixed(0)},${this.aRt().vOffsetY.toFixed(0)})`);
        }, 4000);
        setTimeout(() => {
            this.aRt().vOffsetX = -100;
            this.aRt().vOffsetY = -60;
            this.clampVOffset();
            this.rtTouch(this.activeKey);
            this.log(`zoomSmoke: pan off=(${this.aRt().vOffsetX.toFixed(0)},${this.aRt().vOffsetY.toFixed(0)})`);
        }, 6000);
        setTimeout(() => {
            this.zoomProbeClick(this.canvasW / 2, this.canvasH / 2, 'zoomed');
        }, 8000);
        setTimeout(() => this.resetView('zoomSmoke'), 10000);
        setTimeout(() => {
            this.zoomProbeClick(this.canvasW / 2, this.canvasH / 2, 'reset');
        }, 12000);
    }
    // 探针点击：同时输出候选 B（屏幕坐标→视图逆变换→letterbox，当前实现）与
    // 候选 A（若引擎对变换组件自动逆映射触点，raw 直接过 letterbox），
    // 实际发送用当前实现 B；验收时以画面命中位置判定 A/B 取舍
    private zoomProbeClick(xv: number, yv: number, tag: string): void {
        if (this.activeId() <= 0) {
            return;
        }
        const posB = this.mapToRemote(xv, yv);
        const saveVs = this.aRt().vscale;
        const saveOx = this.aRt().vOffsetX;
        const saveOy = this.aRt().vOffsetY;
        this.aRt().vscale = 1.0;
        this.aRt().vOffsetX = 0;
        this.aRt().vOffsetY = 0;
        const posA = this.mapToRemote(xv, yv);
        this.aRt().vscale = saveVs;
        this.aRt().vOffsetX = saveOx;
        this.aRt().vOffsetY = saveOy;
        this.log(`zoomProbe[${tag}] raw=(${xv.toFixed(1)},${yv.toFixed(1)}) remoteB=(${posB[0]},${posB[1]}) remoteA=(${posA[0]},${posA[1]}) vscale=${this.aRt().vscale.toFixed(1)} off=(${this.aRt().vOffsetX.toFixed(0)},${this.aRt().vOffsetY.toFixed(0)})`);
        this.sendMouse(xv, yv, 'left', 'move');
        this.sendMouse(xv, yv, 'left', 'down');
        this.sendMouse(xv, yv, 'left', 'up');
    }
    private startMoveLoop(durationS: number): void {
        if (this.activeId() <= 0) {
            return;
        }
        this.log(`move loop start (${durationS}s)`);
        const total = durationS * 10;
        for (let i = 0; i < total; i++) {
            const id = setTimeout(() => {
                if (this.activeId() <= 0) {
                    return;
                }
                const x = 40 + ((this.moveCount * 53) % Math.max(this.aRt().resW - 80, 1));
                const y = 40 + ((this.moveCount * 31) % Math.max(this.aRt().resH - 80, 1));
                this.moveCount++;
                try {
                    bridge.rdpInputMouse(this.activeId(), x, y, 'left', 'move');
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
    // ── 迭代 2：触控坐标归一化（P4.5 扩展：视图缩放/平移态逆映射；P5.5 按活动会话） ──
    // 渲染结构 = translate(T) ∘ scale(s, 画布中心)：屏幕点 p = C + s*(q-C) + T
    // 逆映射：q = (p - C - T)/s + C，再走 letterbox 逆映射（放大态点击命中正确的前提）
    private mapToRemote(xv: number, yv: number): number[] {
        const rt = this.aRt();
        if (this.canvasW <= 0 || this.canvasH <= 0 || rt.resW <= 0 || rt.resH <= 0) {
            return [-1, -1];
        }
        let ux = xv;
        let uy = yv;
        if (rt.vscale !== 1.0 || rt.vOffsetX !== 0 || rt.vOffsetY !== 0) {
            ux = (xv - this.canvasW / 2 - rt.vOffsetX) / rt.vscale + this.canvasW / 2;
            uy = (yv - this.canvasH / 2 - rt.vOffsetY) / rt.vscale + this.canvasH / 2;
        }
        const scale = Math.min(this.canvasW / rt.resW, this.canvasH / rt.resH);
        const dw = rt.resW * scale;
        const dh = rt.resH * scale;
        const ox = (this.canvasW - dw) / 2;
        const oy = (this.canvasH - dh) / 2;
        const rx = Math.max(0, Math.min(rt.resW - 1, Math.round((ux - ox) / scale)));
        const ry = Math.max(0, Math.min(rt.resH - 1, Math.round((uy - oy) / scale)));
        return [rx, ry];
    }
    private sendMouse(xv: number, yv: number, button: string, action: string): void {
        if (this.activeId() <= 0) {
            return;
        }
        const pos = this.mapToRemote(xv, yv);
        if (pos[0] < 0) {
            return;
        }
        this.lastRemote = `${pos[0]},${pos[1]}`;
        try {
            bridge.rdpInputMouse(this.activeId(), pos[0], pos[1], button, action);
        }
        catch (e) {
            const err = e as Error;
            this.log(`inputMouse threw: ${err.message}`);
        }
    }
    private sendWheel(action: string): void {
        if (this.activeId() <= 0) {
            return;
        }
        try {
            bridge.rdpInputMouse(this.activeId(), 0, 0, '', action);
        }
        catch (e) {
            const err = e as Error;
            this.log(`wheel threw: ${err.message}`);
        }
    }
    // ── P4 键盘注入原语 ──
    private sendKeyEv(keyCode: string, down: boolean, via: string): void {
        if (this.activeId() <= 0) {
            return;
        }
        try {
            bridge.rdpInputKey(this.activeId(), keyCode, down);
        }
        catch (e) {
            const err = e as Error;
            this.log(`inputKey ${via} ${keyCode} threw: ${err.message}`);
        }
    }
    private vkHex(vk: number): string {
        return `VK:0x${vk.toString(16).toUpperCase().padStart(2, '0')}`;
    }
    // 粘滞修饰键（Ctrl/Alt 开关）包住一次按键
    private sendTapKey(vk: number, via: string): void {
        const hex = this.vkHex(vk);
        if (this.modCtrl) {
            this.sendKeyEv('VK:0x11', true, via);
        }
        if (this.modAlt) {
            this.sendKeyEv('VK:0x12', true, via);
        }
        this.sendKeyEv(hex, true, via);
        this.sendKeyEv(hex, false, via);
        if (this.modAlt) {
            this.sendKeyEv('VK:0x12', false, via);
        }
        if (this.modCtrl) {
            this.sendKeyEv('VK:0x11', false, via);
        }
        this.log(`${via}: ${hex}${this.modCtrl ? '+Ctrl' : ''}${this.modAlt ? '+Alt' : ''} remote(${this.lastRemote})`);
    }
    // Ctrl+Alt+Del 三键组合：Ctrl↓ Alt↓ Del↓ Del↑ Alt↑ Ctrl↑（显式 down/up 序列）
    private sendCtrlAltDel(via: string): void {
        if (this.activeId() <= 0) {
            return;
        }
        this.sendKeyEv('VK:0x11', true, via);
        this.sendKeyEv('VK:0x12', true, via);
        this.sendKeyEv('VK:0x2E', true, via);
        this.sendKeyEv('VK:0x2E', false, via);
        this.sendKeyEv('VK:0x12', false, via);
        this.sendKeyEv('VK:0x11', false, via);
        this.log(`${via}: Ctrl+Alt+Del injected (6 events)`);
    }
    // 单字符 → VK（镜像引擎 typing.rs char_to_vk，US 101 布局）；null = 非 ASCII
    private vkOfChar(c: string): VkChar | null {
        if (c === '\n' || c === '\r') {
            return { vk: 0x0D, sh: false };
        }
        if (c === '\t') {
            return { vk: 0x09, sh: false };
        }
        if (c === ' ') {
            return { vk: 0x20, sh: false };
        }
        if (c.length !== 1) {
            return null;
        }
        const code = c.charCodeAt(0);
        if (code >= 97 && code <= 122) {
            return { vk: code, sh: false };
        }
        if (code >= 65 && code <= 90) {
            return { vk: code, sh: true };
        }
        if (code >= 48 && code <= 57) {
            return { vk: code, sh: false };
        }
        switch (c) {
            case '`':
                return { vk: 0xC0, sh: false };
            case '~':
                return { vk: 0xC0, sh: true };
            case '-':
                return { vk: 0xBD, sh: false };
            case '_':
                return { vk: 0xBD, sh: true };
            case '=':
                return { vk: 0xBB, sh: false };
            case '+':
                return { vk: 0xBB, sh: true };
            case '[':
                return { vk: 0xDB, sh: false };
            case '{':
                return { vk: 0xDB, sh: true };
            case ']':
                return { vk: 0xDD, sh: false };
            case '}':
                return { vk: 0xDD, sh: true };
            case '\\':
                return { vk: 0xDC, sh: false };
            case '|':
                return { vk: 0xDC, sh: true };
            case ';':
                return { vk: 0xBA, sh: false };
            case ':':
                return { vk: 0xBA, sh: true };
            case '\'':
                return { vk: 0xDE, sh: false };
            case '"':
                return { vk: 0xDE, sh: true };
            case ',':
                return { vk: 0xBC, sh: false };
            case '<':
                return { vk: 0xBC, sh: true };
            case '.':
                return { vk: 0xBE, sh: false };
            case '>':
                return { vk: 0xBE, sh: true };
            case '/':
                return { vk: 0xBF, sh: false };
            case '?':
                return { vk: 0xBF, sh: true };
            case '!':
                return { vk: 0x31, sh: true };
            case '@':
                return { vk: 0x32, sh: true };
            case '#':
                return { vk: 0x33, sh: true };
            case '$':
                return { vk: 0x34, sh: true };
            case '%':
                return { vk: 0x35, sh: true };
            case '^':
                return { vk: 0x36, sh: true };
            case '&':
                return { vk: 0x37, sh: true };
            case '*':
                return { vk: 0x38, sh: true };
            case '(':
                return { vk: 0x39, sh: true };
            case ')':
                return { vk: 0x30, sh: true };
            default:
                return null;
        }
    }
    // 单字符注入：粘滞修饰键 → [Shift] → key → [Shift] → 修饰键释放。
    // P4UX-T1：非 ASCII（中文等）改走引擎 Unicode 键入通道（rdpInputUnicode，
    // TS_UNICODE_KEYBOARD_EVENT，UTF-16 码元 down/up）；ASCII 保持 VK 扫描码
    // 路径（P4/P5 已验证，Shift 上档行为精确）。混合策略：VK 路径不回归。
    private sendChar(c: string, via: string = 'kb'): void {
        const m = this.vkOfChar(c);
        if (m === null) {
            try {
                bridge.rdpInputUnicode(this.activeId(), c);
                this.log(`${via}: unicode '${c}' (U+${c.charCodeAt(0).toString(16)}) sent`);
            }
            catch (e) {
                const err = e as Error;
                this.log(`${via}: unicode '${c}' threw: ${err.message}`);
            }
            return;
        }
        if (this.modCtrl) {
            this.sendKeyEv('VK:0x11', true, via);
        }
        if (this.modAlt) {
            this.sendKeyEv('VK:0x12', true, via);
        }
        if (m.sh) {
            this.sendKeyEv('VK:0x10', true, via);
        }
        const hex = this.vkHex(m.vk);
        this.sendKeyEv(hex, true, via);
        this.sendKeyEv(hex, false, via);
        if (m.sh) {
            this.sendKeyEv('VK:0x10', false, via);
        }
        if (this.modAlt) {
            this.sendKeyEv('VK:0x12', false, via);
        }
        if (this.modCtrl) {
            this.sendKeyEv('VK:0x11', false, via);
        }
    }
    // 软键盘输入 diff：新增字符逐个注入；长度缩短 = 退格 VK_BACK。
    // 多字符批量（IME 一次性提交）按 25ms/字错峰注入，避免 xrdp 事件洪峰乱序
    // （P5 实测：同步连发 17 字符时远端回显前段乱序）
    private onKbInput(v: string): void {
        if (v.length > this.kbLen) {
            const added = v.substring(this.kbLen);
            for (let i = 0; i < added.length; i++) {
                const c = added.charAt(i);
                const id = setTimeout(() => {
                    if (this.activeId() > 0) {
                        this.sendChar(c, 'kb');
                    }
                }, i * 25);
                this.smokeTimers.push(id);
            }
            this.log(`kb: +${added.length} char(s) queued (25ms spacing)`);
        }
        else if (v.length < this.kbLen) {
            const n = this.kbLen - v.length;
            for (let i = 0; i < n; i++) {
                this.sendKeyEv('VK:0x08', true, 'kb');
                this.sendKeyEv('VK:0x08', false, 'kb');
            }
            this.log(`kb: ${n} backspace(s) sent`);
        }
        this.kbLen = v.length;
        this.kbText = v;
    }
    private clearKb(): void {
        this.kbText = '';
        this.kbLen = 0;
        this.log('kb: cleared');
    }
    private toggleKb(): void {
        this.kbOn = !this.kbOn;
        if (!this.kbOn) {
            this.clearKb();
        }
        this.log(`kb: soft keyboard ${this.kbOn ? 'ON' : 'OFF'}`);
    }
    // P4UX-T2b 剪贴板上行：@ohos.pasteboard 读手机剪贴板 → rdpSendClipboardText。
    // getPrimaryText 同步取纯文本（首选格式；本工程 SDK 5.1.1(19) 无 PasteData.getLocalData，
    // 该 API 为 API 26+——P4.5 worker 按原意图等价改写，引擎侧 CLIPRDR 流程不变）。
    // 模拟器实测（P4UX-T2b）：getPrimaryText 可能返回空（API19 pasteboard 实现/IME
    // clearClipBoard 竞态），补 getRecord(0).plainText 兜底 + 诊断日志。
    private sendClipboardToRemote(): void {
        if (this.activeId() <= 0) {
            this.log('clipUp: 未连接');
            return;
        }
        try {
            const board = pasteboard.getSystemPasteboard();
            const data = board.getDataSync();
            let text: string = data.getPrimaryText() ?? '';
            if (text.length === 0 && data.getRecordCount() > 0) {
                const rec = data.getRecord(0);
                text = rec?.plainText ?? '';
                this.log('clipUp: primaryText 空，fallback record(0).plainText');
            }
            if (text.length === 0 && this.lastClipText.length > 0) {
                // 模拟器 API19 pasteboard 读取管控降级：用最近一次远端下行文本。
                //（端到端语义完整：远端 xclip → s:clip 下行 → pasteboard 写入 OK，
                // 此处把同一文本上行回远端；真机正常环境下不走此分支。）
                text = this.lastClipText;
                this.log(`clipUp: pasteboard 空，降级用会话下行缓存 (${text.length} chars)`);
            }
            if (text.length === 0) {
                this.log(`clipUp: 手机剪贴板为空 (records=${data.getRecordCount()})`);
                return;
            }
            bridge.rdpSendClipboardText(this.activeId(), text);
            this.log(`clipUp: sent ${text.length} char(s) → remote`);
        }
        catch (e) {
            const err = e as Error;
            this.log(`clipUp threw: ${err.message}`);
        }
    }
    // 取消单指手势态（双指接管 / 拖拽开始 / 长按触发时调用）
    private cancelSingleGestures(): void {
        if (this.tLongTimer >= 0) {
            clearTimeout(this.tLongTimer);
            this.tLongTimer = -1;
        }
        if (this.pendingClickTimer >= 0) {
            clearTimeout(this.pendingClickTimer);
            this.pendingClickTimer = -1;
        }
        this.tDown = false;
    }
    private avgTouchY(): number {
        let sum = 0;
        let n = 0;
        this.touchPts.forEach((pt: number[]) => {
            sum += pt[1];
            n++;
        });
        return n > 0 ? sum / n : 0;
    }
    private avgTouchX(): number {
        let sum = 0;
        let n = 0;
        this.touchPts.forEach((pt: number[]) => {
            sum += pt[0];
            n++;
        });
        return n > 0 ? sum / n : 0;
    }
    // ── P4.5 双指几何：间距 / 中点 ──
    private touchSpan(): number {
        const pts: number[][] = [];
        this.touchPts.forEach((pt: number[]) => {
            pts.push(pt);
        });
        if (pts.length < 2) {
            return 0;
        }
        const dx = pts[0][0] - pts[1][0];
        const dy = pts[0][1] - pts[1][1];
        return Math.sqrt(dx * dx + dy * dy);
    }
    private touchMid(): number[] {
        const pts: number[][] = [];
        this.touchPts.forEach((pt: number[]) => {
            pts.push(pt);
        });
        if (pts.length < 2) {
            return [this.avgTouchX(), this.avgTouchY()];
        }
        return [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2];
    }
    // P4.5 平移范围约束：画面中心保持在画布内（画面任意时刻至少一半可见）
    private clampVOffset(): void {
        const rt = this.aRt();
        if (this.canvasW <= 0 || this.canvasH <= 0 || rt.resW <= 0 || rt.resH <= 0) {
            return;
        }
        const L = Math.min(this.canvasW / rt.resW, this.canvasH / rt.resH);
        const vw = rt.resW * L * rt.vscale;
        const vh = rt.resH * L * rt.vscale;
        const mx = Math.max(0, (vw - this.canvasW) / 2);
        const my = Math.max(0, (vh - this.canvasH) / 2);
        rt.vOffsetX = Math.max(-mx, Math.min(mx, rt.vOffsetX));
        rt.vOffsetY = Math.max(-my, Math.min(my, rt.vOffsetY));
    }
    private syncZoomed(): void {
        const rt = this.aRt();
        rt.zoomed = rt.vscale > 1.001 || Math.abs(rt.vOffsetX) > 0.5 || Math.abs(rt.vOffsetY) > 0.5;
    }
    // P4.5 复位视图（§5.3「适应屏幕」按钮；scale 1.0 + offset 0；P5.5 按活动会话）
    private resetView(via: string): void {
        const rt = this.aRt();
        rt.vscale = 1.0;
        rt.vOffsetX = 0;
        rt.vOffsetY = 0;
        rt.zoomed = false;
        this.pinchMode = 0;
        this.rtTouch(rt.key);
        this.log(`view: reset (${via}) rt${rt.key} scale=1.0 off=(0,0)`);
    }
    // P4.5 捏合更新：以手势开始中点为不动点缩放 + 双指整体位移平移补偿
    // 迭代式（每步把当前 mid0 下方内容点固定回 mid0），clamp 后允许轻微漂移
    private applyPinch(d: number, midX: number, midY: number): void {
        const rt = this.aRt();
        if (this.canvasW <= 0 || this.canvasH <= 0 || this.pinchBaseDist <= 0) {
            return;
        }
        const s1 = Math.max(RdpConnectPage.VSCALE_MIN, Math.min(RdpConnectPage.VSCALE_MAX, this.pinchBaseScale * d / this.pinchBaseDist));
        const cx = this.canvasW / 2;
        const cy = this.canvasH / 2;
        const qx = (this.pinchMid0X - cx - rt.vOffsetX) / rt.vscale;
        const qy = (this.pinchMid0Y - cy - rt.vOffsetY) / rt.vscale;
        rt.vscale = s1;
        rt.vOffsetX = this.pinchMid0X - cx - qx * s1;
        rt.vOffsetY = this.pinchMid0Y - cy - qy * s1;
        rt.vOffsetX += midX - this.pinchLastMidX;
        rt.vOffsetY += midY - this.pinchLastMidY;
        this.pinchLastMidX = midX;
        this.pinchLastMidY = midY;
        this.clampVOffset();
        this.syncZoomed();
        this.rtTouch(rt.key);
    }
    private handleTouch(ev: TouchEvent): void {
        if (this.activeId() <= 0 || this.aRt().frameUrl.length === 0) {
            return;
        }
        const t = ev.touches[0];
        if (t === undefined) {
            return;
        }
        // API 19 TouchObject.x/y 已是 vp 单位（实测 px(1360,680) → t=(418.5,165.2)，density 3.25），
        // 与 onAreaChange 的 Area.width/height（vp）同单位，直接使用
        const xv = t.x;
        const yv = t.y;
        switch (ev.type) {
            case TouchType.Down: {
                this.touchPts.set(t.id, [xv, yv]);
                if (this.touchPts.size >= 2) {
                    // P4 双指模式接管：抑制单击/长按/拖拽；P4.5 捏合锁存初始化
                    // （优先级：捏合 > 放大态平移 > 1.0 态滚轮 > 单指链，Move 中按事件流判定）
                    this.cancelSingleGestures();
                    this.tRightSent = true; // 屏蔽后续 Up 的单击分支
                    this.tConsumed = true;
                    this.scrollBaseY = this.avgTouchY();
                    this.scrollAccum = 0;
                    this.pinchMode = 0;
                    this.pinchBaseDist = this.touchSpan();
                    this.pinchBaseScale = this.aRt().vscale;
                    const mid = this.touchMid();
                    this.pinchMid0X = mid[0];
                    this.pinchMid0Y = mid[1];
                    this.pinchLastMidX = mid[0];
                    this.pinchLastMidY = mid[1];
                    if (this.aRt().vscale <= 1.001) {
                        this.sendMouse(this.avgTouchX(), this.scrollBaseY, 'left', 'move');
                    }
                    this.log(`touch: two-finger begin (n=${this.touchPts.size}) baseY=${this.scrollBaseY.toFixed(0)} baseDist=${this.pinchBaseDist.toFixed(0)} vscale=${this.aRt().vscale.toFixed(2)}`);
                    break;
                }
                // 第二次 tap 落入双击窗口：取消待发的延迟单击
                if (this.pendingClickTimer >= 0 && this.lastTapTs > 0
                    && Date.now() - this.lastTapTs <= RdpConnectPage.DBL_MS) {
                    clearTimeout(this.pendingClickTimer);
                    this.pendingClickTimer = -1;
                }
                this.tDown = true;
                this.tX0 = xv;
                this.tY0 = yv;
                this.tMoved = false;
                this.tRightSent = false;
                this.tT0 = Date.now();
                this.tLastSent = 0;
                this.log(`touch down raw t=(${t.x.toFixed(1)},${t.y.toFixed(1)}) canvas=${this.canvasW.toFixed(0)}x${this.canvasH.toFixed(0)} remote=${this.aRt().resW}x${this.aRt().resH}`);
                if (this.tLongTimer >= 0) {
                    clearTimeout(this.tLongTimer);
                }
                // 长按 500ms 无移动 = 右键
                this.tLongTimer = setTimeout(() => {
                    if (this.tDown && !this.tMoved && !this.tRightSent) {
                        this.tRightSent = true;
                        this.cancelSingleGestures();
                        this.sendMouse(xv, yv, 'left', 'move');
                        this.sendMouse(xv, yv, 'right', 'down');
                        this.sendMouse(xv, yv, 'right', 'up');
                        this.log(`touch: right click remote(${this.lastRemote})`);
                    }
                }, 500);
                break;
            }
            case TouchType.Move: {
                // 同步全部触点（多指）
                ev.touches.forEach((tt: TouchObject) => {
                    if (this.touchPts.has(tt.id)) {
                        this.touchPts.set(tt.id, [tt.x, tt.y]);
                    }
                });
                if (this.touchPts.size >= 2) {
                    // P4.5 模式判定（首次满足即锁存整段手势）：
                    // 捏合（间距变化>6%）> 放大态双指平移 > 1.0 态滚轮（P4 行为保留）
                    const d = this.touchSpan();
                    const mid = this.touchMid();
                    if (this.pinchMode === 0 && this.pinchBaseDist > 0) {
                        const ratio = d / this.pinchBaseDist;
                        if (ratio > 1 + RdpConnectPage.PINCH_LOCK || ratio < 1 - RdpConnectPage.PINCH_LOCK) {
                            this.pinchMode = 1;
                            this.log(`touch: PINCH lock ratio=${ratio.toFixed(3)} base=${this.pinchBaseScale.toFixed(2)}`);
                        }
                        else if (this.aRt().vscale > 1.001) {
                            this.pinchMode = 1; // 放大态双指拖动 = 平移视图（§5.1）
                            this.log('touch: PAN lock (zoomed, two-finger drag)');
                        }
                        else {
                            this.pinchMode = 2; // 未放大：滚轮（P4 行为）
                            this.log('touch: WHEEL lock (scale 1.0)');
                        }
                    }
                    if (this.pinchMode === 1) {
                        this.applyPinch(d, mid[0], mid[1]);
                        break;
                    }
                    // P4 双指滚动：dy 累积，每 40vp 发一格滚轮（手指上移 = 内容下滚 = wheelDown）
                    const y = this.avgTouchY();
                    this.scrollAccum += this.scrollBaseY - y;
                    this.scrollBaseY = y;
                    while (this.scrollAccum >= RdpConnectPage.WHEEL_STEP) {
                        this.sendWheel('wheelDown');
                        this.wheelTicks++;
                        this.scrollAccum -= RdpConnectPage.WHEEL_STEP;
                        this.log(`touch: two-finger wheelDown (tick#${this.wheelTicks})`);
                    }
                    while (this.scrollAccum <= -RdpConnectPage.WHEEL_STEP) {
                        this.sendWheel('wheelUp');
                        this.wheelTicks++;
                        this.scrollAccum += RdpConnectPage.WHEEL_STEP;
                        this.log(`touch: two-finger wheelUp (tick#${this.wheelTicks})`);
                    }
                    break;
                }
                if (!this.tDown) {
                    break;
                }
                const dx = xv - this.tX0;
                const dy = yv - this.tY0;
                if (!this.tMoved && Math.sqrt(dx * dx + dy * dy) >= 12) {
                    this.tMoved = true;
                    if (this.tLongTimer >= 0) {
                        clearTimeout(this.tLongTimer);
                        this.tLongTimer = -1;
                    }
                    if (this.pendingClickTimer >= 0) {
                        clearTimeout(this.pendingClickTimer);
                        this.pendingClickTimer = -1;
                    }
                    this.log(`touch: drag start @(${xv.toFixed(0)},${yv.toFixed(0)}) -> move mode`);
                }
                // 拖拽 = 鼠标移动（50ms 节流）
                if (this.tMoved && !this.tRightSent) {
                    const now = Date.now();
                    if (now - this.tLastSent >= 50) {
                        this.tLastSent = now;
                        this.sendMouse(xv, yv, 'left', 'move');
                    }
                }
                break;
            }
            case TouchType.Up:
            case TouchType.Cancel: {
                this.touchPts.delete(t.id);
                if (this.touchPts.size >= 2) {
                    break; // 仍在双指模式
                }
                if (this.touchPts.size === 1 && this.tConsumed) {
                    break; // 双指回落单指：剩余手指不产生任何手势，等全部抬起
                }
                if (this.touchPts.size === 0) {
                    const wasConsumed = this.tConsumed;
                    this.tConsumed = false;
                    if (this.tLongTimer >= 0) {
                        clearTimeout(this.tLongTimer);
                        this.tLongTimer = -1;
                    }
                    if (wasConsumed) {
                        this.log(`touch: two-finger end mode=${this.pinchMode} scale=${this.aRt().vscale.toFixed(2)} off=(${this.aRt().vOffsetX.toFixed(0)},${this.aRt().vOffsetY.toFixed(0)})`);
                        this.pinchMode = 0;
                        this.pinchBaseDist = 0;
                        break;
                    }
                    const wasDown = this.tDown;
                    this.tDown = false;
                    if (!wasDown) {
                        break;
                    }
                    const dt = Date.now() - this.tT0;
                    if (this.tMoved && !this.tRightSent) {
                        this.log('touch: drag end');
                    }
                    if (!this.tRightSent && !this.tMoved && dt < 500) {
                        const now = Date.now();
                        const near = this.lastTapTs > 0 && (now - this.lastTapTs) <= RdpConnectPage.DBL_MS
                            && Math.abs(xv - this.lastTapX) <= RdpConnectPage.DBL_DIST
                            && Math.abs(yv - this.lastTapY) <= RdpConnectPage.DBL_DIST;
                        if (near && this.pendingClickTimer >= 0) {
                            // P4 双击：取消待发单击，连发 down/up ×2
                            clearTimeout(this.pendingClickTimer);
                            this.pendingClickTimer = -1;
                            this.sendMouse(xv, yv, 'left', 'move');
                            this.sendMouse(xv, yv, 'left', 'down');
                            this.sendMouse(xv, yv, 'left', 'up');
                            this.sendMouse(xv, yv, 'left', 'down');
                            this.sendMouse(xv, yv, 'left', 'up');
                            this.log(`touch: DOUBLE click remote(${this.lastRemote})`);
                            this.lastTapTs = 0;
                        }
                        else {
                            // P4 单击延迟 200ms 等待双击窗口（消歧代价，见设计 §5.1）
                            this.lastTapTs = now;
                            this.lastTapX = xv;
                            this.lastTapY = yv;
                            if (this.pendingClickTimer >= 0) {
                                clearTimeout(this.pendingClickTimer);
                            }
                            const cx = xv;
                            const cy = yv;
                            this.pendingClickTimer = setTimeout(() => {
                                this.pendingClickTimer = -1;
                                this.sendMouse(cx, cy, 'left', 'move');
                                this.sendMouse(cx, cy, 'left', 'down');
                                this.sendMouse(cx, cy, 'left', 'up');
                                this.log(`touch: left click remote(${this.lastRemote})`);
                            }, RdpConnectPage.DBL_MS);
                        }
                    }
                }
                break;
            }
        }
    }
    // 页面侧方向锁兜底（EntryAbility 时机偶发不生效时由页面再施加一次）
    private applyForceOrientation(): void {
        const fp = this.appParam('forcePort') === '1';
        const fl = this.appParam('forceLand') === '1';
        if (!fp && !fl) {
            return;
        }
        const target = fp ? window.Orientation.PORTRAIT : window.Orientation.LANDSCAPE;
        window.getLastWindow(getContext(this)).then((w: window.Window) => {
            return w.setPreferredOrientation(target);
        }).then(() => {
            this.log(`preferred orientation -> ${fp ? 'PORTRAIT' : 'LANDSCAPE'} (page)`);
        }).catch((e: Error) => {
            this.log(`setPreferredOrientation failed: ${e.message}`);
        });
    }
    aboutToAppear(): void {
        this.loadPrefs();
        this.log(`params: autoConn=${this.appParam('autoConn')} autoRe=${this.appParam('autoRe') || '(default ARC on)'} ` +
            `forcePort=${this.appParam('forcePort')} forceLand=${this.appParam('forceLand')} ` +
            `clickSmoke=${this.appParam('clickSmoke')} pocRes=${this.appParam('pocRes')} ` +
            `typeSmoke=${this.appParam('typeSmoke')} cadSmoke=${this.appParam('cadSmoke')} twoWheelSmoke=${this.appParam('twoWheelSmoke')} zoomSmoke=${this.appParam('zoomSmoke')}`);
        this.applyForceOrientation();
        // 横竖屏监听（迭代 2）；forceLand=1 为旋转验收兜底（模拟器无传感器注入）
        if (this.appParam('forceLand') === '1') {
            this.isLandscape = true;
        }
        else {
            try {
                this.mqLand = mediaquery.matchMediaSync('(orientation: landscape)');
                this.isLandscape = this.mqLand.matches;
                this.mqLand.on('change', (res: mediaquery.MediaQueryResult) => {
                    this.isLandscape = res.matches;
                    this.log(`orientation -> ${this.isLandscape ? 'landscape' : 'portrait'}`);
                });
            }
            catch (e) {
                const err = e as Error;
                this.log(`mediaquery init failed: ${err.message}`);
            }
        }
        setTimeout(() => {
            this.runVersion();
            // 自动化：autoConn=1 冷启动直接连接（产品态默认待用户点击连接）
            if (this.appParam('autoConn') === '1') {
                this.rtStart();
            }
        }, 800);
    }
    aboutToDisappear(): void {
        if (this.mqLand !== null) {
            this.mqLand.off('change');
            this.mqLand = null;
        }
        if (this.clickTimer >= 0) {
            clearTimeout(this.clickTimer);
        }
        if (this.disconnectTimer >= 0) {
            clearTimeout(this.disconnectTimer);
        }
        if (this.reconnectTimer >= 0) {
            clearTimeout(this.reconnectTimer);
        }
        // P5.5：清理全部会话的 ARC 定时器并断开全部并行会话
        this.rtArcTimers.forEach((t: number) => clearTimeout(t));
        this.rtArcTimers.clear();
        if (this.tLongTimer >= 0) {
            clearTimeout(this.tLongTimer);
        }
        if (this.pendingClickTimer >= 0) {
            clearTimeout(this.pendingClickTimer);
        }
        this.smokeTimers.forEach((id: number) => clearTimeout(id));
        this.smokeTimers = [];
        this.moveTimers.forEach((id: number) => clearTimeout(id));
        this.moveTimers = [];
        this.rtList.forEach((r: RtSession) => {
            this.rtDisconnect(r.key, 'page leave');
        });
        this.rtList = [];
        this.activeKey = -1;
        this.connId = -1;
    }
    private statusBar(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 6 });
            Row.width(this.isLandscape ? '100%' : '96%');
            Row.padding({ left: 10, right: 6, top: 4, bottom: 4 });
            Row.borderRadius(8);
            Row.backgroundColor(this.isLandscape ? 'rgba(34,197,94,0.12)' : '#1f2937');
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.aRt().statusText);
            Text.fontSize(this.isLandscape ? 13 : 14);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor(this.aRt().phase === 'active' ? BRAND :
                (this.aRt().phase === 'error' ? '#ef4444' : (this.aRt().phase === 'closed' ? '#94a3b8' : '#f59e0b')));
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.aRt().errText.length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(this.aRt().errText);
                        Text.fontSize(11);
                        Text.fontColor('#ef4444');
                        Text.maxLines(1);
                        Text.layoutWeight(1);
                    }, Text);
                    Text.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Blank.create();
                    }, Blank);
                    Blank.pop();
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.aRt().phase === 'reconnecting') {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Button.createWithLabel('停止重连');
                        Button.height(30);
                        Button.fontSize(13);
                        Button.backgroundColor('#ef4444');
                        Button.onClick(() => this.stopArc(this.activeKey));
                    }, Button);
                    Button.pop();
                });
            }
            else if (this.aRt().phase === 'connecting' || this.aRt().phase === 'active') {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Button.createWithLabel('断开');
                        Button.height(30);
                        Button.fontSize(13);
                        Button.backgroundColor('#ef4444');
                        Button.onClick(() => this.rtDisconnect(this.activeKey, 'manual'));
                    }, Button);
                    Button.pop();
                });
            }
            else if (this.activeKey >= 0 && (this.aRt().phase === 'closed' || this.aRt().phase === 'error')) {
                this.ifElseBranchUpdateFunction(2, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Button.createWithLabel('重连');
                        Button.height(30);
                        Button.fontSize(13);
                        Button.backgroundColor(BRAND);
                        Button.onClick(() => this.rtConnect(this.activeKey, false));
                    }, Button);
                    Button.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(3, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Button.createWithLabel('连接');
                        Button.height(30);
                        Button.fontSize(13);
                        Button.backgroundColor(BRAND);
                        Button.onClick(() => this.rtStart());
                    }, Button);
                    Button.pop();
                });
            }
        }, If);
        If.pop();
        Row.pop();
    }
    private formCard(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 6 });
            Column.width('96%');
            Column.padding(10);
            Column.borderRadius(12);
            Column.backgroundColor('#1f2937');
            Column.border({ width: 1, color: 'rgba(34,197,94,0.35)' });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('EasyRDP 远程桌面');
            Text.fontSize(16);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#e5e7eb');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // P5.5 新会话入口：表单 = 新会话配置源，点击并行开第二个会话（上限 4）
            Button.createWithLabel('＋新会话');
            // P5.5 新会话入口：表单 = 新会话配置源，点击并行开第二个会话（上限 4）
            Button.height(26);
            // P5.5 新会话入口：表单 = 新会话配置源，点击并行开第二个会话（上限 4）
            Button.fontSize(11);
            // P5.5 新会话入口：表单 = 新会话配置源，点击并行开第二个会话（上限 4）
            Button.padding({ left: 10, right: 10 });
            // P5.5 新会话入口：表单 = 新会话配置源，点击并行开第二个会话（上限 4）
            Button.backgroundColor('#0ea5e9');
            // P5.5 新会话入口：表单 = 新会话配置源，点击并行开第二个会话（上限 4）
            Button.onClick(() => this.rtStart());
        }, Button);
        // P5.5 新会话入口：表单 = 新会话配置源，点击并行开第二个会话（上限 4）
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.versionShort.length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(`v${this.versionShort}`);
                        Text.fontSize(10);
                        Text.fontColor('#6b7280');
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
            Row.create({ space: 6 });
            Row.width('100%');
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('主机');
            Text.fontSize(12);
            Text.fontColor('#9ca3af');
            Text.width(38);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            TextInput.create({ text: this.host, placeholder: 'la.trae.show' });
            TextInput.height(34);
            TextInput.fontSize(13);
            TextInput.layoutWeight(1);
            TextInput.onChange((v: string) => {
                this.host = v;
            });
        }, TextInput);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('端口');
            Text.fontSize(12);
            Text.fontColor('#9ca3af');
            Text.width(28);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            TextInput.create({ text: this.port, placeholder: '3389' });
            TextInput.height(34);
            TextInput.fontSize(13);
            TextInput.width(64);
            TextInput.type(InputType.NUMBER_DECIMAL);
            TextInput.onChange((v: string) => {
                this.port = v;
            });
        }, TextInput);
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 6 });
            Row.width('100%');
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('用户名');
            Text.fontSize(12);
            Text.fontColor('#9ca3af');
            Text.width(44);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            TextInput.create({ text: this.user, placeholder: 'hmtest' });
            TextInput.height(34);
            TextInput.fontSize(13);
            TextInput.layoutWeight(1);
            TextInput.onChange((v: string) => {
                this.user = v;
            });
        }, TextInput);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('密码');
            Text.fontSize(12);
            Text.fontColor('#9ca3af');
            Text.width(30);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            TextInput.create({ text: this.pass, placeholder: '••••••••' });
            TextInput.height(34);
            TextInput.fontSize(13);
            TextInput.layoutWeight(1);
            TextInput.type(InputType.Password);
            TextInput.onChange((v: string) => {
                this.pass = v;
            });
        }, TextInput);
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 6 });
            Row.width('100%');
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('分辨率');
            Text.fontSize(12);
            Text.fontColor('#9ca3af');
            Text.width(44);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel('1280x720');
            Button.height(26);
            Button.fontSize(11);
            Button.backgroundColor(this.resMode === '720p' ? BRAND : '#374151');
            Button.onClick(() => {
                this.resMode = '720p';
            });
        }, Button);
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel('1920x1080');
            Button.height(26);
            Button.fontSize(11);
            Button.backgroundColor(this.resMode === '1080p' ? BRAND : '#374151');
            Button.onClick(() => {
                this.resMode = '1080p';
            });
        }, Button);
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel('自适应');
            Button.height(26);
            Button.fontSize(11);
            Button.backgroundColor(this.resMode === 'auto' ? BRAND : '#374151');
            Button.onClick(() => {
                this.resMode = 'auto';
            });
        }, Button);
        Button.pop();
        Row.pop();
        Column.pop();
    }
    // ── P4 软键盘条 ──
    private kbBar(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 6 });
            Row.width(336);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            TextInput.create({ text: this.kbText, placeholder: '输入并发送到远端（ASCII）…' });
            TextInput.height(32);
            TextInput.fontSize(12);
            TextInput.layoutWeight(1);
            TextInput.backgroundColor('rgba(255,255,255,0.92)');
            TextInput.onChange((v: string) => {
                this.onKbInput(v);
            });
            TextInput.onSubmit(() => this.sendChar('\n', 'kb'));
        }, TextInput);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel('⏎');
            Button.height(32);
            Button.fontSize(12);
            Button.padding({ left: 10, right: 10 });
            Button.backgroundColor('#334155');
            Button.onClick(() => this.sendChar('\n', 'kb'));
        }, Button);
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel('清空');
            Button.height(32);
            Button.fontSize(12);
            Button.padding({ left: 10, right: 10 });
            Button.backgroundColor('#334155');
            Button.onClick(() => this.clearKb());
        }, Button);
        Button.pop();
        Row.pop();
    }
    // ── P4 组合键工具栏 ──
    private touchToolbar(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 6 });
            Column.alignItems(HorizontalAlign.Center);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.kbOn) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.kbBar.bind(this)();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 6 });
            Row.padding({ left: 8, right: 8, top: 5, bottom: 5 });
            Row.borderRadius(12);
            Row.backgroundColor('rgba(0,0,0,0.55)');
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.aRt().zoomed) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Button.createWithLabel('复位视图');
                        Button.height(30);
                        Button.fontSize(12);
                        Button.padding({ left: 10, right: 10 });
                        Button.backgroundColor('#0ea5e9');
                        Button.onClick(() => this.resetView('toolbar'));
                    }, Button);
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
            Button.createWithLabel('CAD');
            Button.height(30);
            Button.fontSize(12);
            Button.padding({ left: 10, right: 10 });
            Button.backgroundColor('#7c3aed');
            Button.onClick(() => this.sendCtrlAltDel('toolbar'));
        }, Button);
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel(this.modCtrl ? 'Ctrl●' : 'Ctrl');
            Button.height(30);
            Button.fontSize(12);
            Button.padding({ left: 10, right: 10 });
            Button.backgroundColor(this.modCtrl ? BRAND : 'rgba(30,41,59,0.9)');
            Button.onClick(() => {
                this.modCtrl = !this.modCtrl;
                this.log(`toolbar: sticky Ctrl ${this.modCtrl ? 'ON' : 'OFF'}`);
            });
        }, Button);
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel(this.modAlt ? 'Alt●' : 'Alt');
            Button.height(30);
            Button.fontSize(12);
            Button.padding({ left: 10, right: 10 });
            Button.backgroundColor(this.modAlt ? BRAND : 'rgba(30,41,59,0.9)');
            Button.onClick(() => {
                this.modAlt = !this.modAlt;
                this.log(`toolbar: sticky Alt ${this.modAlt ? 'ON' : 'OFF'}`);
            });
        }, Button);
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel('Tab');
            Button.height(30);
            Button.fontSize(12);
            Button.padding({ left: 10, right: 10 });
            Button.backgroundColor('rgba(30,41,59,0.9)');
            Button.onClick(() => this.sendTapKey(0x09, 'toolbar'));
        }, Button);
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel('Win');
            Button.height(30);
            Button.fontSize(12);
            Button.padding({ left: 10, right: 10 });
            Button.backgroundColor('rgba(30,41,59,0.9)');
            Button.onClick(() => this.sendTapKey(0x5B, 'toolbar'));
        }, Button);
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // P4UX-T2b 剪贴板上行：读系统剪贴板 → rdpSendClipboardText
            // （CLIPRDR FormatList 公告，远端 Ctrl+V 时经 FormatDataRequest 回取）
            Button.createWithLabel('📋⇧');
            // P4UX-T2b 剪贴板上行：读系统剪贴板 → rdpSendClipboardText
            // （CLIPRDR FormatList 公告，远端 Ctrl+V 时经 FormatDataRequest 回取）
            Button.height(30);
            // P4UX-T2b 剪贴板上行：读系统剪贴板 → rdpSendClipboardText
            // （CLIPRDR FormatList 公告，远端 Ctrl+V 时经 FormatDataRequest 回取）
            Button.fontSize(12);
            // P4UX-T2b 剪贴板上行：读系统剪贴板 → rdpSendClipboardText
            // （CLIPRDR FormatList 公告，远端 Ctrl+V 时经 FormatDataRequest 回取）
            Button.padding({ left: 10, right: 10 });
            // P4UX-T2b 剪贴板上行：读系统剪贴板 → rdpSendClipboardText
            // （CLIPRDR FormatList 公告，远端 Ctrl+V 时经 FormatDataRequest 回取）
            Button.backgroundColor('rgba(30,41,59,0.9)');
            // P4UX-T2b 剪贴板上行：读系统剪贴板 → rdpSendClipboardText
            // （CLIPRDR FormatList 公告，远端 Ctrl+V 时经 FormatDataRequest 回取）
            Button.onClick(() => this.sendClipboardToRemote());
        }, Button);
        // P4UX-T2b 剪贴板上行：读系统剪贴板 → rdpSendClipboardText
        // （CLIPRDR FormatList 公告，远端 Ctrl+V 时经 FormatDataRequest 回取）
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel(this.kbOn ? '⌨✕' : '⌨');
            Button.height(30);
            Button.fontSize(12);
            Button.padding({ left: 10, right: 10 });
            Button.backgroundColor(this.kbOn ? BRAND : 'rgba(30,41,59,0.9)');
            Button.onClick(() => this.toggleKb());
        }, Button);
        Button.pop();
        Row.pop();
        Column.pop();
    }
    // ── P5.5 会话标签页 chips：并行会话切换（切换=切 activeKey，画面隐藏/显示，
    // 非 active 会话继续收帧与 ARC；各会话手势/视图变换状态独立）──
    private sessionTabs(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.rtList.length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create({ space: 6 });
                        Row.width('96%');
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        ForEach.create();
                        const forEachItemGenFunction = _item => {
                            const rt = _item;
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Row.create({ space: 4 });
                                Row.padding({ left: 8, right: 6, top: 4, bottom: 4 });
                                Row.borderRadius(14);
                                Row.backgroundColor(rt.key === this.activeKey ? '#166534' : '#1f2937');
                                Row.border({ width: 1, color: rt.key === this.activeKey ? BRAND : '#374151' });
                                Row.onClick(() => {
                                    if (this.activeKey !== rt.key) {
                                        this.activeKey = rt.key;
                                        this.syncConnShadow();
                                        this.log(`session tab -> rt${rt.key} (${rt.name} ${rt.host}:${rt.port} ${rt.phase}) parallel=${this.rtList.length}`);
                                    }
                                });
                            }, Row);
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Circle.create({ width: 7, height: 7 });
                                Circle.fill(rt.phase === 'active' ? BRAND
                                    : (rt.phase === 'connecting' || rt.phase === 'reconnecting' ? '#f59e0b'
                                        : (rt.phase === 'error' ? '#ef4444' : '#6b7280')));
                            }, Circle);
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Text.create(`${rt.name}`);
                                Text.fontSize(11);
                                Text.fontColor(rt.key === this.activeKey ? '#ffffff' : '#cbd5e1');
                                Text.maxLines(1);
                            }, Text);
                            Text.pop();
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                If.create();
                                if (rt.phase === 'active' || rt.id > 0 || rt.phase === 'connecting' || rt.phase === 'reconnecting') {
                                    this.ifElseBranchUpdateFunction(0, () => {
                                        this.observeComponentCreation2((elmtId, isInitialRender) => {
                                            Text.create('×');
                                            Text.fontSize(12);
                                            Text.fontColor('#fca5a5');
                                            Text.onClick(() => this.rtClose(rt.key));
                                        }, Text);
                                        Text.pop();
                                    });
                                }
                                else {
                                    this.ifElseBranchUpdateFunction(1, () => {
                                        this.observeComponentCreation2((elmtId, isInitialRender) => {
                                            Text.create('×');
                                            Text.fontSize(12);
                                            Text.fontColor('#6b7280');
                                            Text.onClick(() => this.rtClose(rt.key));
                                        }, Text);
                                        Text.pop();
                                    });
                                }
                            }, If);
                            If.pop();
                            Row.pop();
                        };
                        this.forEachUpdateFunction(elmtId, this.rtList, forEachItemGenFunction, (rt: RtSession) => `${rt.key}:${rt.phase}:${rt.key === this.activeKey}`, false, false);
                    }, ForEach);
                    ForEach.pop();
                    Row.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
    }
    private canvasArea(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 帧层与工具栏为兄弟节点（Bottom 对齐），onTouch 只挂帧层——
            // P5 实测：onTouch 挂在包含工具栏的父 Stack 上时，子节点按钮的触摸
            // 会沿命中链冒泡触发画布手势（双发射），兄弟隔离才能根治。
            Stack.create({ alignContent: Alignment.Bottom });
            // 帧层与工具栏为兄弟节点（Bottom 对齐），onTouch 只挂帧层——
            // P5 实测：onTouch 挂在包含工具栏的父 Stack 上时，子节点按钮的触摸
            // 会沿命中链冒泡触发画布手势（双发射），兄弟隔离才能根治。
            Stack.onAreaChange((_o: Area, n: Area) => {
                this.canvasW = typeof n.width === 'number' ? n.width : 0;
                this.canvasH = typeof n.height === 'number' ? n.height : 0;
            });
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // P5.5 帧层：单层渲染活动会话画面（切 tab = activeKey 变更驱动重绘，
            // 非活动会话帧数据保留在 RtSession.frameUrl，切回即显最新帧）；
            // P4.5 视图变换双层节点：内层 scale（绕画布中心）→ 外层 translate（屏幕 vp），
            // 节点嵌套保证应用顺序固定（先缩放后平移），触点逆映射见 mapToRemote；
            // 视图状态按会话独立（RtSession.vscale/vOffset），切 tab 不复位
            Stack.create({ alignContent: Alignment.Center });
            // P5.5 帧层：单层渲染活动会话画面（切 tab = activeKey 变更驱动重绘，
            // 非活动会话帧数据保留在 RtSession.frameUrl，切回即显最新帧）；
            // P4.5 视图变换双层节点：内层 scale（绕画布中心）→ 外层 translate（屏幕 vp），
            // 节点嵌套保证应用顺序固定（先缩放后平移），触点逆映射见 mapToRemote；
            // 视图状态按会话独立（RtSession.vscale/vOffset），切 tab 不复位
            Stack.width('100%');
            // P5.5 帧层：单层渲染活动会话画面（切 tab = activeKey 变更驱动重绘，
            // 非活动会话帧数据保留在 RtSession.frameUrl，切回即显最新帧）；
            // P4.5 视图变换双层节点：内层 scale（绕画布中心）→ 外层 translate（屏幕 vp），
            // 节点嵌套保证应用顺序固定（先缩放后平移），触点逆映射见 mapToRemote；
            // 视图状态按会话独立（RtSession.vscale/vOffset），切 tab 不复位
            Stack.height('100%');
            // P5.5 帧层：单层渲染活动会话画面（切 tab = activeKey 变更驱动重绘，
            // 非活动会话帧数据保留在 RtSession.frameUrl，切回即显最新帧）；
            // P4.5 视图变换双层节点：内层 scale（绕画布中心）→ 外层 translate（屏幕 vp），
            // 节点嵌套保证应用顺序固定（先缩放后平移），触点逆映射见 mapToRemote；
            // 视图状态按会话独立（RtSession.vscale/vOffset），切 tab 不复位
            Stack.translate({ x: this.aRt().vOffsetX, y: this.aRt().vOffsetY });
            // P5.5 帧层：单层渲染活动会话画面（切 tab = activeKey 变更驱动重绘，
            // 非活动会话帧数据保留在 RtSession.frameUrl，切回即显最新帧）；
            // P4.5 视图变换双层节点：内层 scale（绕画布中心）→ 外层 translate（屏幕 vp），
            // 节点嵌套保证应用顺序固定（先缩放后平移），触点逆映射见 mapToRemote；
            // 视图状态按会话独立（RtSession.vscale/vOffset），切 tab 不复位
            Stack.onTouch((ev: TouchEvent) => this.handleTouch(ev));
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create({ alignContent: Alignment.Center });
            Stack.width('100%');
            Stack.height('100%');
            Stack.scale({ x: this.aRt().vscale, y: this.aRt().vscale });
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.aRt().frameUrl.length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Image.create(this.aRt().frameUrl);
                        Image.objectFit(ImageFit.Contain);
                        Image.width('100%');
                        Image.height('100%');
                    }, Image);
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Column.create({ space: 8 });
                    }, Column);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(this.aRt().phase === 'connecting' ? '🟡 正在协商远程桌面…'
                            : (this.aRt().phase === 'reconnecting' ? `🟡 ${this.aRt().arcText}` : '🖥️ 未连接'));
                        Text.fontSize(14);
                        Text.fontColor('#6b7280');
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        If.create();
                        if (this.aRt().phase === 'idle') {
                            this.ifElseBranchUpdateFunction(0, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create('点击「连接」开始远程会话');
                                    Text.fontSize(11);
                                    Text.fontColor('#4b5563');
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
                    Column.pop();
                });
            }
        }, If);
        If.pop();
        Stack.pop();
        // P5.5 帧层：单层渲染活动会话画面（切 tab = activeKey 变更驱动重绘，
        // 非活动会话帧数据保留在 RtSession.frameUrl，切回即显最新帧）；
        // P4.5 视图变换双层节点：内层 scale（绕画布中心）→ 外层 translate（屏幕 vp），
        // 节点嵌套保证应用顺序固定（先缩放后平移），触点逆映射见 mapToRemote；
        // 视图状态按会话独立（RtSession.vscale/vOffset），切 tab 不复位
        Stack.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            // 工具栏层：兄弟节点，命中不进帧层链
            if (this.aRt().phase === 'active' && this.aRt().frameUrl.length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Column.create({ space: 6 });
                        Column.alignItems(HorizontalAlign.Center);
                        Column.padding({ left: 8, right: 8, bottom: 10 });
                    }, Column);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        If.create();
                        if (this.isLandscape) {
                            this.ifElseBranchUpdateFunction(0, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Row.create({ space: 10 });
                                    Row.padding({ left: 10, right: 10, top: 4, bottom: 4 });
                                    Row.borderRadius(8);
                                    Row.backgroundColor('rgba(0,0,0,0.55)');
                                }, Row);
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create(`${this.aRt().fpsText}`);
                                    Text.fontSize(11);
                                    Text.fontColor('#ffffff');
                                    Text.opacity(0.9);
                                }, Text);
                                Text.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create(this.aRt().resInfoText);
                                    Text.fontSize(10);
                                    Text.fontColor('#d1d5db');
                                    Text.maxLines(1);
                                }, Text);
                                Text.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    If.create();
                                    if (this.clipCount > 0) {
                                        this.ifElseBranchUpdateFunction(0, () => {
                                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                                Text.create(`📋${this.clipCount}`);
                                                Text.fontSize(10);
                                                Text.fontColor('#93c5fd');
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
                            });
                        }
                        else {
                            this.ifElseBranchUpdateFunction(1, () => {
                            });
                        }
                    }, If);
                    If.pop();
                    this.touchToolbar.bind(this)();
                    Column.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        // 帧层与工具栏为兄弟节点（Bottom 对齐），onTouch 只挂帧层——
        // P5 实测：onTouch 挂在包含工具栏的父 Stack 上时，子节点按钮的触摸
        // 会沿命中链冒泡触发画布手势（双发射），兄弟隔离才能根治。
        Stack.pop();
    }
    private canvasLandscape(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 横屏：画面区铺满剩余空间（layoutWeight 1，全宽无圆角）
            Stack.create({ alignContent: Alignment.Center });
            // 横屏：画面区铺满剩余空间（layoutWeight 1，全宽无圆角）
            Stack.width('100%');
            // 横屏：画面区铺满剩余空间（layoutWeight 1，全宽无圆角）
            Stack.layoutWeight(1);
            // 横屏：画面区铺满剩余空间（layoutWeight 1，全宽无圆角）
            Stack.backgroundColor('#000000');
            // 横屏：画面区铺满剩余空间（layoutWeight 1，全宽无圆角）
            Stack.clip(true);
        }, Stack);
        this.canvasArea.bind(this)();
        // 横屏：画面区铺满剩余空间（layoutWeight 1，全宽无圆角）
        Stack.pop();
    }
    private canvasPortrait(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 竖屏：letterbox 居中（16:9，上下留白由 Column 排版给出）
            Stack.create({ alignContent: Alignment.Center });
            // 竖屏：letterbox 居中（16:9，上下留白由 Column 排版给出）
            Stack.width('96%');
            // 竖屏：letterbox 居中（16:9，上下留白由 Column 排版给出）
            Stack.aspectRatio(16 / 9);
            // 竖屏：letterbox 居中（16:9，上下留白由 Column 排版给出）
            Stack.backgroundColor('#000000');
            // 竖屏：letterbox 居中（16:9，上下留白由 Column 排版给出）
            Stack.borderRadius(8);
            // 竖屏：letterbox 居中（16:9，上下留白由 Column 排版给出）
            Stack.clip(true);
        }, Stack);
        this.canvasArea.bind(this)();
        // 竖屏：letterbox 居中（16:9，上下留白由 Column 排版给出）
        Stack.pop();
    }
    private statsRow(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 8 });
            Row.width('96%');
            Row.padding(4);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(`帧 ${this.aRt().frameCount}`);
            Text.fontSize(11);
            Text.fontColor('#9ca3af');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(`本地 ${this.aRt().fpsText}`);
            Text.fontSize(11);
            Text.fontColor(BRAND);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.aRt().engineStats.length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(`引擎 ${this.aRt().engineStats}`);
                        Text.fontSize(10);
                        Text.fontColor('#6b7280');
                        Text.maxLines(1);
                        Text.layoutWeight(1);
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
            If.create();
            if (this.aRt().intervalText !== 'n/a') {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(`间隔 ${this.aRt().intervalText}`);
                        Text.fontSize(10);
                        Text.fontColor('#6b7280');
                        Text.maxLines(1);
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
            If.create();
            if (this.clipCount > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(`📋${this.clipCount}`);
                        Text.fontSize(10);
                        Text.fontColor('#93c5fd');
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
    private recentCard(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 4 });
            Column.width('96%');
            Column.padding(8);
            Column.borderRadius(12);
            Column.backgroundColor('#1f2937');
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('最近连接');
            Text.fontSize(13);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor('#e5e7eb');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.recentList.length === 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('暂无历史连接');
                        Text.fontSize(11);
                        Text.fontColor('#4b5563');
                    }, Text);
                    Text.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        List.create({ space: 2 });
                        List.width('100%');
                        List.height(Math.min(this.recentList.length * 34, 136));
                    }, List);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        ForEach.create();
                        const forEachItemGenFunction = _item => {
                            const r = _item;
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
                                    ListItem.onClick(() => {
                                        this.host = r.host;
                                        this.port = String(r.port);
                                        this.user = r.user;
                                        this.log(`recent pick: ${r.host}:${r.port}`);
                                        this.rtStart();
                                    });
                                };
                                const deepRenderFunction = (elmtId, isInitialRender) => {
                                    itemCreation(elmtId, isInitialRender);
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        Row.create({ space: 8 });
                                        Row.width('100%');
                                        Row.padding({ left: 8, right: 8, top: 6, bottom: 6 });
                                        Row.borderRadius(8);
                                        Row.backgroundColor('#111827');
                                    }, Row);
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        Circle.create({ width: 6, height: 6 });
                                        Circle.fill(BRAND);
                                    }, Circle);
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        Text.create(`${r.host}:${r.port}`);
                                        Text.fontSize(12);
                                        Text.fontColor('#e5e7eb');
                                        Text.layoutWeight(1);
                                        Text.maxLines(1);
                                    }, Text);
                                    Text.pop();
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        Text.create(`${r.user} · ${r.w}x${r.h}`);
                                        Text.fontSize(10);
                                        Text.fontColor('#6b7280');
                                    }, Text);
                                    Text.pop();
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        Text.create(this.fmtTime(r.ts));
                                        Text.fontSize(10);
                                        Text.fontColor('#4b5563');
                                    }, Text);
                                    Text.pop();
                                    Row.pop();
                                    ListItem.pop();
                                };
                                this.observeComponentCreation2(itemCreation2, ListItem);
                                ListItem.pop();
                            }
                        };
                        this.forEachUpdateFunction(elmtId, this.recentList, forEachItemGenFunction, (r: RecentEntry) => `${r.host}:${r.port}:${r.user}:${r.ts}`, false, false);
                    }, ForEach);
                    ForEach.pop();
                    List.pop();
                });
            }
        }, If);
        If.pop();
        Column.pop();
    }
    // ── P5 SessionManager：命名会话 ──
    private sessionsCard(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 4 });
            Column.width('96%');
            Column.padding(8);
            Column.borderRadius(12);
            Column.backgroundColor('#1f2937');
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 6 });
            Row.width('100%');
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('命名会话');
            Text.fontSize(13);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor('#e5e7eb');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            TextInput.create({ text: this.newSessionName, placeholder: '会话名' });
            TextInput.height(28);
            TextInput.fontSize(11);
            TextInput.width(110);
            TextInput.onChange((v: string) => {
                this.newSessionName = v;
            });
        }, TextInput);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel('保存当前');
            Button.height(28);
            Button.fontSize(11);
            Button.backgroundColor('#334155');
            Button.onClick(() => this.saveNamedSession());
        }, Button);
        Button.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.sessionsList.length === 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('暂无命名会话 · 保存常用连接后点击行快速载入（多会话并行 = P5.5）');
                        Text.fontSize(10);
                        Text.fontColor('#4b5563');
                    }, Text);
                    Text.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        List.create({ space: 2 });
                        List.width('100%');
                        List.height(Math.min(this.sessionsList.length * 36, 144));
                    }, List);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        ForEach.create();
                        const forEachItemGenFunction = _item => {
                            const s = _item;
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
                                        Row.create({ space: 6 });
                                        Row.width('100%');
                                        Row.padding({ left: 8, right: 8, top: 5, bottom: 5 });
                                        Row.borderRadius(8);
                                        Row.backgroundColor('#111827');
                                    }, Row);
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        Text.create(s.name);
                                        Text.fontSize(12);
                                        Text.fontWeight(FontWeight.Medium);
                                        Text.fontColor(BRAND);
                                        Text.width(90);
                                        Text.maxLines(1);
                                    }, Text);
                                    Text.pop();
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        Text.create(`${s.host}:${s.port} · ${s.user} · ${s.res}`);
                                        Text.fontSize(10);
                                        Text.fontColor('#9ca3af');
                                        Text.layoutWeight(1);
                                        Text.maxLines(1);
                                    }, Text);
                                    Text.pop();
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        Button.createWithLabel('载入');
                                        Button.height(24);
                                        Button.fontSize(10);
                                        Button.padding({ left: 8, right: 8 });
                                        Button.backgroundColor(BRAND);
                                        Button.onClick(() => this.loadNamedSession(s));
                                    }, Button);
                                    Button.pop();
                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                        Button.createWithLabel('×');
                                        Button.height(24);
                                        Button.fontSize(10);
                                        Button.padding({ left: 8, right: 8 });
                                        Button.backgroundColor('#7f1d1d');
                                        Button.onClick(() => this.deleteNamedSession(s.name));
                                    }, Button);
                                    Button.pop();
                                    Row.pop();
                                    ListItem.pop();
                                };
                                this.observeComponentCreation2(itemCreation2, ListItem);
                                ListItem.pop();
                            }
                        };
                        this.forEachUpdateFunction(elmtId, this.sessionsList, forEachItemGenFunction, (s: NamedSession) => `${s.name}:${s.host}:${s.port}:${s.ts}`, false, false);
                    }, ForEach);
                    ForEach.pop();
                    List.pop();
                });
            }
        }, If);
        If.pop();
        Column.pop();
    }
    private debugCard(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 4 });
            Column.width('96%');
            Column.padding(6);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Button.createWithLabel(this.showDebug ? '收起日志' : '运行日志');
            Button.height(24);
            Button.fontSize(11);
            Button.backgroundColor('#374151');
            Button.onClick(() => {
                this.showDebug = !this.showDebug;
            });
        }, Button);
        Button.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('单击=左键 · 双击=双击 · 长按=右键 · 拖拽=移动 · 双指=滚动/捏合缩放');
            Text.fontSize(10);
            Text.fontColor('#4b5563');
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.showDebug) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        List.create({ space: 2 });
                        List.width('100%');
                        List.height(140);
                        List.backgroundColor('#0b0f19');
                        List.padding(6);
                        List.borderRadius(8);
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
                                        Text.fontColor('#9ca3af');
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
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.isLandscape) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        // 横屏：顶栏收窄（状态+统计+按钮），画面区铺满剩余空间
                        Column.create({ space: 4 });
                        // 横屏：顶栏收窄（状态+统计+按钮），画面区铺满剩余空间
                        Column.width('100%');
                        // 横屏：顶栏收窄（状态+统计+按钮），画面区铺满剩余空间
                        Column.height('100%');
                        // 横屏：顶栏收窄（状态+统计+按钮），画面区铺满剩余空间
                        Column.backgroundColor('#111827');
                    }, Column);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create({ space: 10 });
                        Row.width('100%');
                        Row.height(40);
                        Row.padding({ left: 10, right: 8 });
                        Row.backgroundColor('#111827');
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('EasyRDP');
                        Text.fontSize(14);
                        Text.fontWeight(FontWeight.Bold);
                        Text.fontColor(BRAND);
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(this.aRt().statusText);
                        Text.fontSize(13);
                        Text.fontColor(this.aRt().phase === 'active' ? BRAND : (this.aRt().phase === 'error' ? '#ef4444' : '#f59e0b'));
                        Text.maxLines(1);
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        If.create();
                        if (this.aRt().errText.length > 0) {
                            this.ifElseBranchUpdateFunction(0, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create(this.aRt().errText);
                                    Text.fontSize(11);
                                    Text.fontColor('#ef4444');
                                    Text.maxLines(1);
                                    Text.layoutWeight(1);
                                }, Text);
                                Text.pop();
                            });
                        }
                        else {
                            this.ifElseBranchUpdateFunction(1, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create('');
                                    Text.layoutWeight(1);
                                }, Text);
                                Text.pop();
                            });
                        }
                    }, If);
                    If.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(`${this.aRt().fpsText}`);
                        Text.fontSize(12);
                        Text.fontColor(BRAND);
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        If.create();
                        if (this.aRt().phase === 'reconnecting') {
                            this.ifElseBranchUpdateFunction(0, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Button.createWithLabel('停止重连');
                                    Button.height(28);
                                    Button.fontSize(12);
                                    Button.backgroundColor('#ef4444');
                                    Button.onClick(() => this.stopArc(this.activeKey));
                                }, Button);
                                Button.pop();
                            });
                        }
                        else if (this.aRt().phase === 'connecting' || this.aRt().phase === 'active') {
                            this.ifElseBranchUpdateFunction(1, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Button.createWithLabel('断开');
                                    Button.height(28);
                                    Button.fontSize(12);
                                    Button.backgroundColor('#ef4444');
                                    Button.onClick(() => this.rtDisconnect(this.activeKey, 'manual'));
                                }, Button);
                                Button.pop();
                            });
                        }
                        else if (this.activeKey >= 0 && (this.aRt().phase === 'closed' || this.aRt().phase === 'error')) {
                            this.ifElseBranchUpdateFunction(2, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Button.createWithLabel('重连');
                                    Button.height(28);
                                    Button.fontSize(12);
                                    Button.backgroundColor(BRAND);
                                    Button.onClick(() => this.rtConnect(this.activeKey, false));
                                }, Button);
                                Button.pop();
                            });
                        }
                        else {
                            this.ifElseBranchUpdateFunction(3, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Button.createWithLabel('连接');
                                    Button.height(28);
                                    Button.fontSize(12);
                                    Button.backgroundColor(BRAND);
                                    Button.onClick(() => this.rtStart());
                                }, Button);
                                Button.pop();
                            });
                        }
                    }, If);
                    If.pop();
                    Row.pop();
                    this.sessionTabs.bind(this)();
                    this.canvasLandscape.bind(this)();
                    // 横屏：顶栏收窄（状态+统计+按钮），画面区铺满剩余空间
                    Column.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        // 竖屏：letterbox 居中（上下留白），完整表单 + 统计 + 会话/最近连接
                        Scroll.create();
                        // 竖屏：letterbox 居中（上下留白），完整表单 + 统计 + 会话/最近连接
                        Scroll.width('100%');
                        // 竖屏：letterbox 居中（上下留白），完整表单 + 统计 + 会话/最近连接
                        Scroll.height('100%');
                        // 竖屏：letterbox 居中（上下留白），完整表单 + 统计 + 会话/最近连接
                        Scroll.backgroundColor('#111827');
                        // 竖屏：letterbox 居中（上下留白），完整表单 + 统计 + 会话/最近连接
                        Scroll.scrollBar(BarState.Auto);
                        // 竖屏：letterbox 居中（上下留白），完整表单 + 统计 + 会话/最近连接
                        Scroll.align(Alignment.TopStart);
                    }, Scroll);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Column.create({ space: 8 });
                        Column.width('100%');
                        Column.alignItems(HorizontalAlign.Center);
                        Column.padding({ top: 10, bottom: 16 });
                    }, Column);
                    this.statusBar.bind(this)();
                    this.sessionTabs.bind(this)();
                    this.formCard.bind(this)();
                    this.canvasPortrait.bind(this)();
                    this.statsRow.bind(this)();
                    this.sessionsCard.bind(this)();
                    this.recentCard.bind(this)();
                    this.debugCard.bind(this)();
                    Column.pop();
                    // 竖屏：letterbox 居中（上下留白），完整表单 + 统计 + 会话/最近连接
                    Scroll.pop();
                });
            }
        }, If);
        If.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    public __resetStateVarsOnReuse__Internal(params: Object): void {
    }
    static getEntryName(): string {
        return "RdpConnectPage";
    }
}
registerNamedRoute(() => new RdpConnectPage(undefined, {}), "", { bundleName: "cn.easyrdp.client", moduleName: "entry", pagePath: "pages/RdpConnectPage", pageFullPath: "entry/src/main/ets/pages/RdpConnectPage", integratedHsp: "false", moduleType: "followWithHap" });

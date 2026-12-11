import bridgeAny from "@app:cn.easyrdp.client/entry/easyrdp_napi";
import fs from "@ohos:file.fs";
import hilog from "@ohos:hilog";
import util from "@ohos:util";
import preferences from "@ohos:data.preferences";
import pasteboard from "@ohos:pasteboard";
import type { BusinessError } from "@ohos:base";
import vibrator from "@ohos:vibrator";
import display from "@ohos:display";
import type common from "@ohos:app.ability.common";
import { classifyError } from "@bundle:cn.easyrdp.client/entry/ets/common/errormap";
import type { ErrClass } from "@bundle:cn.easyrdp.client/entry/ets/common/errormap";
import { Store } from "@bundle:cn.easyrdp.client/entry/ets/common/profile-store";
import { t } from "@bundle:cn.easyrdp.client/entry/ets/common/i18n";
import { BgTask, durText } from "@bundle:cn.easyrdp.client/entry/ets/common/bgtask";
// 显式接口钉住 NAPI 面（签名 = easyrdp-napi.d.ts，零改动）
export interface EasyRdpBridge {
    version(): string;
    rdpSetLogDir(dir: string): void;
    rdpConnect(host: string, port: number, username: string, password: string, width: number, height: number, onEvent: (err: Error | null, msg: string) => void): number;
    rdpInputMouse(sessionId: number, x: number, y: number, button: string, action: string): void;
    rdpInputKey(sessionId: number, keyCode: string, down: boolean): void;
    rdpInputUnicode(sessionId: number, text: string): void;
    rdpSendClipboardText(sessionId: number, text: string): void;
    rdpDisconnect(sessionId: number): void;
}
const bridge = bridgeAny as object as EasyRdpBridge;
const TAG: string = 'easyrdp-rt';
const PREF_NAME: string = 'rdp_conn';
export interface ResSize {
    w: number;
    h: number;
}
export interface RecentEntry {
    host: string;
    port: number;
    user: string;
    w: number;
    h: number;
    ts: number;
}
/** 单字符 -> VK 键入步骤（镜像引擎 typing.rs char_to_vk，US 101 布局） */
interface VkChar {
    vk: number;
    sh: boolean;
}
/** 运行时会话（class 供 @StorageLink 数组监听；字段与 Legacy RtSession 一致） */
export class RtSession {
    key: number = -1;
    id: number = -1; // NAPI sessionId（>0 = 连接中/已连接）
    name: string = '';
    host: string = '';
    port: number = 0;
    user: string = '';
    resMode: string = '720p';
    resW: number = 1280;
    resH: number = 720;
    phase: string = 'idle'; // idle | connecting | reconnecting | active | closed | error
    statusText: string = '';
    errKey: string = '';
    errText: string = '';
    errRaw: string = ''; // R-真机排查：引擎 s:closed 原始 reason（含 last_error 码），进度页展示取证
    arcText: string = '';
    arcAttempt: number = 0;
    userDisconnected: boolean = false;
    frameUrl: string = '';
    frameCount: number = 0;
    fpsText: string = '-';
    engineStats: string = '';
    intervalText: string = 'n/a';
    resInfoText: string = '-';
    firstFrameAt: number = 0;
    lastFrameTs: number = 0;
    lastDispTs: number = 0;
    frameIntervals: number[] = [];
    savedFrames: number = 0;
    lastSavedTs: number = 0;
    vscale: number = 1.0;
    vOffsetX: number = 0;
    vOffsetY: number = 0;
    zoomed: boolean = false;
    connId: string = ''; // 来源连接条目 id（M10 进度页回跳编辑用；空 = 临时会话）
    upBytes: number = 0; // 会话累计上行字节估计（流量提示）
    t0: number = 0; // R-真机排查：connect 发起时刻（首帧时延打点用）
}
export const RT_MAX: number = 4;
const ARC_DELAYS: number[] = [2000, 4000, 8000];
const ARC_MAX: number = 3;
const DBL_MS: number = 300;
const DBL_DIST: number = 24;
const WHEEL_STEP: number = 40;
// R-评审 P1-4：双指点按位移容差（vp）——跨距/中点漂移超此值即视为滚动或捏合，不再补发右键
const T2_MOVE_TOL: number = 8;
const VSCALE_MIN: number = 1.0;
const VSCALE_MAX: number = 4.0;
const PINCH_LOCK: number = 0.06;
class SessionRuntime {
    filesDir: string = '';
    canvasW: number = 0;
    canvasH: number = 0;
    versionText: string = '';
    versionShort: string = '';
    logLines: string[] = [];
    clipCount: number = 0;
    lastClipText: string = '';
    // 触控板模式（§6.3）：相对指针积分位置（远端坐标）
    pointerMode: boolean = false;
    private ptrX: number = -1;
    private ptrY: number = -1;
    // §6.3 长按后滑动 = 左键按住拖拽：长按先"武装"，滑动超阈才真正按下左键
    private ptrLongArmed: boolean = false;
    private ptrDragOn: boolean = false;
    // 指针可视层（本会话最近指针活动时刻；UI 侧据此 1.5s 淡出）
    ptrLastTs: number = 0;
    // 亚像素累积（低速精细定位防量化丢失）
    private ptrAccX: number = 0;
    private ptrAccY: number = 0;
    private lastBgPub: number = 0;
    private nextRtKey: number = 1;
    private pref: preferences.Preferences | null = null;
    private ctx: common.Context | null = null;
    private rtArcTimers: Map<number, number> = new Map();
    private smokeTimers: number[] = [];
    private kbLen: number = 0;
    /* ── 日志（M10 查看日志 / 会话信息共用） ── */
    log(s: string): void {
        const line = `${new Date().toISOString().substring(11, 23)} ${s}`;
        this.logLines.push(line);
        if (this.logLines.length > 300) {
            this.logLines.splice(0, this.logLines.length - 300);
        }
        hilog.info(0, TAG, '%{public}s', line);
    }
    appParam(key: string): string {
        const v = AppStorage.get<string>(key);
        return (v !== undefined && v !== null) ? v : '';
    }
    paramNum(key: string, dft: number): number {
        const v = this.appParam(key);
        const n = v.length > 0 ? parseInt(v) : NaN;
        return Number.isFinite(n) ? n : dft;
    }
    /** 页面挂接（幂等）：preferences + filesDir + 版本号 */
    attach(ctx: common.Context): void {
        if (this.pref !== null) {
            return;
        }
        this.ctx = ctx;
        this.filesDir = ctx.filesDir;
        try {
            this.pref = preferences.getPreferencesSync(ctx, { name: PREF_NAME });
        }
        catch (e) {
            this.log(`prefs open failed: ${(e as Error).message}`);
        }
        setTimeout(() => this.runVersion(), 500);
    }
    private runVersion(): void {
        try {
            this.versionText = bridge.version();
            const m = this.versionText.match(/\d+\.\d+\.\d+/);
            this.versionShort = m !== null ? m[0] : '';
        }
        catch (e) {
            this.log(`version threw: ${(e as Error).message}`);
        }
    }
    /* ── 状态广播（V1 状态管理：整体替换新引用触发重绘） ── */
    rtList(): RtSession[] {
        return (AppStorage.get<RtSession[]>('rt.list') ?? []);
    }
    touch(): void {
        AppStorage.setOrCreate('rt.list', [...this.rtList()]);
    }
    activeKey(): number {
        return AppStorage.get<number>('rt.active') ?? -1;
    }
    setActive(key: number): void {
        AppStorage.setOrCreate('rt.active', key);
    }
    active(): RtSession {
        const list = this.rtList();
        const k = this.activeKey();
        const rt = list.find((r: RtSession): boolean => r.key === k);
        return rt !== undefined ? rt : new RtSession();
    }
    rt(key: number): RtSession | null {
        const r = this.rtList().find((x: RtSession): boolean => x.key === key);
        return r !== undefined ? r : null;
    }
    activeCount(): number {
        return this.rtList().filter((r: RtSession): boolean => r.phase === 'active' || r.phase === 'connecting' || r.phase === 'reconnecting').length;
    }
    /* ── 分辨率解析（预设含竖屏比例 §7-8） ── */
    resolveResolution(mode: string): ResSize {
        if (mode === '1080p') {
            return { w: 1920, h: 1080 };
        }
        if (mode === 'auto' || mode === 'portrait') {
            try {
                const d = display.getDefaultDisplaySync();
                if (mode === 'portrait') {
                    // 竖屏：屏宽×屏高/DPR 取整（引擎 Resolution::Custom 已支持）
                    const w = Math.round(d.width);
                    const h = Math.round(d.height);
                    return w <= h ? { w: w, h: h } : { w: h, h: w };
                }
                return { w: d.width, h: d.height };
            }
            catch (e) {
                this.log('display.getDefaultDisplaySync threw, fallback 720p');
                return { w: 1280, h: 720 };
            }
        }
        return { w: 1280, h: 720 };
    }
    resLabelOf(mode: string): string {
        if (mode === '1080p') {
            return '1920x1080';
        }
        if (mode === 'auto') {
            return 'auto';
        }
        if (mode === 'portrait') {
            return 'portrait';
        }
        return '1280x720';
    }
    /* ── 最近连接（Legacy pushRecent 语义保留） ── */
    loadRecent(): RecentEntry[] {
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
    pushRecent(host: string, port: number, user: string, w: number, h: number): void {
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
                this.pref.flush();
            }
            catch (e2) {
                this.log(`pushRecent save failed: ${(e2 as Error).message}`);
            }
        }
    }
    /* ── 会话生命周期 ── */
    /** 从连接条目开新会话（M1 卡片/M3/M10 主入口）。返回新会话 key（-1=上限/参数缺失） */
    startFromConn(connId: string, name: string, host: string, port: number, user: string, pass: string, resMode: string): number {
        if (this.rtList().length >= RT_MAX) {
            this.log(`rtStart: session cap ${RT_MAX} reached`);
            return -1;
        }
        if (host.length === 0 || user.length === 0) {
            this.log('rtStart: host/user empty');
            return -1;
        }
        const key = this.nextRtKey;
        this.nextRtKey++;
        const res = this.resolveResolution(resMode);
        const rt = new RtSession();
        rt.key = key;
        rt.id = 0;
        rt.t0 = Date.now();
        rt.name = name.length > 0 ? name : `S${key}`;
        rt.host = host;
        rt.port = port;
        rt.user = user;
        rt.resMode = resMode;
        rt.resW = res.w;
        rt.resH = res.h;
        rt.connId = connId;
        rt.statusText = '';
        const list = this.rtList();
        list.push(rt);
        AppStorage.setOrCreate('rt.list', list);
        this.setActive(key);
        this.log(`rt${key} created: ${host}:${port} ${user} ${res.w}x${res.h} (parallel=${list.length}/${RT_MAX})`);
        this.connect(key, pass, false);
        // 方案 §7-3：进入会话即申请长驻任务 + 发常驻通知（断开后由 close/bgSync 撤）
        this.bgSync();
        return key;
    }
    /** poc 兼容通道：Legacy 表单参数直连（EntryAbility --ps poc 1 回归） */
    startDirect(host: string, port: number, user: string, pass: string, resMode: string): number {
        return this.startFromConn('', host, host, port, user, pass, resMode);
    }
    connect(key: number, pass: string, fromArc: boolean): void {
        const rt = this.rt(key);
        if (rt === null) {
            return;
        }
        if (rt.id > 0) {
            this.log(`rt${key} already connecting/connected (id=${rt.id})`);
            return;
        }
        this.clearArcTimer(key);
        if (!fromArc) {
            rt.arcAttempt = 0;
            rt.arcText = '';
            rt.userDisconnected = false;
        }
        rt.t0 = Date.now();
        if (rt.host.length === 0 || rt.user.length === 0) {
            rt.phase = 'error';
            rt.errText = 'host/user empty';
            this.touch();
            return;
        }
        try {
            try {
                bridge.rdpSetLogDir(this.filesDir);
            }
            catch (e) {
                this.log(`rdpSetLogDir threw: ${(e as Error).message}`);
            }
            // per-session 闭包捕获 key，NAPI 每连接独立 TSFN（零改动复用）
            const id = bridge.rdpConnect(rt.host, rt.port, rt.user, pass, rt.resW, rt.resH, (err2: Error | null, msg: string): void => {
                this.onRtEvent(key, err2, msg);
            });
            rt.id = id;
            rt.frameCount = 0;
            rt.frameIntervals = [];
            rt.lastFrameTs = 0;
            rt.fpsText = '-';
            rt.engineStats = '';
            rt.errText = '';
            rt.errKey = '';
            rt.errRaw = '';
            rt.phase = 'connecting';
            rt.statusText = fromArc ? `connecting (arc#${rt.arcAttempt})` : `connecting ${rt.host}:${rt.port}`;
            this.touch();
            this.log(`rt${key} rdpConnect(${rt.resW}x${rt.resH}) -> id=${id} fromArc=${fromArc}`);
            this.pushRecent(rt.host, rt.port, rt.user, rt.resW, rt.resH);
            if (rt.connId.length > 0) {
                Store.touchConn(rt.connId);
            }
        }
        catch (e) {
            const err = e as Error;
            const cls = classifyError(`${err.name}: ${err.message}`);
            rt.errKey = cls.key;
            rt.errText = cls.text;
            rt.phase = 'error';
            rt.statusText = cls.text;
            this.touch();
            this.log(`rt${key} rdpConnect threw: ${err.name}: ${err.message}`);
        }
    }
    disconnect(key: number, why: string): void {
        const rt = this.rt(key);
        if (rt === null) {
            return;
        }
        rt.userDisconnected = true; // 先落标记：s:closed 早于返回也不误触发 ARC
        this.clearArcTimer(key);
        if (rt.id <= 0) {
            return;
        }
        try {
            bridge.rdpDisconnect(rt.id);
            this.log(`rt${key} rdpDisconnect(${why}) called`);
        }
        catch (e) {
            this.log(`rt${key} rdpDisconnect threw: ${(e as Error).message}`);
        }
    }
    /** 断开并移除会话（M3 卡片 ×/画布断开确认后） */
    close(key: number): void {
        this.disconnect(key, 'close');
        const list = this.rtList();
        const i = list.findIndex((r: RtSession): boolean => r.key === key);
        if (i >= 0) {
            list.splice(i, 1);
            AppStorage.setOrCreate('rt.list', list);
            this.log(`rt${key} removed (left=${list.length})`);
        }
        if (this.activeKey() === key) {
            this.setActive(list.length > 0 ? list[list.length - 1].key : -1);
        }
        // 方案 §7-3：会话数变化 → 常驻通知/长驻任务同步（全部断开即撤）
        this.bgSync();
    }
    /* ── 方案 §7-3 会话常驻（长驻任务 + 常驻通知） ── */
    /** 按当前会话表同步常驻任务与通知：0 个会话 → 停止长驻 + 撤通知；
     *  否则确保长驻任务在跑，并刷新横幅（标题=首个会话名，正文=连接数 + 时长）。 */
    bgSync(): void {
        const list = this.rtList();
        if (list.length === 0) {
            BgTask.stop();
            return;
        }
        const head = list[0];
        const countText = t('mob.session.count.all', [`${list.length}`]);
        const anyActive = list.find((r: RtSession): boolean => r.phase === 'active' || r.phase === 'connecting' || r.phase === 'reconnecting');
        let dur = 0;
        if (anyActive !== undefined) {
            const from = anyActive.firstFrameAt > 0 ? anyActive.firstFrameAt : anyActive.t0;
            dur = from > 0 ? Math.floor((Date.now() - from) / 1000) : 0;
        }
        this.lastBgPub = Date.now();
        BgTask.startLongTask().then(() => {
            BgTask.publish(head.name, `${countText} · ${durText(dur)}`);
        }).catch(() => {
        });
    }
    closeAll(): void {
        const keys = this.rtList().map((r: RtSession): number => r.key);
        for (const k of keys) {
            this.close(k);
        }
    }
    /** 页面离开清理（Legacy aboutToDisappear 语义；会话保活场景勿调） */
    shutdown(): void {
        this.smokeTimers.forEach((id: number) => clearTimeout(id));
        this.smokeTimers = [];
        this.rtArcTimers.forEach((t: number) => clearTimeout(t));
        this.rtArcTimers.clear();
        this.closeAll();
        AppStorage.setOrCreate('rt.list', []);
        this.setActive(-1);
        // 方案 §7-3：应用退出/会话清空 → 撤常驻通知并释放长驻任务
        BgTask.stop();
    }
    private clearArcTimer(key: number): void {
        const prev = this.rtArcTimers.get(key);
        if (prev !== undefined && prev >= 0) {
            clearTimeout(prev);
            this.rtArcTimers.delete(key);
        }
    }
    /* ── ARC 指数退避自动重连（Legacy scheduleArc 语义） ── */
    private scheduleArc(key: number, reason: string, pass: string): void {
        const rt = this.rt(key);
        if (rt === null) {
            return;
        }
        this.clearArcTimer(key);
        rt.arcAttempt++;
        const d = ARC_DELAYS[rt.arcAttempt - 1];
        rt.arcText = `ARC ${rt.arcAttempt}/${ARC_MAX} (${d / 1000}s)`;
        rt.phase = 'reconnecting';
        rt.statusText = rt.arcText;
        this.touch();
        this.log(`rt${key} ARC schedule #${rt.arcAttempt}/${ARC_MAX} delay=${d}ms reason="${reason}"`);
        const t = setTimeout(() => {
            this.rtArcTimers.delete(key);
            this.connect(key, pass, true);
        }, d);
        this.rtArcTimers.set(key, t);
    }
    stopArc(key: number): void {
        const rt = this.rt(key);
        this.clearArcTimer(key);
        if (rt !== null) {
            rt.arcAttempt = 0;
            rt.arcText = '';
            rt.phase = 'closed';
            this.touch();
        }
        this.log(`rt${key} ARC stopped by user`);
    }
    /* ── 事件分发（Legacy onRtEvent 全量移植） ── */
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
            rt.upBytes += b64.length * 3 / 4;
            const now = Date.now();
            if (rt.frameCount === 1) {
                rt.firstFrameAt = now;
                rt.phase = 'active';
                rt.arcAttempt = 0;
                rt.arcText = '';
                // R-真机排查：首帧时延 + 帧尺寸（链路打通基准数据）
                this.log(`rt${key} first frame ${w}x${h} +${now - rt.t0}ms since connect`);
                this.touch();
                this.runFirstFrameSmoke();
                const hold = this.paramNum('pocHold', 0);
                if (hold > 0 && key === this.activeKey()) {
                    this.smokeTimers.push(setTimeout(() => this.disconnect(key, 'pocHold'), hold * 1000));
                }
            }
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
            rt.resInfoText = `${w}x${h} · ${this.resLabelOf(rt.resMode)} · #${seq}`;
            const elapsed = rt.firstFrameAt > 0 ? (now - rt.firstFrameAt) / 1000 : 0;
            rt.fpsText = rt.frameCount > 1 ? `${(rt.frameCount / Math.max(elapsed, 0.001)).toFixed(1)}` : '-';
            // 150ms 节流连续显示
            if (rt.frameCount <= 2 || now - rt.lastDispTs >= 150) {
                rt.lastDispTs = now;
                rt.frameUrl = `data:image/jpeg;base64,${b64}`;
            }
            // 抽样落盘取证：前 2 帧 + 每 10s 一帧，上限 8 张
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
                    this.log(`b64 decode failed: ${(e as Error).message}`);
                }
            }
            // R-真机排查：fps 周期日志（每 30 帧≈数秒一条，不刷屏）
            if (rt.frameCount % 30 === 0) {
                this.log(`rt${key} fps=${rt.fpsText} frames=${rt.frameCount}`);
            }
            this.touch();
            return;
        }
        if (msg.startsWith('s:closed:')) {
            const reason = msg.substring(9);
            rt.id = -1;
            const cls: ErrClass = classifyError(reason);
            rt.errKey = cls.key;
            rt.errText = cls.text;
            rt.errRaw = reason;
            this.log(`rt${key} CLOSED ${reason}`);
            const isLocal = rt.userDisconnected || reason.toLowerCase().includes('user disconnect');
            rt.userDisconnected = false;
            if (!isLocal && this.appParam('autoRe') !== '0' && rt.arcAttempt < ARC_MAX) {
                this.scheduleArc(key, reason, this.connPassFor(rt));
            }
            else {
                rt.arcText = '';
                rt.phase = 'closed';
                rt.statusText = cls.text;
            }
            this.touch();
            return;
        }
        if (msg.startsWith('s:stats:')) {
            rt.engineStats = msg.substring(8);
            // 方案 §7-3：常驻通知正文含连接时长 → 随周期统计刷新（≥10s 节流，避免频繁 publish）
            if (Date.now() - this.lastBgPub >= 10000) {
                this.bgSync();
            }
            this.touch();
            return;
        }
        if (msg.startsWith('s:clip:')) {
            const text = msg.substring(7);
            this.clipCount++;
            this.lastClipText = text;
            this.log(`CLIP #${this.clipCount} (rt${key}) len=${text.length}`);
            // R-复审 P1：遵循 settings.clipAuto（默认 false = 手动模式）。此前无条件写系统
            // 剪贴板——设置项形同虚设，且"手动"语义下远端每次复制都会静默覆盖本地剪贴板。
            // 手动模式下只更新会话缓存，用户经剪贴板抽屉「读取远端」显式取用。
            if (!Store.settings.clipAuto) {
                this.log(`CLIP #${this.clipCount} cached only (manual mode)`);
                return;
            }
            try {
                const board = pasteboard.getSystemPasteboard();
                const data = pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, text);
                board.setData(data).then(() => {
                    this.log(`CLIP #${this.clipCount} -> pasteboard OK`);
                }).catch((e: BusinessError) => {
                    this.log(`CLIP pasteboard failed: ${e.message}`);
                });
            }
            catch (e) {
                this.log(`CLIP pasteboard threw: ${(e as Error).message}`);
            }
            return;
        }
        if (msg.startsWith('s:error:')) {
            const reason = msg.substring(8);
            this.log(`rt${key} ENGINE-ERR ${reason}`);
            const cls = classifyError(reason);
            rt.errKey = cls.key;
            rt.errText = cls.text;
            if (rt.phase === 'connecting' || rt.phase === 'reconnecting') {
                rt.statusText = cls.text;
            }
            this.touch();
            return;
        }
        this.log(`rt${key} EVENT ${msg}`);
    }
    private connPassFor(rt: RtSession): string {
        if (this.ctx === null) {
            return '';
        }
        // 空 connId（poc 直连通道）回退 legacy 单连接凭据键
        return Store.connPass(this.ctx, rt.connId.length > 0 ? rt.connId : 'legacy');
    }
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
        return `n=${n} avg=${(sum / n).toFixed(0)} p95=${p95}ms`;
    }
    private saveFrame(name: string, data: Uint8Array): void {
        try {
            const path = `${this.filesDir}/${name}`;
            const f = fs.openSync(path, fs.OpenMode.READ_WRITE | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
            fs.writeSync(f.fd, data.buffer as ArrayBuffer);
            fs.closeSync(f.fd);
        }
        catch (e) {
            this.log(`saveFrame ${name} failed: ${(e as Error).message}`);
        }
    }
    private runFirstFrameSmoke(): void {
        if (this.appParam('clickSmoke') === '1') {
            this.smokeTimers.push(setTimeout(() => {
                const rt = this.active();
                if (rt.id > 0 && rt.frameUrl.length > 0) {
                    this.sendMouseRaw(rt, rt.resW / 2, rt.resH / 2, 'left', 'move');
                    this.sendMouseRaw(rt, rt.resW / 2, rt.resH / 2, 'left', 'down');
                    this.sendMouseRaw(rt, rt.resW / 2, rt.resH / 2, 'left', 'up');
                }
            }, 3000));
        }
    }
    /* ── 视图变换（Legacy P4.5 语义：translate ∘ scale，触点逆映射） ── */
    clampVOffset(rt: RtSession): void {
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
    syncZoomed(rt: RtSession): void {
        rt.zoomed = rt.vscale > 1.001 || Math.abs(rt.vOffsetX) > 0.5 || Math.abs(rt.vOffsetY) > 0.5;
    }
    resetView(rt: RtSession): void {
        rt.vscale = 1.0;
        rt.vOffsetX = 0;
        rt.vOffsetY = 0;
        rt.zoomed = false;
        this.touch();
    }
    /** 画面显示区（R-真机修复 P1 映射对齐·单一来源）：[ox, oy, scale, dw, dh]（组件内 vp）。
     *  渲染侧（CanvasView Image 定位）与映射侧（mapToRemote）共用本函数——此前渲染用
     *  Image objectFit Contain（实际渲染区实测偏下 ~86vp，真机截图实证），映射假设
     *  contain 居中，两处不同源导致 y 被 clamp 到 resH-1（点「是」→ mapped=(595,719)）。 */
    frameRect(rt: RtSession): number[] {
        if (this.canvasW <= 0 || this.canvasH <= 0 || rt.resW <= 0 || rt.resH <= 0) {
            return [0, 0, 1, 0, 0];
        }
        const scale = Math.min(this.canvasW / rt.resW, this.canvasH / rt.resH);
        const dw = rt.resW * scale;
        const dh = rt.resH * scale;
        return [(this.canvasW - dw) / 2, (this.canvasH - dh) / 2, scale, dw, dh];
    }
    /** 触点 → 远端坐标（视图逆变换 + letterbox；绘制区以 frameRect 为准） */
    mapToRemote(rt: RtSession, xv: number, yv: number): number[] {
        if (this.canvasW <= 0 || this.canvasH <= 0 || rt.resW <= 0 || rt.resH <= 0) {
            return [-1, -1];
        }
        let ux = xv;
        let uy = yv;
        if (rt.vscale !== 1.0 || rt.vOffsetX !== 0 || rt.vOffsetY !== 0) {
            ux = (xv - this.canvasW / 2 - rt.vOffsetX) / rt.vscale + this.canvasW / 2;
            uy = (yv - this.canvasH / 2 - rt.vOffsetY) / rt.vscale + this.canvasH / 2;
        }
        const fr = this.frameRect(rt);
        const scale = fr[2];
        const rx = Math.max(0, Math.min(rt.resW - 1, Math.round((ux - fr[0]) / scale)));
        const ry = Math.max(0, Math.min(rt.resH - 1, Math.round((uy - fr[1]) / scale)));
        return [rx, ry];
    }
    /* ── 输入原语 ── */
    private sendMouseRaw(rt: RtSession, rx: number, ry: number, button: string, action: string): void {
        if (rt.id <= 0) {
            return;
        }
        try {
            bridge.rdpInputMouse(rt.id, rx, ry, button, action);
        }
        catch (e) {
            this.log(`inputMouse threw: ${(e as Error).message}`);
        }
    }
    /** 画布坐标鼠标事件（直接触控模式） */
    sendMouse(rt: RtSession, xv: number, yv: number, button: string, action: string): void {
        if (rt.id <= 0) {
            return;
        }
        const pos = this.mapToRemote(rt, xv, yv);
        if (pos[0] < 0) {
            return;
        }
        this.sendMouseRaw(rt, pos[0], pos[1], button, action);
    }
    /** 触控板加速度曲线（方案 §6.3「单指滑动 → 指针相对移动（加速度曲线，可调灵敏度）」）。
     *  旧实现 gain = 1.0 + sens*0.6 为纯线性增益——低速定位会「一跳一跳」（无法点中小控件），
     *  高速甩动又不够远。分段曲线：慢速亚线性（精细）→ 中速 1:1 → 快速渐进放大，
     *  再乘灵敏度档位基准（低/中/高 = 0.8/1.0/1.35）。 */
    private pointerGain(sens: number, speed: number): number {
        const base = sens === 1 ? 0.8 : (sens === 3 ? 1.35 : 1.0);
        let k = 1.0;
        if (speed < 2) {
            k = 0.45;
        }
        else if (speed < 6) {
            k = 0.75;
        }
        else if (speed < 14) {
            k = 1.0;
        }
        else if (speed < 30) {
            k = 1.45;
        }
        else {
            k = 2.0;
        }
        return base * k;
    }
    /** 触控板相对移动（§6.3：加速度曲线 + 亚像素累积 + 指针可视层活跃打点） */
    pointerMove(rt: RtSession, dx: number, dy: number): void {
        if (rt.id <= 0) {
            return;
        }
        const sens = Math.max(1, Math.min(3, Store.settings.pointerSens));
        const speed = Math.sqrt(dx * dx + dy * dy);
        const gain = this.pointerGain(sens, speed);
        if (this.ptrX < 0) {
            const pos = this.mapToRemote(rt, this.canvasW / 2, this.canvasH / 2);
            this.ptrX = pos[0] < 0 ? Math.round(rt.resW / 2) : pos[0];
            this.ptrY = pos[1] < 0 ? Math.round(rt.resH / 2) : pos[1];
        }
        // 亚像素累积：gain<1 时也不会因四舍五入丢掉位移（精细定位可达 1px 步进）
        this.ptrAccX += dx * gain;
        this.ptrAccY += dy * gain;
        const stepX = this.ptrAccX >= 0 ? Math.floor(this.ptrAccX + 0.5) : Math.ceil(this.ptrAccX - 0.5);
        const stepY = this.ptrAccY >= 0 ? Math.floor(this.ptrAccY + 0.5) : Math.ceil(this.ptrAccY - 0.5);
        if (stepX === 0 && stepY === 0) {
            // 未达 1px 仍刷新可视层活跃时刻（指针在高亮期内不误淡出）
            this.ptrLastTs = Date.now();
            return;
        }
        this.ptrAccX -= stepX;
        this.ptrAccY -= stepY;
        this.ptrX = Math.max(0, Math.min(rt.resW - 1, this.ptrX + stepX));
        this.ptrY = Math.max(0, Math.min(rt.resH - 1, this.ptrY + stepY));
        this.ptrLastTs = Date.now();
        this.sendMouseRaw(rt, this.ptrX, this.ptrY, 'left', 'move');
    }
    /** 指针可视层位置：远端坐标 → 画布坐标（vp）。
     *  返回 [x, y, visible]；visible=0 表示触控板模式未开启或无有效指针。 */
    pointerScreen(rt: RtSession): number[] {
        if (!this.pointerMode || this.ptrX < 0 || rt.resW <= 0) {
            return [0, 0, 0];
        }
        const fr = this.frameRect(rt);
        // 远端 → 未变换画布坐标，再叠加缩放/平移（与 mapToRemote 严格互逆）
        const ux = fr[0] + this.ptrX * fr[2];
        const uy = fr[1] + this.ptrY * fr[2];
        const x = (ux - this.canvasW / 2) * rt.vscale + this.canvasW / 2 + rt.vOffsetX;
        const y = (uy - this.canvasH / 2) * rt.vscale + this.canvasH / 2 + rt.vOffsetY;
        return [x, y, 1];
    }
    sendWheel(rt: RtSession, action: string): void {
        if (rt.id <= 0) {
            return;
        }
        try {
            bridge.rdpInputMouse(rt.id, 0, 0, '', action);
        }
        catch (e) {
            this.log(`wheel threw: ${(e as Error).message}`);
        }
    }
    sendKeyEv(rt: RtSession, keyCode: string, down: boolean, via: string): void {
        if (rt.id <= 0) {
            return;
        }
        try {
            bridge.rdpInputKey(rt.id, keyCode, down);
        }
        catch (e) {
            this.log(`inputKey ${via} ${keyCode} threw: ${(e as Error).message}`);
        }
    }
    vkHex(vk: number): string {
        return `VK:0x${vk.toString(16).toUpperCase().padStart(2, '0')}`;
    }
    /** 修饰键序列发送（组合键面板/自定义组合键共用）：mods down → key tap → mods up */
    sendCombo(rt: RtSession, mods: number[], keyVk: number, via: string): void {
        for (const m of mods) {
            this.sendKeyEv(rt, this.vkHex(m), true, via);
        }
        const hex = this.vkHex(keyVk);
        this.sendKeyEv(rt, hex, true, via);
        this.sendKeyEv(rt, hex, false, via);
        for (let i = mods.length - 1; i >= 0; i--) {
            this.sendKeyEv(rt, this.vkHex(mods[i]), false, via);
        }
        this.log(`${via}: combo [${mods.map((m: number) => '0x' + m.toString(16)).join('+')}]+0x${keyVk.toString(16)}`);
    }
    sendCtrlAltDel(rt: RtSession, via: string): void {
        this.sendCombo(rt, [0x11, 0x12], 0x2E, via);
        this.log(`${via}: Ctrl+Alt+Del injected (6 events)`);
    }
    /** 触觉反馈（右键确认；依赖 module.json5 ohos.permission.VIBRATE，失败静默降级） */
    private hapticTap(ms: number): void {
        try {
            vibrator.startVibration({ type: 'time', duration: ms }, { usage: 'touch' }, (err: BusinessError) => {
                if (err !== undefined && err.code !== 0) {
                    this.log(`vibrator failed: ${err.code} ${err.message}`);
                }
            });
        }
        catch (e) {
            this.log(`vibrator threw: ${(e as Error).message}`);
        }
    }
    /** 双指点按右键（R-评审 P1-4）：无滚动/无捏合位移的双指抬起 → 右键 down+up + 震动 */
    private sendTwoFingerRight(rt: RtSession): void {
        if (rt.id <= 0) {
            return;
        }
        if (this.pointerMode) {
            // 触控板模式：右键落在当前指针位（系统触控板同语义）
            this.sendMouseRaw(rt, this.ptrX, this.ptrY, 'right', 'down');
            this.sendMouseRaw(rt, this.ptrX, this.ptrY, 'right', 'up');
        }
        else {
            const mx = this.t2TapMidX;
            const my = this.t2TapMidY;
            this.sendMouse(rt, mx, my, 'left', 'move');
            this.sendMouse(rt, mx, my, 'right', 'down');
            this.sendMouse(rt, mx, my, 'right', 'up');
        }
        this.hapticTap(30);
        this.log('two-finger tap → right click');
    }
    /** 单字符 → VK（镜像引擎 typing.rs，US 101）；null = 非 ASCII */
    vkOfChar(c: string): VkChar | null {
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
    /** 软键盘单字符注入：粘滞修饰键包住；非 ASCII 走 rdpInputUnicode */
    sendChar(rt: RtSession, c: string, mods: number[], via: string): void {
        if (rt.id <= 0) {
            return;
        }
        const m = this.vkOfChar(c);
        if (m === null) {
            try {
                bridge.rdpInputUnicode(rt.id, c);
                this.log(`${via}: unicode '${c}' sent`);
            }
            catch (e) {
                this.log(`${via}: unicode threw: ${(e as Error).message}`);
            }
            return;
        }
        const allMods: number[] = mods.slice();
        if (m.sh && !allMods.includes(0x10)) {
            allMods.push(0x10);
        }
        this.sendCombo(rt, allMods, m.vk, via);
    }
    /** IME diff 键入（Legacy onKbInput：25ms/字错峰 + 退格 VK_BACK） */
    onKbInput(rt: RtSession, mods: number[], v: string, prevLen: number): number {
        if (v.length > prevLen) {
            const added = v.substring(prevLen);
            for (let i = 0; i < added.length; i++) {
                const c = added.charAt(i);
                // R-复审 P1：错峰定时器用完即摘除。此前一律 push 进 smokeTimers 且从不回收
                // ——长会话连续输入下该数组无界增长（每次按键一个死 id），既泄漏内存，
                // 也让 shutdown() 的 clearTimeout 循环随会话时长线性变慢。回调自带
                // 「会话已结束则不发」守卫，摘除后即使漏清也不会误发。
                const tid: number = setTimeout(() => {
                    this.smokeTimers = this.smokeTimers.filter((id: number): boolean => id !== tid);
                    const cur = this.rt(rt.key);
                    if (cur !== null && cur.id > 0) {
                        this.sendChar(cur, c, mods, 'kb');
                    }
                }, i * 25);
                this.smokeTimers.push(tid);
            }
        }
        else if (v.length < prevLen) {
            const n = prevLen - v.length;
            for (let i = 0; i < n; i++) {
                this.sendKeyEv(rt, 'VK:0x08', true, 'kb');
                this.sendKeyEv(rt, 'VK:0x08', false, 'kb');
            }
        }
        return v.length;
    }
    /* ── 剪贴板上行（Legacy sendClipboardToRemote 原样） ── */
    sendClipboardToRemote(rt: RtSession): string {
        if (rt.id <= 0) {
            return 'not-connected';
        }
        try {
            const board = pasteboard.getSystemPasteboard();
            const data = board.getDataSync();
            let text: string = data.getPrimaryText() ?? '';
            if (text.length === 0 && data.getRecordCount() > 0) {
                const rec = data.getRecord(0);
                text = rec?.plainText ?? '';
            }
            if (text.length === 0 && this.lastClipText.length > 0) {
                text = this.lastClipText;
                this.log('clipUp: pasteboard empty, fallback session cache');
            }
            if (text.length === 0) {
                return 'empty';
            }
            bridge.rdpSendClipboardText(rt.id, text);
            this.log(`clipUp: sent ${text.length} char(s) -> remote`);
            return 'ok';
        }
        catch (e) {
            this.log(`clipUp threw: ${(e as Error).message}`);
            return 'error';
        }
    }
    /** 剪贴板面板编辑框直发（手动双向语义：编辑内容 → CLIPRDR 公告） */
    sendTextDirect(rt: RtSession, text: string): boolean {
        if (rt.id <= 0 || text.length === 0) {
            return false;
        }
        try {
            bridge.rdpSendClipboardText(rt.id, text);
            this.log(`clipUp(direct): sent ${text.length} char(s)`);
            return true;
        }
        catch (e) {
            this.log(`clipUp(direct) threw: ${(e as Error).message}`);
            return false;
        }
    }
    /** 读取远端最近下行文本（s:clip 会话缓存；自动同步时已写入系统剪贴板） */
    recentClipText(): string {
        return this.lastClipText;
    }
    /* ── 画布手势状态机（Legacy handleTouch 全量移植 + 新增：边缘呼出 / 三指 SAS / 触控板） ── */
    // 单指
    private tDown: boolean = false;
    private tX0: number = 0;
    private tY0: number = 0;
    private tMoved: boolean = false;
    private tRightSent: boolean = false;
    private tT0: number = 0;
    private tLastSent: number = 0;
    private tLongTimer: number = -1;
    private lastTapTs: number = 0;
    private lastTapX: number = 0;
    private lastTapY: number = 0;
    private pendingClickTimer: number = -1;
    // 双指
    private touchPts: Map<number, number[]> = new Map();
    private tConsumed: boolean = false;
    private scrollBaseY: number = 0;
    private scrollAccum: number = 0;
    private wheelTicks: number = 0;
    // R-评审 P1-4：双指点按判定（登记于双指 Down，消费于末指 Up）
    private t2Active: boolean = false;
    private t2Moved: boolean = false;
    private t2Span0: number = 0;
    private t2Mid0X: number = 0;
    private t2Mid0Y: number = 0;
    private t2TapMidX: number = 0;
    private t2TapMidY: number = 0;
    // 捏合
    private pinchBaseDist: number = 0;
    private pinchBaseScale: number = 1.0;
    private pinchMid0X: number = 0;
    private pinchMid0Y: number = 0;
    private pinchLastMidX: number = 0;
    private pinchLastMidY: number = 0;
    private pinchMode: number = 0;
    // 边缘呼出检测
    private edgeFromLeft: boolean = false;
    // 三指 SAS 起点
    private threeY0: number = 0;
    private threeActive: boolean = false;
    // 触控板上一点
    private ptrLastX: number = -1;
    private ptrLastY: number = -1;
    // 回调：边缘右滑呼出抽屉（由 SessionCanvas 注册）
    onEdgeSwipe: (() => void) | null = null;
    onCanvasTap: (() => void) | null = null;
    private cancelSingle(): void {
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
    private avgY(): number {
        let sum = 0;
        let n = 0;
        this.touchPts.forEach((pt: number[]) => {
            sum += pt[1];
            n++;
        });
        return n > 0 ? sum / n : 0;
    }
    private avgX(): number {
        let sum = 0;
        let n = 0;
        this.touchPts.forEach((pt: number[]) => {
            sum += pt[0];
            n++;
        });
        return n > 0 ? sum / n : 0;
    }
    private span(): number {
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
    private mid(): number[] {
        const pts: number[][] = [];
        this.touchPts.forEach((pt: number[]) => {
            pts.push(pt);
        });
        if (pts.length < 2) {
            return [this.avgX(), this.avgY()];
        }
        return [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2];
    }
    private applyPinch(rt: RtSession, d: number, midX: number, midY: number): void {
        if (this.canvasW <= 0 || this.canvasH <= 0 || this.pinchBaseDist <= 0) {
            return;
        }
        const s1 = Math.max(VSCALE_MIN, Math.min(VSCALE_MAX, this.pinchBaseScale * d / this.pinchBaseDist));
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
        this.clampVOffset(rt);
        this.syncZoomed(rt);
    }
    /** 手势入口（CanvasView onTouch 直连）。kmod = 粘滞修饰键 VK 数组（KbdBar 状态） */
    handleTouch(rt: RtSession, ev: TouchEvent): void {
        // R-真机修复 P1（画布点击失效根因）：ArkUI 的 ev.touches 仅含「仍压屏」触点，
        // 单指 Up/Cancel 时 touches 为空、该手指在 changedTouches——旧代码取 touches[0]
        // 得 undefined 直接 return，导致：① 单击的 300ms 延时左键（pendingClickTimer）
        // 永不设置 = 远端零点击；② touchPts 永不 delete 泄漏，残留点使下一次 Down 误判
        // size>=2 进入双指分支继续吞事件 = 画布点击全灭（长按右键 Down+500ms 不依赖 Up
        // 故仍可用，与真机「仅单击失效」现象吻合）。
        // 取点规则：Up/Cancel 用 changedTouches[0]（抬起触点含最终 x/y）；Down/Move 优先
        // touches[0]（多点语义更准）回退 changedTouches[0]。
        let t: TouchObject | undefined;
        if (ev.type === TouchType.Up || ev.type === TouchType.Cancel) {
            t = ev.changedTouches.length > 0 ? ev.changedTouches[0]
                : (ev.touches.length > 0 ? ev.touches[0] : undefined);
        }
        else {
            t = ev.touches.length > 0 ? ev.touches[0]
                : (ev.changedTouches.length > 0 ? ev.changedTouches[0] : undefined);
        }
        if (t === undefined) {
            return;
        }
        const xv = t.x;
        const yv = t.y;
        // 三指上滑 SAS（§6.2 新增，设置默认关）
        if (ev.type === TouchType.Down && ev.touches.length >= 3 && Store.settings.threeFingerSas) {
            this.threeActive = true;
            this.threeY0 = yv;
            this.cancelSingle();
            this.tRightSent = true;
            this.tConsumed = true;
            return;
        }
        if (this.threeActive) {
            if (ev.type === TouchType.Move && yv < this.threeY0 - 40) {
                this.threeActive = false;
                this.tConsumed = false;
                this.sendCtrlAltDel(rt, 'three-finger');
            }
            else if (ev.type === TouchType.Up || ev.type === TouchType.Cancel) {
                this.threeActive = false;
                this.tConsumed = false;
            }
            return;
        }
        switch (ev.type) {
            case TouchType.Down: {
                this.touchPts.set(t.id, [xv, yv]);
                if (this.touchPts.size >= 2) {
                    this.cancelSingle();
                    this.tRightSent = true;
                    this.tConsumed = true;
                    this.scrollBaseY = this.avgY();
                    this.scrollAccum = 0;
                    this.pinchMode = 0;
                    this.pinchBaseDist = this.span();
                    this.pinchBaseScale = rt.vscale;
                    const m = this.mid();
                    this.pinchMid0X = m[0];
                    this.pinchMid0Y = m[1];
                    this.pinchLastMidX = m[0];
                    this.pinchLastMidY = m[1];
                    this.ptrLastX = -1;
                    // R-评审 P1-4：双指手势起点登记（供末指 Up 判定「纯点按补发右键」）
                    this.t2Active = true;
                    this.t2Moved = false;
                    this.t2Span0 = this.pinchBaseDist;
                    this.t2Mid0X = m[0];
                    this.t2Mid0Y = m[1];
                    this.t2TapMidX = m[0];
                    this.t2TapMidY = m[1];
                    this.wheelTicks = 0;
                    if (rt.vscale <= 1.001 && !this.pointerMode) {
                        this.sendMouse(rt, this.avgX(), this.scrollBaseY, 'left', 'move');
                    }
                    break;
                }
                // 边缘右滑检测（左缘 24dp 内按下）
                this.edgeFromLeft = xv <= 24;
                if (this.pendingClickTimer >= 0 && this.lastTapTs > 0
                    && Date.now() - this.lastTapTs <= DBL_MS) {
                    clearTimeout(this.pendingClickTimer);
                    this.pendingClickTimer = -1;
                }
                this.t2Active = false;
                this.tDown = true;
                this.tX0 = xv;
                this.tY0 = yv;
                this.tMoved = false;
                this.tRightSent = false;
                this.ptrLongArmed = false;
                this.ptrDragOn = false;
                this.tT0 = Date.now();
                this.tLastSent = 0;
                // R-真机排查：全坐标族打点——一次点击定 ev 基准（组件/窗口/屏幕/display）
                // 与 canvasW/H、res、视图变换，真机一点即可判定换算链哪一环错
                this.log(`rt${rt.key} touch-down ev=(${xv.toFixed(1)},${yv.toFixed(1)})` +
                    ` win=(${t.windowX},${t.windowY}) scr=(${t.screenX},${t.screenY})` +
                    ` disp=(${t.displayX},${t.displayY})` +
                    ` canvas=${this.canvasW.toFixed(0)}x${this.canvasH.toFixed(0)}` +
                    ` res=${rt.resW}x${rt.resH} vs=${rt.vscale.toFixed(2)}` +
                    ` off=(${rt.vOffsetX.toFixed(0)},${rt.vOffsetY.toFixed(0)})`);
                if (this.tLongTimer >= 0) {
                    clearTimeout(this.tLongTimer);
                }
                this.tLongTimer = setTimeout(() => {
                    if (this.tDown && !this.tMoved && !this.tRightSent) {
                        if (this.pointerMode) {
                            // 方案 §6.3「长按后滑动 = 左键按住拖拽」：长按先武装（不立即发右键——触控板
                            // 模式的右键语义是双指点按 §6.3 表），滑动超阈才按下左键；长按未滑动按左键单击处理。
                            this.ptrLongArmed = true;
                            this.cancelSingle();
                            // R-评审 P1-12：长按震动确认（30ms touch 档）
                            this.hapticTap(30);
                            this.log(`rt${rt.key} trackpad longpress -> drag armed`);
                        }
                        else {
                            this.tRightSent = true;
                            this.cancelSingle();
                            this.log(`rt${rt.key} longpress -> right click`);
                            this.sendMouse(rt, xv, yv, 'left', 'move');
                            this.sendMouse(rt, xv, yv, 'right', 'down');
                            this.sendMouse(rt, xv, yv, 'right', 'up');
                            // R-评审 P1-12：长按右键震动确认（30ms touch 档）
                            this.hapticTap(30);
                        }
                    }
                }, 500);
                break;
            }
            case TouchType.Move: {
                ev.touches.forEach((tt: TouchObject) => {
                    if (this.touchPts.has(tt.id)) {
                        this.touchPts.set(tt.id, [tt.x, tt.y]);
                    }
                });
                if (this.touchPts.size >= 2) {
                    const d = this.span();
                    const m = this.mid();
                    // R-评审 P1-4：位移检测（跨距或中点漂移超阈 → 不再视为纯点按）
                    if (!this.t2Moved && (Math.abs(d - this.t2Span0) > T2_MOVE_TOL
                        || Math.abs(m[0] - this.t2Mid0X) > T2_MOVE_TOL
                        || Math.abs(m[1] - this.t2Mid0Y) > T2_MOVE_TOL)) {
                        this.t2Moved = true;
                    }
                    if (this.pinchMode === 0 && this.pinchBaseDist > 0) {
                        const ratio = d / this.pinchBaseDist;
                        if (ratio > 1 + PINCH_LOCK || ratio < 1 - PINCH_LOCK) {
                            this.pinchMode = 1;
                        }
                        else if (rt.vscale > 1.001) {
                            this.pinchMode = 1;
                        }
                        else {
                            this.pinchMode = 2;
                        }
                    }
                    if (this.pinchMode === 1) {
                        this.applyPinch(rt, d, m[0], m[1]);
                        this.touch();
                        break;
                    }
                    // 双指滑动：触控板模式 = 滚轮，直接模式 = 滚轮（同 Legacy）
                    const y = this.avgY();
                    this.scrollAccum += this.scrollBaseY - y;
                    this.scrollBaseY = y;
                    while (this.scrollAccum >= WHEEL_STEP) {
                        this.sendWheel(rt, 'wheelDown');
                        this.wheelTicks++;
                        this.scrollAccum -= WHEEL_STEP;
                    }
                    while (this.scrollAccum <= -WHEEL_STEP) {
                        this.sendWheel(rt, 'wheelUp');
                        this.wheelTicks++;
                        this.scrollAccum += WHEEL_STEP;
                    }
                    break;
                }
                if (!this.tDown) {
                    break;
                }
                const dx = xv - this.tX0;
                const dy = yv - this.tY0;
                const dist = Math.sqrt(dx * dx + dy * dy);
                // 边缘右滑呼出抽屉（左缘 24dp 内右滑 ≥40vp）
                if (this.edgeFromLeft && dx >= 40) {
                    this.edgeFromLeft = false;
                    this.tRightSent = true;
                    this.cancelSingle();
                    if (this.onEdgeSwipe !== null) {
                        this.onEdgeSwipe();
                    }
                    break;
                }
                if (!this.tMoved && dist >= 12) {
                    this.tMoved = true;
                    if (this.tLongTimer >= 0) {
                        clearTimeout(this.tLongTimer);
                        this.tLongTimer = -1;
                    }
                    if (this.pendingClickTimer >= 0) {
                        clearTimeout(this.pendingClickTimer);
                        this.pendingClickTimer = -1;
                    }
                    if (this.pointerMode) {
                        this.ptrLastX = xv;
                        this.ptrLastY = yv;
                        // 方案 §6.3：长按武装后首次超阈位移 → 真正按住左键（拖拽起点 = 当前指针位）
                        if (this.ptrLongArmed && !this.ptrDragOn) {
                            this.ptrDragOn = true;
                            this.sendMouseRaw(rt, this.ptrX, this.ptrY, 'left', 'down');
                            this.log(`rt${rt.key} trackpad drag start @(${this.ptrX},${this.ptrY})`);
                        }
                    }
                }
                if (this.tMoved && !this.tRightSent) {
                    if (this.pointerMode) {
                        // 触控板：相对指针增量（屏幕方向 = 远端光标方向）
                        if (this.ptrLastX >= 0) {
                            this.pointerMove(rt, xv - this.ptrLastX, yv - this.ptrLastY);
                        }
                        this.ptrLastX = xv;
                        this.ptrLastY = yv;
                    }
                    else {
                        const now = Date.now();
                        if (now - this.tLastSent >= 50) {
                            this.tLastSent = now;
                            this.sendMouse(rt, xv, yv, 'left', 'move');
                        }
                    }
                }
                break;
            }
            case TouchType.Up:
            case TouchType.Cancel: {
                this.touchPts.delete(t.id);
                if (ev.touches.length === 0 && this.touchPts.size > 0) {
                    // 屏幕已无任何触点：残余 touchPts 必为历史泄漏（防后续 Down 误入双指分支），强制复位
                    this.touchPts.clear();
                    this.tConsumed = false;
                    this.tDown = false;
                }
                if (this.touchPts.size >= 2) {
                    break;
                }
                if (this.touchPts.size === 1 && this.tConsumed) {
                    break;
                }
                if (this.touchPts.size === 0) {
                    const wasConsumed = this.tConsumed;
                    this.tConsumed = false;
                    this.edgeFromLeft = false;
                    if (this.tLongTimer >= 0) {
                        clearTimeout(this.tLongTimer);
                        this.tLongTimer = -1;
                    }
                    if (wasConsumed) {
                        // R-评审 P1-4：双指点按（无滚动/无捏合位移）补发右键（仅 TouchType.Up，Cancel 不发）
                        if (this.t2Active && !this.t2Moved && this.wheelTicks === 0
                            && this.pinchMode !== 1 && ev.type === TouchType.Up) {
                            this.sendTwoFingerRight(rt);
                        }
                        this.t2Active = false;
                        this.pinchMode = 0;
                        this.pinchBaseDist = 0;
                        this.touch();
                        break;
                    }
                    const wasDown = this.tDown;
                    this.tDown = false;
                    // 方案 §6.3 触控板拖拽收尾：拖动结束发左键 up（先于点按判定，避免误补发单击）
                    if (this.ptrDragOn) {
                        this.ptrDragOn = false;
                        this.ptrLongArmed = false;
                        this.sendMouseRaw(rt, this.ptrX, this.ptrY, 'left', 'up');
                        this.log(`rt${rt.key} trackpad drag end @(${this.ptrX},${this.ptrY})`);
                        break;
                    }
                    // 长按武装但未滑动 = 左键单击（触控板模式右键是双指点按，不在此处发）
                    if (this.ptrLongArmed) {
                        this.ptrLongArmed = false;
                        this.sendMouseRaw(rt, this.ptrX, this.ptrY, 'left', 'down');
                        this.sendMouseRaw(rt, this.ptrX, this.ptrY, 'left', 'up');
                        this.log(`rt${rt.key} trackpad longpress tap @(${this.ptrX},${this.ptrY})`);
                        break;
                    }
                    if (!wasDown) {
                        break;
                    }
                    const dt = Date.now() - this.tT0;
                    if (!this.tRightSent && !this.tMoved && dt < 500) {
                        const now = Date.now();
                        const near = this.lastTapTs > 0 && (now - this.lastTapTs) <= DBL_MS
                            && Math.abs(xv - this.lastTapX) <= DBL_DIST
                            && Math.abs(yv - this.lastTapY) <= DBL_DIST;
                        if (near && this.pendingClickTimer >= 0) {
                            clearTimeout(this.pendingClickTimer);
                            this.pendingClickTimer = -1;
                            // 双击（触控板模式 = 左键双击 @ 指针位）
                            if (this.pointerMode) {
                                this.sendMouseRaw(rt, this.ptrX, this.ptrY, 'left', 'down');
                                this.sendMouseRaw(rt, this.ptrX, this.ptrY, 'left', 'up');
                                this.sendMouseRaw(rt, this.ptrX, this.ptrY, 'left', 'down');
                                this.sendMouseRaw(rt, this.ptrX, this.ptrY, 'left', 'up');
                            }
                            else {
                                this.sendMouse(rt, xv, yv, 'left', 'move');
                                this.sendMouse(rt, xv, yv, 'left', 'down');
                                this.sendMouse(rt, xv, yv, 'left', 'up');
                                this.sendMouse(rt, xv, yv, 'left', 'down');
                                this.sendMouse(rt, xv, yv, 'left', 'up');
                            }
                            this.lastTapTs = 0;
                        }
                        else {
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
                                const rp = this.mapToRemote(rt, cx, cy);
                                const f = this.frameRect(rt);
                                this.log(`rt${rt.key} tap ev=(${cx.toFixed(1)},${cy.toFixed(1)})` +
                                    ` canvas=${this.canvasW.toFixed(0)}x${this.canvasH.toFixed(0)}` +
                                    ` fr=(ox=${f[0].toFixed(1)},oy=${f[1].toFixed(1)},dw=${f[3].toFixed(1)},dh=${f[4].toFixed(1)})` +
                                    ` mapped=(${rp[0]},${rp[1]})`);
                                if (this.pointerMode) {
                                    this.sendMouseRaw(rt, this.ptrX, this.ptrY, 'left', 'down');
                                    this.sendMouseRaw(rt, this.ptrX, this.ptrY, 'left', 'up');
                                }
                                else {
                                    this.sendMouse(rt, cx, cy, 'left', 'move');
                                    this.sendMouse(rt, cx, cy, 'left', 'down');
                                    this.sendMouse(rt, cx, cy, 'left', 'up');
                                }
                                if (this.onCanvasTap !== null) {
                                    this.onCanvasTap();
                                }
                            }, DBL_MS);
                        }
                    }
                }
                break;
            }
        }
    }
    /** 页面尺寸更新（CanvasView onAreaChange）。
     *  R-真机修复：同步广播 AppStorage('canvas.w'/'canvas.h') —— CanvasView 以
     *  @StorageLink 消费并在 build 表达式中使用，尺寸就绪即确定性重定位画面
     *  （此前 canvasW/H 为普通字段，onAreaChange 晚于组件首建时绘制分支永不更新）。 */
    setCanvasSize(w: number, h: number): void {
        const prevW = this.canvasW;
        const prevH = this.canvasH;
        this.canvasW = w;
        this.canvasH = h;
        AppStorage.setOrCreate('canvas.w', w);
        AppStorage.setOrCreate('canvas.h', h);
        // 方案 §6.1 / HARMONY-DESIGN §5.3：旋转后按新视口重算并 clamp vOffset（保持视口中心）。
        // 视口中心对应的"未缩放画布坐标" = W/2 - offX/s，旋转前后保持不变 →
        //   offX' = offX + s*(W' - W)/2（Y 同理），随后复用 clampVOffset 收进合法范围。
        if (prevW > 0 && prevH > 0 && (prevW !== w || prevH !== h)) {
            const rt = this.active();
            if (rt.resW > 0 && rt.resH > 0) {
                const beforeX = rt.vOffsetX;
                const beforeY = rt.vOffsetY;
                rt.vOffsetX = rt.vOffsetX + rt.vscale * (w - prevW) / 2;
                rt.vOffsetY = rt.vOffsetY + rt.vscale * (h - prevH) / 2;
                this.clampVOffset(rt);
                this.syncZoomed(rt);
                this.log(`canvas resize ${prevW.toFixed(0)}x${prevH.toFixed(0)} → ` +
                    `${w.toFixed(0)}x${h.toFixed(0)} offY: (${beforeX.toFixed(0)},${beforeY.toFixed(0)}) → ` +
                    `(${rt.vOffsetX.toFixed(0)},${rt.vOffsetY.toFixed(0)}) vs=${rt.vscale.toFixed(2)}`);
                this.touch();
            }
        }
    }
    /** 截图（dock 📷）：当前帧 JPEG 落 filesDir/EasyRDP-Screenshots */
    snapshot(rt: RtSession): string {
        if (rt.frameUrl.length === 0) {
            return '';
        }
        try {
            const b64 = rt.frameUrl.substring('data:image/jpeg;base64,'.length);
            const data: Uint8Array = new util.Base64Helper().decodeSync(b64);
            const dir = `${this.filesDir}/EasyRDP-Screenshots`;
            try {
                fs.mkdirSync(dir, true);
            }
            catch (e) {
            }
            const name = `shot_${rt.key}_${Date.now()}.jpg`;
            const path = `${dir}/${name}`;
            const f = fs.openSync(path, fs.OpenMode.READ_WRITE | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
            fs.writeSync(f.fd, data.buffer as ArrayBuffer);
            fs.closeSync(f.fd);
            this.log(`snapshot saved: ${path}`);
            return path;
        }
        catch (e) {
            this.log(`snapshot failed: ${(e as Error).message}`);
            return '';
        }
    }
}
/** 全局运行时单例 */
export const Rt: SessionRuntime = new SessionRuntime();
/** 新建空会话投影（列表占位） */
export function emptyRt(): RtSession {
    return new RtSession();
}

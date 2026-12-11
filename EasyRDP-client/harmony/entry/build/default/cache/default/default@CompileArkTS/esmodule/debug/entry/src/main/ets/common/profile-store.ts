import preferences from "@ohos:data.preferences";
import type common from "@ohos:app.ability.common";
import hilog from "@ohos:hilog";
import { getSecure, getSecureAuthed, setSecure } from "@bundle:cn.easyrdp.client/entry/ets/common/securestore";
import { confirm as bioConfirm } from "@bundle:cn.easyrdp.client/entry/ets/common/biometric";
const TAG: string = 'profile-store';
const PREF_NAME: string = 'rdp_conn';
/** 网关配置（桌面网关区字段对齐） */
export interface GatewayCfg {
    enabled: boolean;
    addr: string; // wss://gw 或 host:port
    mode: string; // token | password
    token: string;
    otp: string;
    backupAddrs: string[];
    tofu: boolean;
    fp: string; // 固定指纹（gw.fp.* 语义）
}
/** 端口敲门配置（桌面敲门区字段对齐） */
export interface KnockCfg {
    preCmd: string; // preConnectCommand
    knockd: string; // knockd 序列（逗号分隔端口）
    spaKey: string; // fwknop SPA 密钥
}
/** 高级配置 */
export interface AdvCfg {
    colorDepth: number; // 32 | 24 | 16
    clipboard: boolean;
    postCmd: string; // 连接后命令
}
/** 连接条目（M1 卡片 / M2 表单） */
export interface ConnEntry {
    id: string;
    name: string;
    host: string;
    port: number;
    user: string;
    resMode: string; // 720p | 1080p | auto | portrait
    color: number; // 分组色索引 0..7（无分组时继承组色）
    groupId: string; // '' = 无分组
    fav: boolean;
    gw: GatewayCfg;
    knock: KnockCfg;
    adv: AdvCfg;
    lastTs: number; // 最近成功连接时间（状态点语义）
}
/** 分组（8 色标记，parent 支持 3 层树） */
export interface GroupEntry {
    id: string;
    name: string;
    color: number;
    parent: string;
}
/** 模板（M5；凭据剥离语义：不存密码） */
export interface TemplateEntry {
    id: string;
    name: string;
    host: string;
    port: number;
    user: string;
    resMode: string;
    src: string; // manual | import | conn:<id>
    ts: number;
}
/** 自定义组合键（桌面 customCombos 同源：修饰键 + 主键 VK 序列） */
export interface CustomCombo {
    id: string;
    name: string;
    mods: number[]; // VK 码（0x11 Ctrl 0x12 Alt 0x10 Shift 0x5B Win）
    key: number; // 主键 VK
}
/** 设置（M7） */
export interface AppSettings {
    theme: string; // dark | light | system
    accent: string; // a1 | a2 | a3
    lang: string;
    clipAuto: boolean; // 剪贴板自动同步（默认手动=false）
    fpsBadge: boolean;
    cellWarn: boolean; // 蜂窝网络提醒
    threeFingerSas: boolean;
    pointerSens: number; // 触控板灵敏度 1..3
    gwDefault: string; // R-评审 P1-13：默认网关地址（设置页持久化，连接表单预填）
    // 方案 §7-4 生物识别锁两档（默认关；旧版本 settings.v1 无此字段 → 解析为 false，向后兼容）
    bioStart: boolean; // ① 启动闸门：未通过不进主界面
    bioCreds: boolean; // ② 查看凭据 + 连接前校验（Asset AUTH_TYPE 随之切 ANY）
    cellOnce: boolean; // 蜂窝提醒"不再提醒"（§7-6；首次非 Wi-Fi 连接弹一次）
}
function nowId(prefix: string): string {
    return `${prefix}_${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`;
}
function defaultGw(): GatewayCfg {
    return {
        enabled: false, addr: '', mode: 'token', token: '', otp: '',
        backupAddrs: [], tofu: true, fp: ''
    };
}
function defaultKnock(): KnockCfg {
    return { preCmd: '', knockd: '', spaKey: '' };
}
function defaultAdv(): AdvCfg {
    return { colorDepth: 32, clipboard: true, postCmd: '' };
}
/** 解析 JSON 池兜底（字段级容错，坏数据弃用该池不崩页面） */
function parsePool<T>(s: string): T[] {
    try {
        const arr: object[] = JSON.parse(s) as object[];
        return Array.isArray(arr) ? arr as T[] : [];
    }
    catch (e) {
        return [];
    }
}
class ProfileStoreService {
    private pref: preferences.Preferences | null = null;
    conns: ConnEntry[] = [];
    groups: GroupEntry[] = [];
    templates: TemplateEntry[] = [];
    combos: CustomCombo[] = [];
    collapsed: Map<string, boolean> = new Map();
    settings: AppSettings = {
        theme: 'dark', accent: 'a1', lang: '', clipAuto: false, fpsBadge: true,
        cellWarn: true, threeFingerSas: false, pointerSens: 2, gwDefault: '',
        bioStart: false, bioCreds: false, cellOnce: false
    };
    fingerprints: string[] = []; // gw.fp.* 已固定指纹列表
    /** 页面 aboutToAppear 时挂接 context（幂等） */
    init(ctx: common.Context): void {
        if (this.pref !== null) {
            return;
        }
        try {
            this.pref = preferences.getPreferencesSync(ctx, { name: PREF_NAME });
        }
        catch (e) {
            hilog.error(0, TAG, 'prefs open failed: %{public}s', (e as Error).message);
            return;
        }
        this.conns = parsePool(this.pref.getSync('rdp.conns', '[]') as string);
        this.groups = parsePool(this.pref.getSync('rdp.groups', '[]') as string);
        this.templates = parsePool(this.pref.getSync('rdp.templates', '[]') as string);
        this.combos = parsePool(this.pref.getSync('combo.custom', '[]') as string);
        this.fingerprints = parsePool(this.pref.getSync('gw.fps', '[]') as string);
        const coll: [
            string,
            boolean
        ][] = parsePool(this.pref.getSync('ui.collapsed', '[]') as string);
        this.collapsed = new Map();
        for (const pair of coll) {
            if (pair.length === 2) {
                this.collapsed.set(pair[0], pair[1]);
            }
        }
        try {
            const sObj: object = JSON.parse(this.pref.getSync('settings.v1', JSON.stringify(this.settings)) as string) as object;
            const loaded = sObj as AppSettings;
            this.settings = {
                theme: typeof loaded.theme === 'string' ? loaded.theme : 'dark',
                accent: typeof loaded.accent === 'string' ? loaded.accent : 'a1',
                lang: typeof loaded.lang === 'string' ? loaded.lang : '',
                clipAuto: loaded.clipAuto === true,
                fpsBadge: loaded.fpsBadge !== false,
                cellWarn: loaded.cellWarn !== false,
                threeFingerSas: loaded.threeFingerSas === true,
                pointerSens: typeof loaded.pointerSens === 'number' ? loaded.pointerSens : 2,
                gwDefault: typeof loaded.gwDefault === 'string' ? loaded.gwDefault : '',
                // 方案 §7-4 / §7-6：新字段缺省即关闭（老版本 settings.v1 无这些键 → 保持默认，向后兼容）
                bioStart: loaded.bioStart === true,
                bioCreds: loaded.bioCreds === true,
                cellOnce: loaded.cellOnce === true
            };
        }
        catch (e) {
        }
        this.migrateLegacy();
        this.bump();
    }
    /** 老版本单连接配置迁移（rdp.host 非空且无 conns 时建 legacy 条目，幂等） */
    private migrateLegacy(): void {
        if (this.pref === null) {
            return;
        }
        const legacyHost = (this.pref.getSync('rdp.host', '') as string) ?? '';
        if (legacyHost.length === 0 || this.conns.length > 0) {
            return;
        }
        const legacyPort = parseInt(this.pref.getSync('rdp.port', '3389') as string);
        const entry: ConnEntry = {
            id: 'legacy',
            name: legacyHost,
            host: legacyHost,
            port: Number.isFinite(legacyPort) && legacyPort > 0 ? legacyPort : 3389,
            user: (this.pref.getSync('rdp.user', '') as string) ?? '',
            resMode: (this.pref.getSync('rdp.res', '720p') as string) ?? '720p',
            color: 0, groupId: '', fav: false,
            gw: defaultGw(), knock: defaultKnock(), adv: defaultAdv(),
            lastTs: 0
        };
        this.conns = [entry].concat(this.conns);
        this.persistConns();
        hilog.info(0, TAG, 'legacy conn migrated: %{public}s', legacyHost);
    }
    private persistConns(): void {
        if (this.pref !== null) {
            this.pref.putSync('rdp.conns', JSON.stringify(this.conns));
            this.pref.flush();
        }
    }
    private persistGroups(): void {
        if (this.pref !== null) {
            this.pref.putSync('rdp.groups', JSON.stringify(this.groups));
            this.pref.flush();
        }
    }
    private persistTemplates(): void {
        if (this.pref !== null) {
            this.pref.putSync('rdp.templates', JSON.stringify(this.templates));
            this.pref.flush();
        }
    }
    private persistCombos(): void {
        if (this.pref !== null) {
            this.pref.putSync('combo.custom', JSON.stringify(this.combos));
            this.pref.flush();
        }
    }
    private persistSettings(): void {
        if (this.pref !== null) {
            this.pref.putSync('settings.v1', JSON.stringify(this.settings));
            this.pref.flush();
        }
    }
    private persistCollapsed(): void {
        if (this.pref !== null) {
            const arr: [
                string,
                boolean
            ][] = [];
            this.collapsed.forEach((v: boolean, k: string) => {
                arr.push([k, v]);
            });
            this.pref.putSync('ui.collapsed', JSON.stringify(arr));
            this.pref.flush();
        }
    }
    private persistFps(): void {
        if (this.pref !== null) {
            this.pref.putSync('gw.fps', JSON.stringify(this.fingerprints));
            this.pref.flush();
        }
    }
    bump(): void {
        const prev = AppStorage.get<number>('store.rev') ?? 0;
        AppStorage.setOrCreate('store.rev', prev + 1);
    }
    /* ── 连接 CRUD ── */
    newConn(name: string, host: string, port: number, user: string, resMode: string): ConnEntry {
        return {
            id: nowId('c'), name: name, host: host, port: port, user: user,
            resMode: resMode, color: 0, groupId: '', fav: false,
            gw: defaultGw(), knock: defaultKnock(), adv: defaultAdv(), lastTs: 0
        };
    }
    upsertConn(c: ConnEntry): void {
        const i = this.conns.findIndex((x: ConnEntry): boolean => x.id === c.id);
        if (i >= 0) {
            this.conns[i] = c;
        }
        else {
            this.conns.unshift(c);
        }
        this.persistConns();
        this.bump();
    }
    deleteConn(id: string): void {
        this.conns = this.conns.filter((c: ConnEntry): boolean => c.id !== id);
        this.persistConns();
        this.bump();
    }
    connById(id: string): ConnEntry | null {
        const c = this.conns.find((x: ConnEntry): boolean => x.id === id);
        return c !== undefined ? c : null;
    }
    touchConn(id: string): void {
        const c = this.connById(id);
        if (c !== null) {
            c.lastTs = Date.now();
            this.persistConns();
            this.bump();
        }
    }
    /* ── 凭据（securestore 委托；接口零改动） ── */
    connPass(ctx: common.Context, id: string): string {
        return getSecure(ctx, id === 'legacy' ? 'rdp.pass' : `conn.${id}.pass`);
    }
    saveConnPass(ctx: common.Context, id: string, pass: string): void {
        setSecure(ctx, id === 'legacy' ? 'rdp.pass' : `conn.${id}.pass`, pass);
    }
    /* ── 生物识别锁（方案 §7-4）：两档判定集中在 Store，页面不各写一份 ── */
    /** 连接前/查看凭据前的身份校验：bioCreds 关闭 → 直接放行（历史行为）；
     *  开启 → userAuth 校验（指纹/面容，未录入自动降级锁屏密码）。 */
    async bioGate(reason: string): Promise<boolean> {
        if (!this.settings.bioCreds) {
            return true;
        }
        return bioConfirm(reason);
    }
    /** 认证读凭据：bioCreds 开启时走 Asset 认证流程（challenge 绑定 userAuth），
     *  关闭时保持同步读语义。返回 null = 校验未通过；'' = 本机无该凭据。 */
    async connPassAuthed(ctx: common.Context, id: string, reason: string): Promise<string | null> {
        const key: string = id === 'legacy' ? 'rdp.pass' : `conn.${id}.pass`;
        if (!this.settings.bioCreds) {
            return getSecure(ctx, key);
        }
        return getSecureAuthed(ctx, key, reason);
    }
    /* ── 分组 CRUD ── */
    addGroup(name: string, color: number, parent: string): GroupEntry {
        const g: GroupEntry = { id: nowId('g'), name: name, color: color, parent: parent };
        this.groups.push(g);
        this.persistGroups();
        this.bump();
        return g;
    }
    updateGroup(g: GroupEntry): void {
        const i = this.groups.findIndex((x: GroupEntry): boolean => x.id === g.id);
        if (i >= 0) {
            this.groups[i] = g;
            this.persistGroups();
            this.bump();
        }
    }
    deleteGroup(id: string): void {
        // 子项回收到无分组；子分组提升到被删分组的父级
        this.conns.forEach((c: ConnEntry) => {
            if (c.groupId === id) {
                c.groupId = '';
            }
        });
        this.groups.forEach((g: GroupEntry) => {
            if (g.parent === id) {
                g.parent = '';
            }
        });
        this.groups = this.groups.filter((g: GroupEntry): boolean => g.id !== id);
        this.persistConns();
        this.persistGroups();
        this.bump();
    }
    groupById(id: string): GroupEntry | null {
        const g = this.groups.find((x: GroupEntry): boolean => x.id === id);
        return g !== undefined ? g : null;
    }
    /** 分组排序（方案 §5 M1「长按分组：重命名/改色/排序」）：delta=-1 上移 / +1 下移 */
    moveGroup(id: string, delta: number): boolean {
        const i = this.groups.findIndex((g: GroupEntry): boolean => g.id === id);
        const j = i + delta;
        if (i < 0 || j < 0 || j >= this.groups.length) {
            return false;
        }
        const tmp: GroupEntry = this.groups[i];
        this.groups[i] = this.groups[j];
        this.groups[j] = tmp;
        this.persistGroups();
        this.bump();
        return true;
    }
    /** 分组重命名（空名忽略） */
    renameGroup(id: string, name: string): void {
        const g = this.groupById(id);
        const nm = name.trim();
        if (g !== null && nm.length > 0) {
            g.name = nm;
            this.persistGroups();
            this.bump();
        }
    }
    connsOfGroup(groupId: string): ConnEntry[] {
        return this.conns.filter((c: ConnEntry): boolean => c.groupId === groupId);
    }
    toggleCollapsed(id: string): void {
        this.collapsed.set(id, !(this.collapsed.get(id) === true));
        this.persistCollapsed();
        this.bump();
    }
    isCollapsed(id: string): boolean {
        return this.collapsed.get(id) === true;
    }
    /* ── 模板 ── */
    saveAsTemplate(c: ConnEntry): TemplateEntry {
        const tp: TemplateEntry = {
            id: nowId('t'), name: c.name, host: c.host, port: c.port, user: c.user,
            resMode: c.resMode, src: `conn:${c.id}`, ts: Date.now()
        };
        this.templates.unshift(tp);
        this.persistTemplates();
        this.bump();
        return tp;
    }
    addTemplate(tp: TemplateEntry): void {
        this.templates.unshift(tp);
        this.persistTemplates();
        this.bump();
    }
    deleteTemplate(id: string): void {
        this.templates = this.templates.filter((tp: TemplateEntry): boolean => tp.id !== id);
        this.persistTemplates();
        this.bump();
    }
    /* ── 组合键 ── */
    upsertCombo(c: CustomCombo): void {
        const i = this.combos.findIndex((x: CustomCombo): boolean => x.id === c.id);
        if (i >= 0) {
            this.combos[i] = c;
        }
        else {
            this.combos.push(c);
        }
        this.persistCombos();
        this.bump();
    }
    deleteCombo(id: string): void {
        this.combos = this.combos.filter((c: CustomCombo): boolean => c.id !== id);
        this.persistCombos();
        this.bump();
    }
    newCombo(name: string, mods: number[], key: number): CustomCombo {
        return { id: nowId('cb'), name: name, mods: mods, key: key };
    }
    /* ── 指纹管理 ── */
    addFingerprint(fp: string): void {
        if (fp.length > 0 && !this.fingerprints.includes(fp)) {
            this.fingerprints.push(fp);
            this.persistFps();
            this.bump();
        }
    }
    clearFingerprints(): void {
        this.fingerprints = [];
        this.persistFps();
        this.bump();
    }
    /* ── 设置 ── */
    updateSettings(mut: (s: AppSettings) => void): void {
        mut(this.settings);
        this.persistSettings();
        this.bump();
    }
}
/** 全局单例 */
export const Store: ProfileStoreService = new ProfileStoreService();
/** 导出/灾备包密码剥离语义：连接对象 → 安全投影 */
export function stripSecret(c: ConnEntry): ConnEntry {
    const gw: GatewayCfg = {
        enabled: c.gw.enabled, addr: c.gw.addr, mode: c.gw.mode, token: '', otp: '',
        backupAddrs: c.gw.backupAddrs, tofu: c.gw.tofu, fp: ''
    };
    const knock: KnockCfg = { preCmd: c.knock.preCmd, knockd: c.knock.knockd, spaKey: '' };
    return {
        id: c.id, name: c.name, host: c.host, port: c.port, user: c.user,
        resMode: c.resMode, color: c.color, groupId: c.groupId, fav: c.fav,
        gw: gw, knock: knock, adv: c.adv, lastTs: c.lastTs
    };
}
/** 灾备包（连接+分组+模板+设置；密码不导出，桌面互通） */
export interface BackupBundle {
    app: string;
    ver: number;
    conns: ConnEntry[];
    groups: GroupEntry[];
    templates: TemplateEntry[];
    settings: AppSettings;
}
export function makeBackup(): BackupBundle {
    return {
        app: 'easyrdp-backup',
        ver: 1,
        conns: Store.conns.map((c: ConnEntry) => stripSecret(c)),
        groups: Store.groups,
        templates: Store.templates,
        settings: Store.settings
    };
}

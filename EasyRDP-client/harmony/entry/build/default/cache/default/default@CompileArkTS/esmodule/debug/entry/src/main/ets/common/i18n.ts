import preferences from "@ohos:data.preferences";
import type common from "@ohos:app.ability.common";
import util from "@ohos:util";
import hilog from "@ohos:hilog";
import i18n_System from "@ohos:i18n";
const TAG: string = 'i18n';
const PREF_NAME: string = 'rdp_conn';
export const SUPPORTED_LANGS: string[] = ['zh-CN', 'zh-TW', 'en', 'ko'];
export const LANG_LABELS: Record<string, string> = {
    'zh-CN': '简体中文',
    'zh-TW': '繁體中文',
    'en': 'English',
    'ko': '한국어'
};
const DEFAULT_LANG: string = 'zh-CN';
/** 内嵌兜底表（zh-CN，key 与 gen 词典同命名）：rawfile 词典加载失败/未覆盖时保底。
 *  R-评审 P0-1：表内容 = harmony ets 全部 t()/tr() 引用 key × zh-CN 权威值
 *  （自 src/ui/i18n-dict-zh-CN.js 生成，勿手改散条；新增 UI 词条后需同步重生成）。 */
const FALLBACK_ZH: Record<string, string> = {
    'err.badPort': '端口非法：{v}（须为 1-65535 的整数）',
    'err.hostEmpty': '计算机（host）不能为空',
    // R-核实 P0-2：补齐 errormap.ets 引用但词典缺失的 6 条分类文案（原会渲染字面 key）
    'err.local': '本地引擎错误：请重试或查看引擎日志',
    'err.nla': '网络级认证失败：请检查用户名/密码，或该账户是否允许远程登录',
    'err.network': '无法连接到目标主机：请检查地址/端口/网络与端口敲门配置',
    'err.serverLogoff': '远端已主动注销或关闭会话',
    'err.tls': '安全通道建立失败：证书或 TLS 协商异常（企业自签网关请先固定指纹）',
    'err.unknown': '连接失败：未知原因',
    'form.gw.authToken': 'Token（JWT）',
    'form.gw.authUserPass': '用户名密码',
    'form.label.group': '分组',
    'form.label.host': '计算机 *',
    'form.label.name': '连接名称',
    'form.label.password': '密码',
    'form.label.port': '端口',
    'form.label.username': '用户名',
    'form.ph.gwHost': '如 easyrdp.cn（可直接粘贴 https:// 完整地址）',
    'mob.about.license': '开源协议',
    'mob.about.manual': '使用手册',
    'mob.about.version': '版本',
    'mob.about.website': '官网',
    'mob.action.cancel': '取消',
    'mob.action.delete': '删除',
    'mob.action.save': '保存',
    'mob.action.saveConnect': '保存并连接',
    'mob.backup.import': '导入灾备包',
    'mob.backup.imported': '灾备包导入完成',
    'mob.bio.hint': '使用指纹或面容解锁 EasyRDP',
    'mob.bio.title': '生物识别解锁',
    'mob.canvas.infoRes': '分辨率',
    'mob.canvas.infoStats': '引擎统计',
    'mob.card.menu.connect': '连接',
    'mob.card.menu.delete': '删除',
    'mob.card.menu.edit': '编辑',
    'mob.card.menu.fav': '收藏',
    'mob.card.menu.moveToGroup': '移动到分组',
    'mob.card.menu.saveTemplate': '存为模板',
    'mob.card.menu.unfav': '取消收藏',
    'mob.clip.dirHint': '远端文件将保存到下载/EasyRDP',
    'mob.clip.empty': '剪贴板为空',
    'mob.clip.fileTodo': '文件通道即将开放，敬请期待',
    'mob.clip.preview.ph': '最近内容预览（可编辑）',
    'mob.clip.readDone': '已读取远端剪贴板',
    'mob.clip.readRemote': '读取远端',
    'mob.clip.sendFiles': '发送本地文件到远端…',
    'mob.clip.writeDone': '已写入远端剪贴板',
    'mob.clip.writeRemote': '写入远端',
    'mob.combo.empty': '暂无组合键，点击「新建」录制',
    'mob.combo.mainKey': '主键',
    'mob.combo.mine': '我的组合键',
    'mob.combo.mods': '修饰键',
    'mob.combo.name': '组合键名称',
    'mob.combo.new': '新建',
    'mob.combo.sas': '发送 Ctrl+Alt+Del (SAS)',
    // R-复审 P2：兜底表补齐 ComboSheet/FeedbackPage 引用的 2 个 key（rawfile 词典已有，
    // 仅词典加载失败时的降级路径会裸 key；保持「表内容 = 全部引用 key」不变式）
    'mob.combo.sasNote': '当前发送等效按键序列，个别系统策略下可能不触发安全界面',
    'mob.conn.deleteHint': '删除后该连接本地保存的密码将一并清除，且不可恢复',
    'mob.conn.moveTitle': '移动「{n}」到分组：',
    'mob.creds.save': '存入此连接',
    'mob.creds.title': '补填凭据',
    'mob.dock.clip': '剪贴板',
    'mob.dock.combo': '组合键',
    'mob.dock.disconnect': '断开',
    'mob.dock.fit': '适应屏幕 / 100%',
    'mob.dock.kbd': '软键盘',
    'mob.dock.screenshot': '截图',
    'mob.drawer.title': '组合键面板',
    'mob.err.disconnected': '连接已断开',
    'mob.fav.empty': '暂无收藏连接',
    'mob.feedback.cat.bug': '问题反馈',
    'mob.feedback.cat.other': '其他',
    'mob.feedback.cat.suggest': '功能建议',
    'mob.feedback.category': '反馈分类',
    'mob.feedback.channelPending': '反馈通道未接入，暂不可提交',
    'mob.feedback.contact': '联系方式（选填）',
    'mob.feedback.content.ph': '请描述您遇到的问题或建议（5-2000 字）',
    'mob.feedback.count': '已输入 {n} 字',
    'mob.feedback.errLen': '反馈内容需 5-2000 字',
    'mob.feedback.ok': '已提交，感谢反馈！',
    'mob.feedback.submit': '提交',
    'mob.feedback.title': '使用反馈',
    'mob.form.adv.clip': '剪贴板同步',
    'mob.form.adv.depth': '颜色深度',
    'mob.form.adv.post': '连接后执行命令',
    'mob.form.gw.addr': '网关地址',
    'mob.form.gw.enable': '启用网关',
    'mob.form.gw.fpHint': '首次连接会校验并记住网关证书指纹',
    'mob.form.gw.otp': '动态验证码（OTP）',
    'mob.form.gw.token': '网关令牌',
    'mob.form.knock.pre': '敲门前置命令',
    'mob.form.knock.seq': '敲门端口序列',
    'mob.form.knock.spa': 'SPA 单包授权密钥',
    'mob.form.nameAuto': '留空自动命名',
    'mob.form.res.1080p': '1080p',
    'mob.form.res.720p': '720p',
    'mob.form.res.followScreen': '跟随屏幕',
    'mob.form.res.label': '分辨率',
    'mob.form.res.portrait': '跟随屏幕（竖屏）',
    'mob.form.section.advanced': '高级',
    'mob.form.section.basic': '基本',
    'mob.form.section.gateway': '网关',
    'mob.form.section.knock': '端口敲门',
    'mob.form.summary.off': '未配置',
    'mob.form.summary.on': '已配置',
    'mob.form.title.edit': '编辑连接',
    'mob.form.title.new': '新建连接',
    'mob.fp.clear': '清除全部指纹',
    'mob.fp.empty': '暂无已记录指纹',
    'mob.fps.badge': '{n} fps',
    'mob.group.color': '设置分组颜色',
    'mob.group.delete': '删除分组',
    'mob.group.deleteHint': '删除分组后，组内连接将移入「无分组」',
    'mob.home.empty': '暂无连接',
    'mob.home.emptyHint': '点击右下角 ＋ 新建第一个连接',
    'mob.home.group.ungrouped': '无分组',
    'mob.home.search.ph': '搜索名称 / 主机 / 用户名…',
    'mob.kbd.clear': '清空',
    'mob.kbd.enter': '回车',
    'mob.kbd.placeholder': '输入要发送的文字…',
    'mob.progress.backEdit': '返回编辑',
    'mob.progress.cancel': '取消',
    'mob.progress.connecting': '正在连接 {n}…',
    'mob.progress.failed': '连接失败',
    'mob.progress.ok': '完成',
    'mob.progress.retry': '重试',
    'mob.progress.step.firstFrame': '首帧',
    'mob.progress.step.gateway': '网关握手',
    'mob.progress.step.knock': '端口敲门',
    'mob.progress.step.negotiate': '协商能力与图形通道',
    'mob.progress.step.nla': 'NLA 认证',
    'mob.progress.step.resolve': '解析目标',
    'mob.progress.viewLog': '查看日志',
    'mob.session.cap': '已达会话数上限',
    'mob.session.confirmDisconnect': '确定断开此会话？',
    'mob.session.count.all': '共 {n} 个会话',
    'mob.session.disconnect': '断开',
    'mob.session.disconnectAll': '全部断开',
    'mob.session.empty': '暂无活动会话',
    'mob.session.emptyHint': '从「连接」页发起连接后，会话将显示在这里',
    'mob.session.fps': '{n} fps',
    'mob.session.reconnect': '重连',
    'mob.session.resume': '继续',
    'mob.set.gw.default': '默认网关',
    'mob.set.pointerSens': '指针灵敏度',
    'mob.set.pointerSens1': '低',
    'mob.set.pointerSens2': '中',
    'mob.set.pointerSens3': '高',
    'mob.set.threeFinger': '三指点按发送 Ctrl+Alt+Del',
    'mob.settings.about': '关于',
    'mob.settings.accent': '强调色',
    'mob.settings.accent.a1': '经典蓝',
    'mob.settings.accent.a2': '翠绿',
    'mob.settings.accent.a3': '紫罗兰',
    'mob.settings.advanced': '高级',
    'mob.settings.appearance': '外观',
    'mob.settings.bio.creds': '查看凭据时校验',
    'mob.settings.bio.gate': '启动时生物识别闸门',
    'mob.settings.cellular': '蜂窝网络提醒',
    'mob.settings.combo.mgmt': '组合键管理',
    'mob.settings.feedback': '反馈',
    'mob.settings.fp.mgmt': '证书指纹管理',
    'mob.settings.gateway.default': '默认网关',
    'mob.settings.git.sync': 'Profile Git 同步',
    'mob.settings.git.syncDesc': '通过独立 Git 仓库在多台设备间同步连接 / 分组 / 模板',
    'mob.settings.lang': '语言',
    'mob.settings.logs.export': '导出引擎日志',
    'mob.settings.security': '安全',
    'mob.settings.session': '会话',
    'mob.settings.session.clip.auto': '剪贴板自动同步',
    'mob.settings.session.fps.badge': '帧率角标',
    'mob.settings.theme.dark': '深色',
    'mob.settings.theme.light': '浅色',
    'mob.settings.theme.system': '跟随系统',
    'mob.settings.update': '更新',
    'mob.settings.update.auto': '自动检查更新',
    'mob.shot.saved': '截图已保存：{n}',
    'mob.tab.connections': '连接',
    'mob.tab.profile': '我的',
    'mob.tab.sessions': '会话',
    'mob.tab.tools': '工具',
    'mob.toast.deleted': '已删除',
    'mob.toast.saved': '已保存',
    'mob.tools.templatesDesc': '管理连接模板，一键套用',
    'mob.tools.transfer': '导入导出',
    'mob.tools.transferDesc': '.rdp / JSON / 灾备包导入导出',
    'mob.touch.direct': '直接触控',
    'mob.touch.trackpad': '触控板',
    'mob.tpl.delete': '删除模板',
    'mob.tpl.empty': '暂无模板：从连接卡片「存为模板」开始，或导入 .erdp-template 模板包。',
    'mob.tpl.export': '导出',
    'mob.tpl.import': '导入模板包',
    'mob.tpl.imported': '模板包导入成功',
    'mob.tpl.title': '模板库',
    'mob.tpl.use': '套用',
    'mob.transfer.backup.desc': '连接+分组+模板+设置，单文件备份',
    'mob.transfer.backup.title': '灾备包',
    'mob.transfer.badjson': '文件格式无效或 JSON 解析失败',
    'mob.transfer.dupe': '发现重复连接',
    'mob.transfer.dupe.keep': '保留两者',
    'mob.transfer.dupe.overwrite': '覆盖',
    'mob.transfer.dupe.skip': '跳过',
    'mob.transfer.export.desc': '导出 .rdp / JSON（密码剥离）',
    'mob.transfer.export.title': '导出',
    'mob.transfer.exported': '已导出：{n}',
    'mob.transfer.imported': '导入完成：{n}',
    'mob.transfer.json.desc': '导入 JSON 配置，自动 schema 校验',
    'mob.transfer.json.title': '导入 JSON',
    'mob.transfer.rdp.desc': '批量导入 .rdp 文件，可选重复处理策略',
    'mob.transfer.rdp.title': '导入 .rdp',
    'mob.transfer.title': '导入导出中心',
    'mob.upgrade.check': '检查更新',
    'mob.upgrade.latest': '已是最新版本',
    // ---- 2026-12-11 自动对齐：ets 全部引用 key 补齐（源 src/ui/i18n-dict-zh-CN.js）----
    'fb.msg.fail': "提交失败",
    'fb.msg.submitting': "提交中…",
    'fb.privacy': "内容加密上传；系统基础信息（版本/系统/分辨率）随反馈匿名收集用于问题定位。",
    'form.gw.fbAdd': "+ 添加备用网关",
    'form.gw.fbHostPh': "备用网关地址，如 gw2.example.com",
    'form.gw.fbTitle': "备用网关（主网关失败时按序切换，凭据共用主网关）",
    'form.gw.healthEmpty': "请先填写网关地址（主网关或备用网关）",
    'form.gw.healthFail': "探测失败",
    'form.gw.healthRunning': "正在探测网关节点…",
    'form.ph.ch': "高（如 1080）",
    'form.ph.cw': "宽（如 1920）",
    'imp.btn.import': "导 入",
    'imp.dup': "已存在",
    'imp.noneSelected': "请至少勾选一条待导入连接",
    'mob.action.confirm': "确认",
    'mob.backup.drSchema': "（桌面可识别结构 easyrdpDrPackage）",
    'mob.backup.exported': "灾备包已导出：{n}",
    'mob.bio.denied': "身份校验未通过，已取消本次操作",
    'mob.bio.unavailable': "设备暂不支持生物识别（本机跳过闸门）",
    'mob.card.menu.copyCreds': "复制凭据",
    'mob.cell.traffic': "累计流量约 {n}",
    'mob.cellular.once': "不再提醒",
    'mob.cellular.warn': "当前为非 Wi-Fi 网络，远程会话可能消耗较多流量，是否继续？",
    'mob.combo.deleteConfirm': "确定删除该组合键？",
    'mob.combo.edit': "编辑",
    'mob.combo.keyLabel': "主键",
    'mob.combo.newTitle': "新建组合键",
    'mob.form.adv.comboPreset': "组合键预置（点击加入「我的组合键」）",
    'mob.form.res.custom': "自定义",
    'mob.group.moveDown': "下移",
    'mob.group.moveUp': "上移",
    'mob.group.rename': "重命名分组",
    'mob.group.renamePh': "分组名称",
    'mob.gw.fpPh': "SHA256:<base64>",
    'mob.gw.fpPin': "手动固定指纹",
    'mob.gw.fpPinned': "指纹已固定",
    'mob.gw.health.check': "检测连通性",
    'mob.gw.healthOk': "网关可达（{n}）",
    'mob.gw.pasteParsed': "已解析网关地址：{n}",
    'mob.knock.genSpa': "随机生成 SPA 密钥",
    'mob.knock.importKnockd': "导入 knockd.conf",
    'mob.knock.imported': "已导入敲门序列：{n}",
    'mob.settings.update.current': "当前版本",
    'mob.share.ready': "已接收分享文件：{n}",
    'mob.toast.copied': "已复制到剪贴板",
    'mob.toast.copyFail': "复制失败：剪贴板不可用",
    'mob.transfer.exportRdp': "导出 .rdp",
    'mob.transfer.lineErr': "第 {0} 项：{1}",
    'mob.transfer.pathErr': "字段 {0}：{1}",
    'mob.transfer.previewTitle': "预览并选择要导入的连接",
    'mob.transfer.resultTitle': "导入结果",
    'mob.transfer.schemaErr': "schema 校验失败（共 {n} 处问题）",
    'mob.transfer.selectAll': "全选",
    'mob.transfer.share': "分享",
    'mob.transfer.targetGroup': "目标分组",
    'mob.upgrade.checkFail': "检查更新失败：{n}",
    'mob.upgrade.checkingNow': "正在检查更新…",
    'mob.upgrade.found': "发现新版本 {v}",
};
type Dict = Record<string, string>;
class I18nService {
    lang: string = DEFAULT_LANG;
    private loaded: boolean = false;
    private dicts: Map<string, Dict> = new Map();
    private rev: number = 0;
    /** 启动初始化（R-真机修复 P1 持久化读回断裂）：语言单一权威源 = AppSettings.lang
     *  （settings.v1，Store.init 先行加载后传入 savedLang——与连接数据同一 preferences
     *  文件同一 putSync+flush 模式，真机久经验证可靠）；缺省回退旧 ui.lang/ui.lang.manual
     *  键（历史安装兼容，写入端仍双写），再回退系统语言首启策略；异步加载 rawfile 词典。 */
    init(ctx: common.Context, savedLang?: string): void {
        let manual = '';
        let saved = '';
        if (savedLang !== undefined && savedLang.length > 0 && SUPPORTED_LANGS.includes(savedLang)) {
            this.lang = savedLang;
            this.loadDicts(ctx);
            return;
        }
        try {
            const p = preferences.getPreferencesSync(ctx, { name: PREF_NAME });
            manual = (p.getSync('ui.lang.manual', '') as string) ?? '';
            saved = (p.getSync('ui.lang', '') as string) ?? '';
        }
        catch (e) {
            hilog.warn(0, TAG, 'prefs read failed: %{public}s', (e as Error).message);
        }
        if (manual.length > 0 && saved.length > 0 && SUPPORTED_LANGS.includes(saved)) {
            this.lang = saved;
        }
        else {
            this.lang = systemLang();
        }
        this.loadDicts(ctx);
    }
    /** rawfile 四份词典加载（失败保留兜底表） */
    private loadDicts(ctx: common.Context): void {
        const tasks: Promise<void>[] = [];
        for (const lang of SUPPORTED_LANGS) {
            tasks.push(this.loadOne(ctx, lang));
        }
        Promise.all(tasks).then(() => {
            this.loaded = true;
            this.rev++;
            AppStorage.setOrCreate('i18n.rev', this.rev);
            hilog.info(0, TAG, 'dicts loaded, lang=%{public}s', this.lang);
        }).catch((e: Error) => {
            hilog.warn(0, TAG, 'dicts load failed: %{public}s (fallback table active)', e.message);
        });
    }
    private loadOne(ctx: common.Context, lang: string): Promise<void> {
        return new Promise<void>((resolve: () => void, reject: (e: Error) => void) => {
            try {
                ctx.resourceManager.getRawFileContent(`i18n/${lang}.json`)
                    .then((data: Uint8Array) => {
                    try {
                        const text = new util.TextDecoder('utf-8').decodeToString(data);
                        const obj: object = JSON.parse(text) as object;
                        const dict = obj as Dict;
                        this.dicts.set(lang, dict);
                        resolve();
                    }
                    catch (e2) {
                        reject(e2 as Error);
                    }
                })
                    .catch((e: Error) => reject(e));
            }
            catch (e) {
                reject(e as Error);
            }
        });
    }
    /** 三级回退查词：当前语言 → zh-CN → 兜底表 → key */
    lookup(key: string): string {
        const cur = this.dicts.get(this.lang);
        if (cur !== undefined && cur[key] !== undefined) {
            return cur[key];
        }
        const zh = this.dicts.get(DEFAULT_LANG);
        if (zh !== undefined && zh[key] !== undefined) {
            return zh[key];
        }
        if (FALLBACK_ZH[key] !== undefined) {
            return FALLBACK_ZH[key];
        }
        return key;
    }
    /** {x}/{n}/{i} 占位符替换（语义同桌面 i18n.js：t(key, [v1, v2])；
     *  gen 词典使用 {n}（如 mob.session.count.all = "共 {n} 个会话"），第 0 参数替换） */
    format(key: string, args: string[]): string {
        let s = this.lookup(key);
        for (let i = 0; i < args.length; i++) {
            s = s.split(`{${i}}`).join(args[i]);
            s = s.split('{n}').join(args[0]);
            s = s.split('{x}').join(args[0]);
            s = s.split('{v}').join(args[0]);
        }
        return s;
    }
    /** 切换语言（即时生效 + 持久化为手动选择） */
    setLang(ctx: common.Context, lang: string): void {
        if (!SUPPORTED_LANGS.includes(lang)) {
            return;
        }
        this.lang = lang;
        this.rev++;
        AppStorage.setOrCreate('i18n.rev', this.rev);
        try {
            const p = preferences.getPreferencesSync(ctx, { name: PREF_NAME });
            p.putSync('ui.lang', lang);
            p.putSync('ui.lang.manual', '1');
            p.flush();
        }
        catch (e) {
            hilog.warn(0, TAG, 'setLang persist failed: %{public}s', (e as Error).message);
        }
    }
    bumpRev(): void {
        this.rev++;
        AppStorage.setOrCreate('i18n.rev', this.rev);
    }
}
/** 系统语言 → 四语选择（i18n.System.getSystemLanguage，异常回退 zh-CN） */
function systemLang(): string {
    try {
        const sys: string = i18n_System.System.getSystemLanguage();
        if (sys.startsWith('zh')) {
            const lower = sys.toLowerCase();
            return lower.includes('hant') || lower.includes('tw') || lower.includes('hk') || lower.includes('mo')
                ? 'zh-TW' : 'zh-CN';
        }
        if (sys.startsWith('en')) {
            return 'en';
        }
        if (sys.startsWith('ko')) {
            return 'ko';
        }
    }
    catch (e) {
    }
    return DEFAULT_LANG;
}
/** 全局单例 */
export const I18n: I18nService = new I18nService();
/** 词条快捷函数（组件直接 t('key') / t('key', ['v'])） */
export function t(key: string, args?: string[]): string {
    if (args !== undefined && args.length > 0) {
        return I18n.format(key, args);
    }
    return I18n.lookup(key);
}
/** 当前语言下词条最长字符数（长度适配预检用，非必须路径） */
export function langOf(): string {
    return I18n.lang;
}

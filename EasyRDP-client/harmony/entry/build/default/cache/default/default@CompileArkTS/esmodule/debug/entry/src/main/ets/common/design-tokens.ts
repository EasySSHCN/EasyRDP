/* EasyRDP 移动端设计 token（方案 §4，与桌面 style.css / Windows 端 1:1 同源）。
 *
 * 权威源：docs/方案-手机版UI设计.md §4.1~§4.5。
 * - 中性色板：暗/浅皮肤各一套，逐值照抄桌面 style.css；
 * - 强调色三选（a1/a2/a3）：深浅皮肤对应不同明度档位（暗底亮档 / 浅底深档）；
 * - 语义色深浅共用；rdp-stage 恒黑不随主题翻转（R-20261116-011 既定语义）。
 * 主题（深/浅/跟随系统 × 三强调色板）持久化在 preferences（theme.key 命名空间），
 * 运行态经 AppStorage('ui.theme' / 'ui.accent') 广播，curTokens() 随取随算。
 */
/** 强调色板选择器 */
export type AccentSel = 'a1' | 'a2' | 'a3';
/** 主题模式：dark / light / system（运行时解析为 dark 或 light） */
export type ThemeMode = 'dark' | 'light' | 'system';
/** 主题 token 集合（curTokens() 返回，组件按字段取色） */
export interface ThemeTokens {
    dark: boolean;
    bg: string;
    panel: string;
    panel2: string;
    line: string;
    txt: string;
    sub: string;
    stage: string;
    acc: string;
    accSoft: string;
    ok: string;
    bad: string;
    warn: string;
}
/** 语义色（深浅共用，桌面同源） */
export const SEM_OK: string = '#22c55e';
export const SEM_BAD: string = '#ef4444';
export const SEM_WARN: string = '#f59e0b';
/** 远程画面区底色：恒黑，不随主题翻转 */
export const RDP_STAGE: string = '#000000';
/** 强调色板（a1/a2/a3 三档，arkts-no-untyped-obj-literals 要求显式 interface） */
export interface AccentPalette {
    a1: string;
    a2: string;
    a3: string;
}
/** 强调色板：暗色皮肤用亮档（桌面现役值） */
const ACC_DARK: AccentPalette = {
    a1: '#3b82f6',
    a2: '#10b981',
    a3: '#8b5cf6'
};
/** 强调色板：浅色皮肤用深档（对比度 ≥4.5:1） */
const ACC_LIGHT: AccentPalette = {
    a1: '#2563eb',
    a2: '#059669',
    a3: '#7c3aed'
};
/** 取强调色（AccentSel 三值确定映射，避免对类型化对象做字符串索引） */
function pickAcc(p: AccentPalette, accent: AccentSel): string {
    if (accent === 'a2') {
        return p.a2;
    }
    if (accent === 'a3') {
        return p.a3;
    }
    return p.a1;
}
/** 分组 8 色标记（桌面 8 色板同源，语义与桌面 group-color 一致） */
export const GROUP_COLORS: string[] = [
    '#3b82f6', '#10b981', '#8b5cf6', '#f59e0b',
    '#ef4444', '#0ea5e9', '#ec4899', '#84cc16'
];
/** 组合键/装饰专用点缀色（桌面按钮同源） */
export const ACC_COMBO: string = '#7c3aed';
export const ACC_INFO: string = '#0ea5e9';
/** 尺寸 token（方案 §4.4：8pt 网格；触控目标 ≥44dp） */
export const SZ_PAGE_PAD: number = 16;
export const SZ_CARD_PAD: number = 12;
export const SZ_CARD_R: number = 14;
export const SZ_BTN_R: number = 10;
export const SZ_CHIP_R: number = 999;
export const SZ_INPUT_H: number = 44;
export const SZ_TAB_H: number = 56;
/** 底部 Tab 图标尺寸（§4.4/§4.7：图标 24 + 文字 11；原实现 20 号在真机偏小，方案要求 24） */
export const SZ_TAB_ICON: number = 24;
export const SZ_CARD_H: number = 56;
export const SZ_GROUP_ROW_H: number = 44;
export const SZ_TOUCH_MIN: number = 44;
export const SZ_COLOR_BAR: number = 4;
/** 字阶（§4.4：标题17/600 卡片题15/600 正文15/400 辅助13/400 角标11/500） */
export const FT_TITLE: number = 17;
export const FT_CARD_TITLE: number = 15;
export const FT_BODY: number = 15;
export const FT_SUB: number = 13;
export const FT_BADGE: number = 11;
/** 缩字号阶梯下限（§4.6②：15→13→12，禁 <12 与 ellipsis 混用） */
export const FT_SHRINK_MIN: number = 12;
/** 系统浅色主题判定（跟随系统档）：ArkUI 无直接同步 API，取 colorMode 查询封装 */
export function resolveMode(mode: ThemeMode): boolean {
    if (mode === 'light') {
        return false;
    }
    if (mode === 'dark') {
        return true;
    }
    // system：读全局应用色模式（EntryAbility onWindowStageCreate 里 setOrCreate）
    const v = AppStorage.get<string>('ui.sysDark');
    return v !== '0';
}
/** 强调色软底（对应桌面 --acc-soft；按当前主题生成 rgba）。
 *  R-评审 P1-8：tokensOf 的 accSoft 一律经本函数按 acc 派生，禁再写死 a1 色 rgba。 */
export function accSoftOf(accHex: string, dark: boolean): string {
    const r = parseInt(accHex.substring(1, 3), 16);
    const g = parseInt(accHex.substring(3, 5), 16);
    const b = parseInt(accHex.substring(5, 7), 16);
    return `rgba(${r},${g},${b},${dark ? 0.15 : 0.12})`;
}
/** 当前主题 token 集合（读 AppStorage 运行态；未初始化时按暗色默认） */
export function curTokens(): ThemeTokens {
    const mode = (AppStorage.get<string>('ui.theme') ?? 'dark') as ThemeMode;
    const accent = (AppStorage.get<string>('ui.accent') ?? 'a1') as AccentSel;
    return tokensOf(mode, accent);
}
/** 指定主题 + 强调色的 token 集合（纯函数，设置页预览用） */
export function tokensOf(mode: ThemeMode, accent: AccentSel): ThemeTokens {
    const dark = resolveMode(mode);
    const acc = dark ? pickAcc(ACC_DARK, accent) : pickAcc(ACC_LIGHT, accent);
    if (dark) {
        return {
            dark: true,
            bg: '#0f1117',
            panel: '#171a23',
            panel2: '#1e2230',
            line: '#2a2f3e',
            txt: '#e6e9f0',
            sub: '#8b93a7',
            stage: RDP_STAGE,
            acc: acc,
            accSoft: accSoftOf(acc, true),
            ok: SEM_OK,
            bad: SEM_BAD,
            warn: SEM_WARN
        };
    }
    return {
        dark: false,
        bg: '#f4f5f8',
        panel: '#ffffff',
        panel2: '#eef0f4',
        line: '#d8dce4',
        txt: '#1b2233',
        sub: '#5b6472',
        stage: RDP_STAGE,
        acc: acc,
        accSoft: accSoftOf(acc, false),
        ok: SEM_OK,
        bad: SEM_BAD,
        warn: SEM_WARN
    };
}
/** 文本缩字号自适应（按钮/Tab 类，§4.6①：缩字号不截断）。
 *  用法：Text(...).maxLines(1).maxFontSize(max).minFontSize(FT_SHRINK_MIN) */
export function shrinkText(max: number): number {
    return Math.max(max, FT_SHRINK_MIN);
}

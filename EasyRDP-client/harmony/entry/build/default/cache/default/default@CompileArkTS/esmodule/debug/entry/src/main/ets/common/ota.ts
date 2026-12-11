import cryptoFramework from "@ohos:security.cryptoFramework";
import bundleManager from "@ohos:bundle.bundleManager";
import type common from "@ohos:app.ability.common";
import type Want from "@ohos:app.ability.Want";
import util from "@ohos:util";
import hilog from "@ohos:hilog";
import { b64d, makeEnvelope, openEnvelope, postJson } from "@bundle:cn.easyrdp.client/entry/ets/common/netenvelope";
import type { Envelope } from "@bundle:cn.easyrdp.client/entry/ets/common/netenvelope";
const TAG: string = 'ota';
/** 更新检测端点（与桌面 updater.rs CHECK_URL 同源） */
const CHECK_URL: string = 'https://easyrdp.cn/api/update/check.php';
/** 官网下载页（鸿蒙侧只做引导，不自动安装） */
export const DOWNLOAD_PAGE_URL: string = 'https://easyrdp.cn/download.html';
/** 更新主密钥（base64, 32B；与桌面 updater.rs MASTER_B64 同一值） */
const UPDATE_MASTER: string = 'qlrrhcw2cUk7Zqq1gMhg/AQaeyilB/NblUVibUGb0yQ=';
/** update 通道独立 salt（与 feedback 的 enc/mac 互不可用） */
const UP_ENC_SALT: string = 'update-enc';
const UP_MAC_SALT: string = 'update-mac';
/** 本端平台/架构（check.php 只用于版本分布统计，清单为全平台单一 latest.json） */
const OS_NAME: string = 'ohos';
const ARCH_NAME: string = 'arm64';
/** 官方发布机 Ed25519 公钥（base64，32 字节；**仅公钥**，私钥只在发布机 secrets-vault）。
 *  与 updater.rs OTA_PUBKEYS_B64 同值同序：首项恒为现役钥；换钥过渡期新旧钥并存，
 *  任一把验签通过即 PASS。 */
const OTA_PUBKEYS_B64: string[] = [
    'YI9WJ+46MBjo4RBBpJBrqY9tL1q8pfXV2oTa7y1iEos='
];
/** Ed25519 公钥 32B 原始值 → X.509 SubjectPublicKeyInfo DER（cryptoFramework.convertKey 要求 DER） */
const ED25519_SPKI_PREFIX: number[] = [
    0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00
];
/** 版本检查结果（ok=false 表示「查询/验签未通过」，此时 hasUpdate 必为 false 且 reason 非空） */
export interface OtaCheck {
    /** 查询链路是否完整成功（网络 + 信封 + 验签全部通过） */
    ok: boolean;
    /** 仅当 latest > current 时为 true（防降级） */
    hasUpdate: boolean;
    /** 当前客户端版本（取不到时为空串） */
    current: string;
    /** 清单 latestVersion */
    latest?: string;
    /** 下载引导地址（官网下载页；鸿蒙不自动安装） */
    url?: string;
    /** 清单 notes（更新说明） */
    notes?: string;
    /** 失败/拒绝原因（原文，UI 如实展示，勿改写为「已是最新」） */
    reason?: string;
    /** 清单 file（发布包名，鸿蒙侧仅作展示/日志参考） */
    file?: string;
}
/** 验签结果（pass=false 时 reason 为可读原因） */
export interface VerifyOutcome {
    pass: boolean;
    reason: string;
}
/** 清单规范串所需的 4 个签名字段 */
interface CanonFields {
    latestVersion: string;
    file: string;
    notes: string;
    sha256: string;
}
/** 更新检测请求明文 */
interface UpdateReq {
    currentVersion: string;
    os: string;
    arch: string;
}
/** 编译期应用版本（与 AppScope/app.json5 的 versionName 同步维护）。
 *  真机实测（2026-12-11 CH-B / ALN-AL00 HarmonyOS 7）：`getBundleInfoForSelfSync`
 *  在该机型返回 versionName="0.1.0"（并非 app.json5 的 0.6.8），直接使用会让更新页
 *  显示错误版本并把「本机更新」误判为「发现新版本」。故以本常量为权威源，
 *  仅在系统值可用且与之相符时才采信系统值。
 *  ⚠️ 发布流程会在改版本号时同步改这里（release 检查项）。 */
export const APP_VERSION: string = '0.6.8';
const VERSION_RE: RegExp = new RegExp('^\\d+\\.\\d+\\.\\d+$');
/** 当前应用版本：优先编译期常量；系统值仅在格式合法且与常量一致时采用 */
export function appVersion(): string {
    try {
        const info: bundleManager.BundleInfo = bundleManager.getBundleInfoForSelfSync(bundleManager.BundleFlag.GET_BUNDLE_INFO_DEFAULT);
        const sys: string = typeof info.versionName === 'string' ? info.versionName : '';
        if (VERSION_RE.test(sys) && sys === APP_VERSION) {
            return sys;
        }
        hilog.info(0, TAG, 'appVersion: system=%{public}s -> use const %{public}s', sys, APP_VERSION);
    }
    catch (e) {
        hilog.warn(0, TAG, 'appVersion failed: %{public}s', (e as Error).message);
    }
    return APP_VERSION;
}
/** 内嵌公钥列表（只读副本；供自检/报告使用，勿在调用方改写） */
export function otaPubkeysB64(): string[] {
    const out: string[] = [];
    for (const k of OTA_PUBKEYS_B64) {
        out.push(k);
    }
    return out;
}
/** 字符串 → UTF-8 字节（签名输入按 UTF-8 编码） */
function utf8(s: string): Uint8Array {
    return new util.TextEncoder().encodeInto(s);
}
/** 单个版本段：全数字 → 数值；空段 → 0；其余 → NaN */
function segNum(s: string): number {
    if (s.length === 0) {
        return 0;
    }
    for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if (c < 0x30 || c > 0x39) {
            return NaN;
        }
    }
    return parseInt(s, 10);
}
/** 语义化版本比较（major.minor.patch…；返回 -1/0/1）。
 *  语义对齐桌面 updater.rs cmp_version：逐段数值比较，缺段视为 0，
 *  非数字段退化为字典序（仅异常版本号才会走到）。 */
export function cmpVersion(a: string, b: string): number {
    const pa: string[] = a.trim().split('.');
    const pb: string[] = b.trim().split('.');
    const n = Math.max(pa.length, pb.length);
    for (let i = 0; i < n; i++) {
        const x: string = i < pa.length ? pa[i] : '';
        const y: string = i < pb.length ? pb[i] : '';
        const nx = segNum(x);
        const ny = segNum(y);
        const bothNum: boolean = !Number.isNaN(nx) && !Number.isNaN(ny);
        if (bothNum) {
            if (nx !== ny) {
                return nx > ny ? 1 : -1;
            }
            continue;
        }
        if (x !== y) {
            return x > y ? 1 : -1;
        }
    }
    return 0;
}
/** JSON 字符串字面量（转义语义对齐 serde_json::to_string：\" \\ \b \f \n \r \t 与 <0x20 的 \u00XX；
 *  非 ASCII 原样保留 UTF-8）。规范串重建必须用它，禁改字段顺序（R-20261117-008 根因）。 */
function jsonQuote(s: string): string {
    let out = '"';
    for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if (c === 0x22) {
            out += '\\"';
        }
        else if (c === 0x5c) {
            out += '\\\\';
        }
        else if (c === 0x08) {
            out += '\\b';
        }
        else if (c === 0x0c) {
            out += '\\f';
        }
        else if (c === 0x0a) {
            out += '\\n';
        }
        else if (c === 0x0d) {
            out += '\\r';
        }
        else if (c === 0x09) {
            out += '\\t';
        }
        else if (c < 0x20) {
            let hex = c.toString(16);
            while (hex.length < 4) {
                hex = `0${hex}`;
            }
            out += `\\u${hex}`;
        }
        else {
            out += s.charAt(i);
        }
    }
    return `${out}"`;
}
/** 重建签名规范串：固定顺序 latestVersion → file → notes → sha256（与服务端签名输入一致） */
export function buildCanonical(latest: string, file: string, notes: string, sha: string): string {
    return `{"latestVersion":${jsonQuote(latest)},"file":${jsonQuote(file)}` +
        `,"notes":${jsonQuote(notes)},"sha256":${jsonQuote(sha)}}`;
}
/** 从清单 JSON 文本取 4 个签名字段；字段缺失/类型不符返回 null */
function extractFields(manifestText: string): CanonFields | null {
    let obj: object | null = null;
    try {
        obj = JSON.parse(manifestText) as object;
    }
    catch (e) {
        return null;
    }
    if (obj === null) {
        return null;
    }
    const m = obj as Record<string, Object>;
    const latest = m['latestVersion'];
    const file = m['file'];
    const notes = m['notes'];
    const sha = m['sha256'];
    if (typeof latest !== 'string' || typeof file !== 'string' || typeof sha !== 'string') {
        return null;
    }
    const f: CanonFields = {
        latestVersion: `${latest}`,
        file: `${file}`,
        notes: typeof notes === 'string' ? `${notes}` : '',
        sha256: `${sha}`
    };
    return f;
}
/** 取清单 sig 字段；缺失返回 null */
function extractSig(manifestText: string): string | null {
    try {
        const obj: object = JSON.parse(manifestText) as object;
        const m = obj as Record<string, Object>;
        const sig = m['sig'];
        return typeof sig === 'string' ? `${sig}` : null;
    }
    catch (e) {
        return null;
    }
}
/** Ed25519 公钥原始 32B → SPKI DER（12B 固定前缀 + 公钥） */
function spkiDer(pubRaw: Uint8Array): Uint8Array {
    const out = new Uint8Array(ED25519_SPKI_PREFIX.length + pubRaw.length);
    for (let i = 0; i < ED25519_SPKI_PREFIX.length; i++) {
        out[i] = ED25519_SPKI_PREFIX[i];
    }
    out.set(pubRaw, ED25519_SPKI_PREFIX.length);
    return out;
}
/** 单钥 Ed25519 验签（cryptoFramework：createAsyKeyGenerator('Ed25519') + createVerify('Ed25519')）。
 *  公钥导入首选 X.509 SPKI DER（convertKey 文档要求），若该 SDK 实现只收原始 32B 再退一次；
 *  两条路径都失败则抛出（由上层记为该钥不可用并继续下一把，最终 fail-closed）。 */
function verifyOnce(canonical: string, sig: Uint8Array, pubRaw: Uint8Array): boolean {
    const gen: cryptoFramework.AsyKeyGenerator = cryptoFramework.createAsyKeyGenerator('Ed25519');
    const dataBlob: cryptoFramework.DataBlob = { data: utf8(canonical) };
    const sigBlob: cryptoFramework.DataBlob = { data: sig };
    let pubKey: cryptoFramework.PubKey | null = null;
    let firstErr: Error | null = null;
    try {
        const derBlob: cryptoFramework.DataBlob = { data: spkiDer(pubRaw) };
        pubKey = gen.convertKeySync(derBlob, null).pubKey;
    }
    catch (e) {
        firstErr = e as Error;
    }
    if (pubKey === null) {
        try {
            const rawBlob: cryptoFramework.DataBlob = { data: pubRaw };
            pubKey = gen.convertKeySync(rawBlob, null).pubKey;
        }
        catch (e) {
            const e2 = e as Error;
            const head = firstErr !== null ? `${firstErr.message} / ` : '';
            throw new Error(`公钥导入失败（${head}${e2.message}）`);
        }
    }
    const ver: cryptoFramework.Verify = cryptoFramework.createVerify('Ed25519');
    ver.initSync(pubKey);
    return ver.verifySync(dataBlob, sigBlob);
}
/** 清单验签（多钥：任一通过即 PASS；全部失败 → pass=false，fail-closed）。
 *  manifestText = 信封解密后的清单全文；sigB64 = 清单 sig 字段；
 *  pubkeysB64 = 内嵌公钥列表（base64 32B，首项为现役钥）。 */
export function verifyManifestDetail(manifestText: string, sigB64: string, pubkeysB64: string[]): VerifyOutcome {
    const fail = (reason: string): VerifyOutcome => {
        const r: VerifyOutcome = { pass: false, reason: reason };
        return r;
    };
    const fields = extractFields(manifestText);
    if (fields === null) {
        return fail('升级清单缺少 latestVersion/file/sha256，已拒绝');
    }
    const canonical: string = buildCanonical(fields.latestVersion, fields.file, fields.notes, fields.sha256);
    let sig: Uint8Array = new Uint8Array(0);
    try {
        sig = b64d(sigB64.trim());
    }
    catch (e) {
        return fail('签名字段 base64 非法');
    }
    if (sig.length !== 64) {
        return fail(`签名长度非法（${sig.length} != 64 字节）`);
    }
    let validKeys: number = 0;
    let lastErr: string = '';
    for (let i = 0; i < pubkeysB64.length; i++) {
        let raw: Uint8Array = new Uint8Array(0);
        try {
            raw = b64d(pubkeysB64[i].trim());
        }
        catch (e) {
            lastErr = `第 ${i + 1} 把内嵌公钥 base64 非法`;
            continue;
        }
        if (raw.length !== 32) {
            lastErr = `第 ${i + 1} 把内嵌公钥长度非法（${raw.length} != 32）`;
            continue;
        }
        validKeys++;
        try {
            if (verifyOnce(canonical, sig, raw)) {
                const okr: VerifyOutcome = { pass: true, reason: '' };
                return okr;
            }
            lastErr = `第 ${i + 1} 把公钥验签不匹配`;
        }
        catch (e) {
            lastErr = `第 ${i + 1} 把公钥验签异常：${(e as Error).message}`;
        }
    }
    if (validKeys === 0) {
        return fail('内嵌公钥列表全部无效，已拒绝升级（fail-closed）');
    }
    return fail(`升级清单签名校验失败（${validKeys} 把公钥均不匹配），已拒绝` +
        `（清单可能被篡改或非官方签名）；末次：${lastErr}`);
}
/** 清单验签布尔入口（任一公钥通过即 true；全部失败/不可验 → false，fail-closed） */
export function verifyManifest(manifestText: string, sigB64: string, pubkeysB64: string[]): boolean {
    return verifyManifestDetail(manifestText, sigB64, pubkeysB64).pass;
}
/** 检查更新：信封请求 check.php → 解清单 → Ed25519 验签 → 版本比较。
 *  currentVersion 省略时取应用自身 versionName。
 *  任何一环失败都返回 ok=false + reason（不伪装成「已是最新」）。 */
export async function checkUpdate(currentVersion?: string): Promise<OtaCheck> {
    const cur: string = (currentVersion !== undefined && currentVersion.length > 0)
        ? currentVersion : appVersion();
    const fail = (reason: string): OtaCheck => {
        const r: OtaCheck = { ok: false, hasUpdate: false, current: cur, reason: reason };
        return r;
    };
    if (cur.length === 0) {
        return fail('无法获取当前版本号，已中止检查');
    }
    const plain: UpdateReq = {
        currentVersion: cur,
        os: OS_NAME,
        arch: ARCH_NAME
    };
    try {
        const env: Envelope = await makeEnvelope(UPDATE_MASTER, JSON.stringify(plain), UP_ENC_SALT, UP_MAC_SALT);
        const text: string = await postJson(CHECK_URL, JSON.stringify(env));
        let respObj: object | null = null;
        try {
            respObj = JSON.parse(text) as object;
        }
        catch (e) {
            return fail('响应不是合法 JSON');
        }
        if (respObj === null) {
            return fail('响应为空');
        }
        let manifestText: string = '';
        const asEnv = respObj as Envelope;
        if (asEnv.ct !== undefined && asEnv.mac !== undefined) {
            // 信封异常（MAC 不符/算法不符/解密失败）由 openEnvelope 抛出，下面 catch 如实上报
            manifestText = await openEnvelope(UPDATE_MASTER, asEnv, UP_ENC_SALT, UP_MAC_SALT);
        }
        else {
            const msg = (respObj as Record<string, Object>)['message'];
            return fail(`服务端拒绝：${typeof msg === 'string' ? `${msg}` : '未知原因'}`);
        }
        const sig = extractSig(manifestText);
        if (sig === null) {
            return fail('清单缺少 Ed25519 签名，已拒绝');
        }
        const vr: VerifyOutcome = verifyManifestDetail(manifestText, sig, OTA_PUBKEYS_B64);
        if (!vr.pass) {
            return fail(vr.reason);
        }
        const fields = extractFields(manifestText);
        if (fields === null) {
            return fail('清单缺少 latestVersion/file/sha256，已拒绝');
        }
        const latest: string = fields.latestVersion;
        if (latest.length === 0) {
            return fail('升级清单为空（latestVersion 为空串）');
        }
        // 防降级：仅 latest > current 才提示更新
        const hasUpdate: boolean = cmpVersion(latest, cur) > 0;
        const out: OtaCheck = {
            ok: true,
            hasUpdate: hasUpdate,
            current: cur,
            latest: latest,
            url: DOWNLOAD_PAGE_URL,
            notes: fields.notes,
            file: fields.file
        };
        return out;
    }
    catch (e) {
        const err = e as Error;
        hilog.error(0, TAG, 'checkUpdate failed: %{public}s', err.message);
        return fail(err.message);
    }
}
/** 打开官网下载页（不自动安装；失败抛出，由调用方如实提示） */
export async function openDownloadPage(ctx: common.UIAbilityContext): Promise<void> {
    const want: Want = {
        action: 'ohos.want.action.viewData',
        uri: DOWNLOAD_PAGE_URL
    };
    await ctx.startAbility(want);
}

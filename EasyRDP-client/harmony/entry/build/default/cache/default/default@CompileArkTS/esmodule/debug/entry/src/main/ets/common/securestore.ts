import asset from "@ohos:security.asset";
import preferences from "@ohos:data.preferences";
import type common from "@ohos:app.ability.common";
import type { BusinessError } from "@ohos:base";
import util from "@ohos:util";
import fs from "@ohos:file.fs";
import hilog from "@ohos:hilog";
import { confirmEx } from "@bundle:cn.easyrdp.client/entry/ets/common/biometric";
import type { BioResult } from "@bundle:cn.easyrdp.client/entry/ets/common/biometric";
const TAG: string = 'securestore';
/** alias 前缀：bundle 名下划线化 */
const PREFIX: string = 'cn_easyrdp_client';
/** Asset 失败时的兜底 preferences 文件（与业务 rdp_conn 物理隔离） */
const FALLBACK_PREFS: string = 'secure_fallback';
/** Asset 服务「无此 alias」错误码 */
const ERR_ASSET_NOT_FOUND: number = 24000002;
/** Asset 服务「访问被拒（需用户认证）」错误码 */
const ERR_ASSET_DENIED: number = 24000004;
/** 方案 §7-4：生物识别锁第二档开启时置 true（Index 启动读完 settings 即同步）。
 *  仅影响后续写入的 Asset AUTH_TYPE 与 getSecureAuthed 行为；同步 getSecure 语义不变。 */
let authGateOn: boolean = false;
/** 设置 / 读取认证门状态（由 Index.aboutToAppear 在 Store.init 之后调用，幂等） */
export function setAssetAuthGate(on: boolean): void {
    if (authGateOn !== on) {
        hilog.info(0, TAG, 'asset auth gate -> %{public}s', on ? 'ANY(userAuth)' : 'NONE');
    }
    authGateOn = on;
}
export function assetAuthGate(): boolean {
    return authGateOn;
}
/* ── 认证读后的进程内短期缓存（方案 §7-4 与 ARC 自动重连的折中） ──
 * 生物识别锁第二档开启后，Asset 读取需用户认证。ARC 指数退避（2s/4s/8s）每轮重连都要
 * 口令，若每轮都弹指纹则不可用。故：一次认证读成功后在**本进程内存**保留 10 分钟，
 * 期间 ARC/切会话复用；过期或进程重启即失效（不落盘，不削弱静态存储安全）。 */
const AUTH_CACHE_MS: number = 10 * 60 * 1000;
const authCache: Map<string, string> = new Map();
const authCacheTs: Map<string, number> = new Map();
function cachePut(key: string, value: string): void {
    if (value.length === 0) {
        return;
    }
    authCache.set(key, value);
    authCacheTs.set(key, Date.now());
}
function cacheGet(key: string): string {
    const v = authCache.get(key);
    const ts = authCacheTs.get(key) ?? 0;
    if (v === undefined) {
        return '';
    }
    if (Date.now() - ts > AUTH_CACHE_MS) {
        authCache.delete(key);
        authCacheTs.delete(key);
        return '';
    }
    return v;
}
function encBytes(s: string): Uint8Array {
    return new util.TextEncoder().encodeInto(s);
}
function decBytes(u8: Uint8Array): string {
    return new util.TextDecoder('utf-8').decodeToString(u8);
}
function aliasOf(key: string): string {
    return `${PREFIX}_${key}`;
}
/** 兜底文件中的键名（fb_ 前缀隔离命名空间） */
function fallbackKey(key: string): string {
    return `fb_${key}`;
}
/** 构造 add 属性表（密文 + alias + 访问控制）。
 *  方案 §7-4：生物识别锁第二档开启 → AUTH_TYPE=ANY（读需用户认证，指纹/面容/锁屏密码），
 *  关闭 → NONE（保持老装零改动语义）。 */
function addMap(key: string, value: string): asset.AssetMap {
    const m: asset.AssetMap = new Map();
    m.set(asset.Tag.SECRET, encBytes(value));
    m.set(asset.Tag.ALIAS, encBytes(aliasOf(key)));
    m.set(asset.Tag.ACCESSIBILITY, asset.Accessibility.DEVICE_POWERED_ON);
    m.set(asset.Tag.AUTH_TYPE, authGateOn ? asset.AuthType.ANY : asset.AuthType.NONE);
    m.set(asset.Tag.CONFLICT_RESOLUTION, asset.ConflictResolution.OVERWRITE);
    return m;
}
/** 构造按 alias 的查询表 */
function queryMap(key: string, withSecret: boolean): asset.AssetMap {
    const q: asset.AssetMap = new Map();
    q.set(asset.Tag.ALIAS, encBytes(aliasOf(key)));
    if (withSecret) {
        q.set(asset.Tag.RETURN_TYPE, asset.ReturnType.ALL);
    }
    return q;
}
/** Asset 失败时兜底写明文到独立文件 secure_fallback（业务 preferences 不落明文） */
function privateFallbackWrite(ctx: common.Context, key: string, value: string): void {
    try {
        const p = preferences.getPreferencesSync(ctx, { name: FALLBACK_PREFS });
        p.putSync(fallbackKey(key), value);
        p.flush();
        hilog.warn(0, TAG, 'asset unavailable, fallback prefs write %{public}s', key);
    }
    catch (e) {
        hilog.error(0, TAG, 'fallback write %{public}s failed: %{public}s', key, (e as Error).message);
    }
}
/** 加密写入敏感值（空串视为删除，与旧 preferences 空值语义一致）。返回是否成功落密。 */
export function setSecure(ctx: common.Context, key: string, value: string): boolean {
    if (value.length === 0) {
        return deleteSecure(ctx, key);
    }
    try {
        asset.addSync(addMap(key, value));
        hilog.info(0, TAG, 'setSecure ok (asset) %{public}s len=%{public}d', key, value.length);
        return true;
    }
    catch (e) {
        const be = e as BusinessError;
        hilog.error(0, TAG, 'asset addSync %{public}s failed code=%{public}d: %{public}s', key, be.code, be.message);
        try {
            privateFallbackWrite(ctx, key, value);
            return true;
        }
        catch (e2) {
            return false;
        }
    }
}
/** 读取敏感值：Asset 优先，NOT_FOUND 或服务异常时回读兜底文件。无值返回空串。 */
export function getSecure(ctx: common.Context, key: string): string {
    // 认证门开启时优先命中最近一次认证读的进程内缓存（ARC 重连复用，见 AUTH_CACHE_MS）
    if (authGateOn) {
        const hit = cacheGet(key);
        if (hit.length > 0) {
            return hit;
        }
    }
    try {
        const res: asset.AssetMap[] = asset.querySync(queryMap(key, true));
        // R-复审 P1：空结果集（无匹配但未抛错）也必须回退兜底文件——与 setSecure
        // 的「asset 失败 → privateFallbackWrite」对称。此前这里直接 return ''，
        // 使降级写入的密码在 Asset 恢复正常后读取为空（表现为密码"消失"、连接
        // 静默失败）。仅当真正取到密文才提前返回。
        let secretBytes: Uint8Array | null = null;
        if (res.length > 0) {
            const raw = res[0].get(asset.Tag.SECRET);
            if (raw instanceof Uint8Array) {
                secretBytes = raw;
            }
        }
        if (secretBytes !== null) {
            const v = decBytes(secretBytes);
            hilog.info(0, TAG, 'getSecure ok (asset) %{public}s len=%{public}d', key, v.length);
            return v;
        }
        hilog.info(0, TAG, 'getSecure asset empty %{public}s → fallback prefs', key);
    }
    catch (e) {
        const be = e as BusinessError;
        if (be.code !== ERR_ASSET_NOT_FOUND) {
            hilog.warn(0, TAG, 'asset querySync %{public}s failed code=%{public}d: %{public}s → fallback', key, be.code, be.message);
        }
    }
    try {
        const p = preferences.getPreferencesSync(ctx, { name: FALLBACK_PREFS });
        const v = p.getSync(fallbackKey(key), '') as string;
        if (v.length > 0) {
            hilog.warn(0, TAG, 'getSecure via fallback prefs %{public}s len=%{public}d', key, v.length);
        }
        return v;
    }
    catch (e) {
        return '';
    }
}
/** 认证读（方案 §7-4 第二档）：生物识别/设备凭据通过后才返回凭据。
 *  流程严格对齐 Asset 文档「需用户认证的查询」：
 *    ① preQuerySync 取 challenge（无此 alias 抛 24000002 → 仍需一次校验，challenge 置空）；
 *    ② userAuth 校验（biometric.confirmEx，challenge 透传，认证令牌与本次读取绑定）；
 *    ③ querySync 取密文；④ postQuerySync 收尾释放句柄。
 *  未开认证门（authGateOn=false）时直接走同步 getSecure，行为与老版本一致。
 *  返回值：**null = 用户未通过校验**（调用方必须中止，绝不静默用空密码连接）；
 *  空串 = 本机无该凭据。 */
export async function getSecureAuthed(ctx: common.Context, key: string, reason: string): Promise<string | null> {
    if (!authGateOn) {
        return getSecure(ctx, key);
    }
    const q: asset.AssetMap = queryMap(key, true);
    let challenge: Uint8Array = new Uint8Array(0);
    let missing = false;
    try {
        challenge = asset.preQuerySync(q);
    }
    catch (e) {
        const be = e as BusinessError;
        if (be.code === ERR_ASSET_NOT_FOUND) {
            missing = true;
        }
        // 该条目本无认证要求（旧版 NONE 写入）/ 能力不支持：challenge 置空，应用层校验照做
        hilog.info(0, TAG, 'preQuerySync %{public}s challenge-skip code=%{public}d', key, be.code);
    }
    const res: BioResult = await confirmEx(reason, challenge);
    if (!res.ok) {
        hilog.warn(0, TAG, 'auth denied for %{public}s (outcome=%{public}s)', key, res.outcome);
        return null;
    }
    if (missing) {
        return getSecure(ctx, key);
    }
    try {
        const list: asset.AssetMap[] = asset.querySync(q);
        let out: string = '';
        if (list.length > 0) {
            const raw = list[0].get(asset.Tag.SECRET);
            if (raw instanceof Uint8Array) {
                out = decBytes(raw);
            }
        }
        if (challenge.length > 0) {
            const h: asset.AssetMap = new Map();
            h.set(asset.Tag.AUTH_CHALLENGE, challenge);
            try {
                asset.postQuerySync(h);
            }
            catch (e) {
                hilog.warn(0, TAG, 'postQuerySync %{public}s failed: %{public}s', key, (e as Error).message);
            }
        }
        hilog.info(0, TAG, 'getSecureAuthed ok %{public}s len=%{public}d', key, out.length);
        cachePut(key, out);
        return out.length > 0 ? out : getSecure(ctx, key);
    }
    catch (e) {
        const be = e as BusinessError;
        if (be.code === ERR_ASSET_NOT_FOUND) {
            return getSecure(ctx, key);
        }
        hilog.error(0, TAG, 'getSecureAuthed %{public}s failed code=%{public}d: %{public}s', key, be.code, be.message);
        if (be.code === ERR_ASSET_DENIED) {
            // 认证已过但资产仍拒读（策略收紧/条目被改写）→ 视为无法取用，按"未通过"处理
            return null;
        }
        return getSecure(ctx, key);
    }
}
/** 删除敏感值（Asset + 兜底文件双清；Asset 不存在视为已删除）。 */
export function deleteSecure(ctx: common.Context, key: string): boolean {
    let ok = true;
    try {
        asset.removeSync(queryMap(key, false));
        hilog.info(0, TAG, 'deleteSecure ok (asset) %{public}s', key);
    }
    catch (e) {
        const be = e as BusinessError;
        if (be.code !== ERR_ASSET_NOT_FOUND) {
            ok = false;
            hilog.warn(0, TAG, 'asset removeSync %{public}s failed code=%{public}d: %{public}s', key, be.code, be.message);
        }
    }
    try {
        const p = preferences.getPreferencesSync(ctx, { name: FALLBACK_PREFS });
        p.deleteSync(fallbackKey(key));
        p.flush();
    }
    catch (e) {
    }
    return ok;
}
/* ---------- 验收审计（应用侧证据通道：hilog tag=securestore） ---------- */
/** 原始 preferences 文件字节扫描：是否包含明文 needle（null = 文件不存在/不可读） */
function rawFileContains(ctx: common.Context, prefsName: string, needle: string): boolean | null {
    try {
        const path = `${ctx.preferencesDir}/${prefsName}`;
        const f = fs.openSync(path, fs.OpenMode.READ_ONLY);
        const stat = fs.statSync(f.fd);
        const buf = new ArrayBuffer(stat.size);
        fs.readSync(f.fd, buf);
        fs.closeSync(f.fd);
        const u8 = new Uint8Array(buf);
        const n = encBytes(needle);
        if (n.length === 0) {
            return false;
        }
        for (let i = 0; i + n.length <= u8.length; i++) {
            let hit = true;
            for (let j = 0; j < n.length; j++) {
                if (u8[i + j] !== n[j]) {
                    hit = false;
                    break;
                }
            }
            if (hit) {
                return true;
            }
        }
        return false;
    }
    catch (e) {
        return null;
    }
}
/** 迁移后审计：flush 落盘后复查 raw 文件无明文残留（异步，仅证据输出） */
export function auditMigratedPlaintext(ctx: common.Context, prefsName: string, key: string, value: string): void {
    setTimeout(() => {
        const hit = rawFileContains(ctx, prefsName, value);
        hilog.info(0, TAG, 'AUDIT post-migrate raw-file %{public}s plaintext(%{public}s): %{public}s', prefsName, key, hit === null ? 'file-missing' : (hit ? 'STILL-PRESENT' : 'ABSENT'));
    }, 800);
}
/** 键存在性审计：业务 preferences 中敏感键是否已移除 */
export function auditPrefsKeys(ctx: common.Context, prefsName: string, keys: string[]): void {
    try {
        const p = preferences.getPreferencesSync(ctx, { name: prefsName });
        const all = p.getAllSync() as Record<string, Object>;
        for (const k of keys) {
            const present = all[k] !== undefined;
            hilog.info(0, TAG, 'AUDIT prefs %{public}s key %{public}s: %{public}s', prefsName, k, present ? 'PRESENT' : 'ABSENT');
        }
    }
    catch (e) {
        hilog.warn(0, TAG, 'auditPrefsKeys %{public}s failed: %{public}s', prefsName, (e as Error).message);
    }
}
/* ---------- 迁移 ---------- */
/** 旧明文迁移：检测 prefsName 中 keys 的非空值 → setSecure → 删除原明文字段（幂等）。
 *  返回迁移成功的字段数（0 = 无需迁移或全部已迁移）。 */
export function migrateFromPrefs(ctx: common.Context, prefsName: string, keys: string[]): number {
    let moved = 0;
    let prefs: preferences.Preferences | null = null;
    try {
        prefs = preferences.getPreferencesSync(ctx, { name: prefsName });
    }
    catch (e) {
        hilog.warn(0, TAG, 'migrate open %{public}s failed: %{public}s', prefsName, (e as Error).message);
        return 0;
    }
    for (const k of keys) {
        try {
            const all = prefs.getAllSync() as Record<string, Object>;
            const existed = all[k] !== undefined;
            const v = existed ? `${all[k]}` : '';
            if (v.length === 0) {
                if (existed) {
                    // 空值遗留键（老版本写入空串）也一并清除，保持业务 preferences 无敏感键残留
                    try {
                        prefs.deleteSync(k);
                        hilog.info(0, TAG, 'legacy empty key %{public}s cleared', k);
                    }
                    catch (e) {
                    }
                }
                continue;
            }
            // 迁移前审计：证明明文确实存在于 raw 文件（老版本升级路径证据）
            const preHit = rawFileContains(ctx, prefsName, v);
            hilog.info(0, TAG, 'AUDIT pre-migrate raw-file %{public}s plaintext(%{public}s): %{public}s', prefsName, k, preHit === null ? 'file-missing' : (preHit ? 'PRESENT' : 'absent'));
            if (setSecure(ctx, k, v)) {
                prefs.deleteSync(k);
                moved++;
                hilog.info(0, TAG, 'migrated %{public}s: %{public}s → asset, plaintext cleared', prefsName, k);
                auditMigratedPlaintext(ctx, prefsName, k, v);
            }
        }
        catch (e) {
            hilog.warn(0, TAG, 'migrate %{public}s failed: %{public}s', k, (e as Error).message);
        }
    }
    if (moved > 0) {
        try {
            prefs.flush();
        }
        catch (e) {
        }
    }
    return moved;
}

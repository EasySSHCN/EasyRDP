import { t } from "@bundle:cn.easyrdp.client/entry/ets/common/i18n";
/** 分类结果 key（i18n err.* 命名空间）与原始原因 */
export interface ErrClass {
    key: string;
    text: string;
}
export const ERR_SERVER_LOGOFF: string = 'err.serverLogoff';
export const ERR_LOCAL: string = 'err.local';
export const ERR_NLA: string = 'err.nla';
export const ERR_NETWORK: string = 'err.network';
export const ERR_TLS: string = 'err.tls';
export const ERR_UNKNOWN: string = 'err.unknown';
/** M10 进度页失败步骤定位：分类 → 步骤下标（resolve=0 knock=1 gw=2 nla=3 nego=4 first=5） */
export function failedStepOf(key: string): number {
    if (key === ERR_NLA) {
        return 3;
    }
    if (key === ERR_TLS) {
        return 4;
    }
    if (key === ERR_NETWORK) {
        return 1;
    }
    if (key === ERR_SERVER_LOGOFF) {
        return 5;
    }
    return -1;
}
/** 引擎 s:closed / s:error 原因分类（镜像 RdpConnectPage.classifyError 关键词表）。
 *  R-真机排查修正：detail 带 FreeRDP last_error 数字码（如 "…[last_error=13185
 *  (0x2000D): …]"）时按码精确归类优先于关键词——TCP 前的传输类失败
 *  （PRE_CONNECT_FAILED 0x20004 / CONNECT_TRANSPORT_FAILED 0x2000D）此前可能
 *  被含 'auth'/'logon' 的宽词误判成 NLA（真机直连卡「网关握手」实錄）。 */
export function classifyError(raw: string): ErrClass {
    // 0) last_error 数字码精确归因（引擎 detail 尾缀 [last_error=<dec> (0xHEX): …]）
    const m = raw.match(/last_error=(\d+)/);
    if (m !== null) {
        const code = parseInt(m[1]);
        // 0x20004=131076 ERRCONNECT_PRE_CONNECT_FAILED（通道加载/前置回调失败，TCP 未发起）
        // 0x2000D=13185  ERRCONNECT_CONNECT_TRANSPORT_FAILED（传输断链）
        // 0x2000C=131084 ERRCONNECT_DNS_NAME_NOT_FOUND（域名解析失败）
        if (code === 131076 || code === 13185 || code === 131084) {
            return { key: ERR_NETWORK, text: t(ERR_NETWORK) };
        }
    }
    const s = raw.toLowerCase();
    // 服务端注销（pkill xrdp 场景），含 'user' 字样但属服务端事件，先于本地判定
    if (s.includes('logging off') || s.includes('logoff') || s.includes('logged off')) {
        return { key: ERR_SERVER_LOGOFF, text: t(ERR_SERVER_LOGOFF) };
    }
    // 本地主动断开：泵级固定消息关键词（裸 'user' 不用于本地判定）
    if (s.includes('request') || s.includes('local') || s.includes('manual') || s.includes('by client')
        || s.includes('stop') || s.includes('abort') || s.includes('bye') || s.includes('user disconnect')) {
        return { key: ERR_LOCAL, text: t(ERR_LOCAL) };
    }
    if (s.includes('nla') || s.includes('credssp') || s.includes('auth') || s.includes('logon')
        || s.includes('credential') || s.includes('password') || s.includes('denied')) {
        return { key: ERR_NLA, text: t(ERR_NLA) };
    }
    if (s.includes('refuse') || s.includes('timeout') || s.includes('timed out') || s.includes('unreach')
        || s.includes('dns') || s.includes('getaddrinfo') || s.includes('econn') || s.includes('network')
        || s.includes('connect') || s.includes('socket')) {
        return { key: ERR_NETWORK, text: t(ERR_NETWORK) };
    }
    if (s.includes('tls') || s.includes('protocol') || s.includes('negoti') || s.includes('x224')
        || s.includes('gcc') || s.includes('security') || s.includes('handshake')) {
        return { key: ERR_TLS, text: t(ERR_TLS) };
    }
    return { key: ERR_UNKNOWN, text: t(ERR_UNKNOWN) };
}

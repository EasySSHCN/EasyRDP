import userAuth from "@ohos:userIAM.userAuth";
import hilog from "@ohos:hilog";
import type { BusinessError } from "@ohos:base";
const TAG: string = 'biometric';
/** 期望认证档位：ATL3（设备解锁级） */
const ATL: userAuth.AuthTrustLevel = userAuth.AuthTrustLevel.ATL3;
/** 结果细分：ok 通过 / cancel 用户取消 / fail 认证失败 / locked 冻结 /
 *  noenroll 未录入 / unavailable 设备不支持或服务异常 */
export type BioOutcome = 'ok' | 'cancel' | 'fail' | 'locked' | 'noenroll' | 'unavailable';
/** 校验结果（ok=false 时 outcome 给出可读归因） */
export interface BioResult {
    ok: boolean;
    outcome: BioOutcome;
}
function mk(ok: boolean, outcome: BioOutcome): BioResult {
    return { ok: ok, outcome: outcome };
}
/** 单类型是否可用且已录入（getAvailableStatus 不支持会抛 12500005/12500006；
 *  getEnrolledState 的 credentialCount=0 表示未录入） */
function typeReady(t: userAuth.UserAuthType): boolean {
    try {
        userAuth.getAvailableStatus(t, ATL);
    }
    catch (e) {
        return false;
    }
    try {
        const st: userAuth.EnrolledState = userAuth.getEnrolledState(t);
        return st.credentialCount > 0;
    }
    catch (e) {
        // 枚举不可读时按可用处理（老系统/精简 ROM），交给 start() 的实败错误码兜底
        return true;
    }
}
/** 当前设备可用认证类型：生物特征优先，无生物特征时降级设备凭据（PIN/锁屏密码） */
export function availableAuthTypes(): userAuth.UserAuthType[] {
    const out: userAuth.UserAuthType[] = [];
    if (typeReady(userAuth.UserAuthType.FACE)) {
        out.push(userAuth.UserAuthType.FACE);
    }
    if (typeReady(userAuth.UserAuthType.FINGERPRINT)) {
        out.push(userAuth.UserAuthType.FINGERPRINT);
    }
    if (out.length === 0) {
        if (typeReady(userAuth.UserAuthType.PIN)) {
            out.push(userAuth.UserAuthType.PIN);
        }
    }
    return out;
}
/** 生物特征（指纹/面容）是否可用（未录入时 false） */
export function bioAvailable(): boolean {
    return typeReady(userAuth.UserAuthType.FACE) || typeReady(userAuth.UserAuthType.FINGERPRINT);
}
/** 结果码 → 归因 */
function outcomeOf(code: number): BioOutcome {
    if (code === userAuth.UserAuthResultCode.SUCCESS) {
        return 'ok';
    }
    if (code === userAuth.UserAuthResultCode.CANCELED) {
        return 'cancel';
    }
    if (code === userAuth.UserAuthResultCode.LOCKED) {
        return 'locked';
    }
    if (code === userAuth.UserAuthResultCode.NOT_ENROLLED) {
        return 'noenroll';
    }
    return 'fail';
}
/** 带 challenge 的完整校验（Asset 授权读用；challenge 可为空 Uint8Array） */
export function confirmEx(reason: string, challenge: Uint8Array): Promise<BioResult> {
    return new Promise<BioResult>((resolve: (r: BioResult) => void) => {
        const types: userAuth.UserAuthType[] = availableAuthTypes();
        if (types.length === 0) {
            hilog.warn(0, TAG, 'no auth type available (bio unenrolled, pin unavailable)');
            resolve(mk(false, 'noenroll'));
            return;
        }
        const param: userAuth.AuthParam = {
            challenge: challenge,
            authType: types,
            authTrustLevel: ATL
        };
        const widget: userAuth.WidgetParam = {
            title: reason,
            navigationButtonText: ''
        };
        let settled = false;
        const done = (r: BioResult): void => {
            if (!settled) {
                settled = true;
                resolve(r);
            }
        };
        try {
            const instance: userAuth.UserAuthInstance = userAuth.getUserAuthInstance(param, widget);
            // IAuthCallback 是接口对象（onResult 成员），不是裸函数（d.ts 语义）
            const cb: userAuth.IAuthCallback = {
                onResult: (result: userAuth.UserAuthResult): void => {
                    const outcome = outcomeOf(result.result);
                    hilog.info(0, TAG, 'auth result code=%{public}d outcome=%{public}s', result.result, outcome);
                    done(mk(outcome === 'ok', outcome));
                }
            };
            instance.on('result', cb);
            instance.start();
        }
        catch (e) {
            const be = e as BusinessError;
            hilog.error(0, TAG, 'auth start failed code=%{public}d: %{public}s', be.code, be.message);
            done(mk(false, 'unavailable'));
        }
    });
}
/** 简洁校验：true=通过（不可用/未录入/取消/失败一律 false，原因见 confirmEx） */
export function confirm(reason: string): Promise<boolean> {
    return confirmEx(reason, new Uint8Array(0)).then((r: BioResult): boolean => r.ok);
}

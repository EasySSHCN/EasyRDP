/* 反馈提交（鸿蒙侧业务封装，复用桌面加密信封协议）。
 *
 * - 反馈：POST https://easyrdp.cn/api/feedback/submit.php（与桌面 feedback.rs 同该端点同信封），
 *   明文 = { type, contact, content, appVersion, systemInfo }；systemInfo 只带匿名基础信息
 *   （系统/版本/架构/分辨率），不含 IP/主机名/用户名（与桌面采集口径一致）。
 *
 * 密钥信任模型同桌面：主密钥随客户端分发（内嵌常量），服务端同一把 master 校验。
 *
 * 在线更新（check.php + 清单 Ed25519 验签 + 版本比较 + 下载页引导）在 common/ota.ets：
 * 与桌面 updater.rs 同钥同语义，反馈/更新两个通道各自独立 salt，互不可用。
 */

import { hilog } from '@kit.PerformanceAnalysisKit';
import { util } from '@kit.ArkTS';
import { Envelope, makeEnvelope, postJson, randomBytes } from './netenvelope';

const TAG: string = 'netapi';
const FEEDBACK_URL: string = 'https://easyrdp.cn/api/feedback/submit.php';
/** 反馈主密钥（base64, 32B；与桌面 feedback.rs 同一值） */
const FEEDBACK_MASTER: string = 'hCjV5iwCPrivgmL13a2YULoI4QpDE+WurrBwfYcAwqw=';
/** 反馈信封 salt（与 update 通道互不可用） */
const FB_ENC_SALT: string = 'enc';
const FB_MAC_SALT: string = 'mac';

/** 反馈系统信息（匿名，≤24 项；字段口径对齐桌面 collect_system_info） */
interface FbSystemInfo {
  app: string;
  version: string;
  os: string;
  arch: string;
  screen?: string;
}

/** 反馈明文 */
interface FbPlain {
  type: string;
  contact: string;
  content: string;
  appVersion: string;
  systemInfo: FbSystemInfo;
}

/** 反馈提交结果 */
export interface FeedbackOutcome {
  ok: boolean;
  id: string;
  message: string;
}

/** 提交使用反馈（type: suggest|bug|other，与 CI 分类字符串一致） */
export async function submitFeedback(feedbackType: string, contact: string, content: string,
  appVersion: string, screen: string): Promise<FeedbackOutcome> {
  const fail = (msg: string): FeedbackOutcome => {
    const r: FeedbackOutcome = { ok: false, id: '', message: msg };
    return r;
  };
  const sys: FbSystemInfo = {
    app: 'EasyRDP',
    version: appVersion,
    os: 'ohos',
    arch: 'arm64',
    screen: screen
  };
  const plain: FbPlain = {
    type: feedbackType,
    contact: contact,
    content: content,
    appVersion: appVersion,
    systemInfo: sys
  };
  try {
    const env: Envelope = await makeEnvelope(FEEDBACK_MASTER, JSON.stringify(plain),
      FB_ENC_SALT, FB_MAC_SALT);
    const body: string = JSON.stringify(env);
    const text: string = await postJson(FEEDBACK_URL, body);
    const obj: object = JSON.parse(text) as object;
    const m = obj as Record<string, Object>;
    const ok = m['ok'] === true;
    const id = typeof m['id'] === 'string' ? `${m['id']}` : '';
    const msg = typeof m['message'] === 'string' ? `${m['message']}` : '';
    const out: FeedbackOutcome = { ok: ok, id: id, message: msg };
    return out;
  } catch (e) {
    const err = e as Error;
    hilog.error(0, TAG, 'submitFeedback failed: %{public}s', err.message);
    return fail(err.message);
  }
}

/** 主屏分辨率串（反馈 systemInfo.screen；失败返回空串由调用方省略） */
export function screenText(w: number, h: number): string {
  if (w <= 0 || h <= 0) {
    return '';
  }
  return `${Math.round(w)}x${Math.round(h)}`;
}

/** b64 随机串（fwknop SPA 密钥随机生成等复用；长度按字节，系统 CSPRNG） */
export function randomToken(bytes: number): string {
  const u8: Uint8Array = randomBytes(bytes);
  return new util.Base64Helper().encodeToStringSync(u8).replace(/=+$/, '');
}

/* 加密信封通道（反馈提交 / 在线更新共用，协议与桌面 Rust 侧 1:1 同源）。
 *
 * 权威源：easyrdp-client/src-tauri/src/feedback.rs + updater.rs
 *   信封 = { v:1, alg:"A256GCM-HS256", ts:<ms>, nonce:b64, ct:b64, tag:b64, mac:b64 }
 *   ct   = AES-256-GCM(encKey, nonce12, 明文串)，**authTag 附在密文尾部 16 字节**
 *          （OpenHarmony cryptoFramework 同语义：doFinal 输出末 16 字节即 authTag）
 *   mac  = HMAC-SHA256(macKey, `${ts}.${nonce}.${ct}.${tag}`) → b64
 *   encKey = HMAC-SHA256(master, <encSalt>)，macKey = HMAC-SHA256(master, <macSalt>)
 *   feedback：salt = "enc" / "mac"；update：salt = "update-enc" / "update-mac"（互不可用）
 *   服务端校验顺序：mac → ts 时效(±15 分钟) → 解密。
 *
 * 只做算法与传输原语，业务字段由调用方（feedbackclient.ets）组装。
 * 依赖：@kit.CryptoArchitectureKit（对称加解密/摘要/随机数）、@kit.NetworkKit（HTTP）。
 */

import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { http } from '@kit.NetworkKit';
import { util } from '@kit.ArkTS';
import { hilog } from '@kit.PerformanceAnalysisKit';

const TAG: string = 'netenv';
/** 信封版本/算法标识（服务端按此选实现，禁改） */
const ENV_V: number = 1;
const ENV_ALG: string = 'A256GCM-HS256';
/** GCM 认证标签长度（字节） */
const TAG_LEN: number = 16;
/** nonce 长度（GCM 标准 12 字节） */
const NONCE_LEN: number = 12;

/** 加密信封（与 PHP 服务端 / Rust 客户端同字段同序） */
export interface Envelope {
  v: number;
  alg: string;
  ts: string;
  nonce: string;
  ct: string;
  tag: string;
  mac: string;
}

/** GCM 加密输出（密文与认证标签分离） */
interface GcmOut {
  ct: Uint8Array;
  tag: Uint8Array;
}

/** b64 编码（标准字母表，与 Rust base64::STANDARD 一致） */
export function b64e(u8: Uint8Array): string {
  return new util.Base64Helper().encodeToStringSync(u8);
}

/** b64 解码 */
export function b64d(s: string): Uint8Array {
  return new util.Base64Helper().decodeSync(s);
}

/** 字符串 → UTF-8 字节 */
function utf8(s: string): Uint8Array {
  return new util.TextEncoder().encodeInto(s);
}

/** UTF-8 字节 → 字符串 */
function unutf8(u8: Uint8Array): string {
  return new util.TextDecoder('utf-8').decodeToString(u8);
}

/** HMAC-SHA256 */
export async function hmacSha256(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const kg: cryptoFramework.SymKeyGenerator = cryptoFramework.createSymKeyGenerator('HMAC');
  const k: cryptoFramework.DataBlob = { data: key };
  const sym: cryptoFramework.SymKey = await kg.convertKey(k);
  const mac: cryptoFramework.Mac = cryptoFramework.createMac('SHA256');
  await mac.init(sym);
  const inBlob: cryptoFramework.DataBlob = { data: data };
  await mac.update(inBlob);
  const out: cryptoFramework.DataBlob = await mac.doFinal();
  return out.data;
}

/** 系统 CSPRNG 随机字节 */
export function randomBytes(len: number): Uint8Array {
  const rnd: cryptoFramework.Random = cryptoFramework.createRandom();
  const blob: cryptoFramework.DataBlob = rnd.generateRandomSync(len);
  return blob.data;
}

function gcmParams(iv: Uint8Array, tag: Uint8Array): cryptoFramework.GcmParamsSpec {
  const ivBlob: cryptoFramework.DataBlob = { data: iv };
  const aadBlob: cryptoFramework.DataBlob = { data: new Uint8Array(0) };
  const tagBlob: cryptoFramework.DataBlob = { data: tag };
  const spec: cryptoFramework.GcmParamsSpec = {
    algName: 'GcmParamsSpec',
    iv: ivBlob,
    aad: aadBlob,
    authTag: tagBlob
  };
  return spec;
}

/** AES-256-GCM 加密（返回密文 + 16 字节 tag） */
async function gcmEncrypt(key: Uint8Array, iv: Uint8Array, plain: Uint8Array): Promise<GcmOut> {
  const kg: cryptoFramework.SymKeyGenerator = cryptoFramework.createSymKeyGenerator('AES256');
  const kBlob: cryptoFramework.DataBlob = { data: key };
  const sym: cryptoFramework.SymKey = await kg.convertKey(kBlob);
  const cipher: cryptoFramework.Cipher = cryptoFramework.createCipher('AES256|GCM|NoPadding');
  await cipher.init(cryptoFramework.CryptoMode.ENCRYPT_MODE, sym, gcmParams(iv, new Uint8Array(0)));
  const inBlob: cryptoFramework.DataBlob = { data: plain };
  const out: cryptoFramework.DataBlob = await cipher.doFinal(inBlob);
  const all: Uint8Array = out.data;
  if (all.length < TAG_LEN) {
    throw new Error('gcm ciphertext too short');
  }
  const ct: Uint8Array = all.slice(0, all.length - TAG_LEN);
  const tag: Uint8Array = all.slice(all.length - TAG_LEN);
  const r: GcmOut = { ct: ct, tag: tag };
  return r;
}

/** AES-256-GCM 解密（tag 由调用方从信封取） */
async function gcmDecrypt(key: Uint8Array, iv: Uint8Array, ct: Uint8Array,
  tag: Uint8Array): Promise<Uint8Array> {
  const kg: cryptoFramework.SymKeyGenerator = cryptoFramework.createSymKeyGenerator('AES256');
  const kBlob: cryptoFramework.DataBlob = { data: key };
  const sym: cryptoFramework.SymKey = await kg.convertKey(kBlob);
  const cipher: cryptoFramework.Cipher = cryptoFramework.createCipher('AES256|GCM|NoPadding');
  await cipher.init(cryptoFramework.CryptoMode.DECRYPT_MODE, sym, gcmParams(iv, tag));
  const inBlob: cryptoFramework.DataBlob = { data: ct };
  const out: cryptoFramework.DataBlob = await cipher.doFinal(inBlob);
  return out.data;
}

/** 主密钥（base64）→ 字节（32 字节校验，非法直接抛） */
function loadMaster(b64: string): Uint8Array {
  const raw: Uint8Array = b64d(b64.trim());
  if (raw.length !== 32) {
    throw new Error('master key length invalid');
  }
  return raw;
}

/** 构造信封（plainJson 为业务明文 JSON 串） */
export async function makeEnvelope(masterB64: string, plainJson: string,
  encSalt: string, macSalt: string): Promise<Envelope> {
  const master: Uint8Array = loadMaster(masterB64);
  const encKey: Uint8Array = await hmacSha256(master, utf8(encSalt));
  const macKey: Uint8Array = await hmacSha256(master, utf8(macSalt));
  const nonce: Uint8Array = randomBytes(NONCE_LEN);
  const out: GcmOut = await gcmEncrypt(encKey, nonce, utf8(plainJson));
  const ts: string = `${Date.now()}`;
  const nonceB64: string = b64e(nonce);
  const ctB64: string = b64e(out.ct);
  const tagB64: string = b64e(out.tag);
  const macInput: string = `${ts}.${nonceB64}.${ctB64}.${tagB64}`;
  const mac: Uint8Array = await hmacSha256(macKey, utf8(macInput));
  const env: Envelope = {
    v: ENV_V,
    alg: ENV_ALG,
    ts: ts,
    nonce: nonceB64,
    ct: ctB64,
    tag: tagB64,
    mac: b64e(mac)
  };
  return env;
}

/** 解开信封（校验算法标识 + MAC；时间窗由服务端权威校验，客户端不重复拦截） */
export async function openEnvelope(masterB64: string, env: Envelope,
  encSalt: string, macSalt: string): Promise<string> {
  if (env.alg !== ENV_ALG) {
    throw new Error(`unsupported envelope alg ${env.alg}`);
  }
  const master: Uint8Array = loadMaster(masterB64);
  const encKey: Uint8Array = await hmacSha256(master, utf8(encSalt));
  const macKey: Uint8Array = await hmacSha256(master, utf8(macSalt));
  const macInput: string = `${env.ts}.${env.nonce}.${env.ct}.${env.tag}`;
  const want: Uint8Array = await hmacSha256(macKey, utf8(macInput));
  const got: Uint8Array = b64d(env.mac);
  let diff = want.length === got.length ? 0 : 1;
  const n = Math.min(want.length, got.length);
  for (let i = 0; i < n; i++) {
    diff |= want[i] ^ got[i];
  }
  if (diff !== 0) {
    throw new Error('envelope mac mismatch');
  }
  const plain: Uint8Array = await gcmDecrypt(encKey, b64d(env.nonce), b64d(env.ct), b64d(env.tag));
  return unutf8(plain);
}

/** HTTPS POST JSON，返回响应正文（非 2xx 也返回正文：服务端错误体是明文 {ok:false,message}） */
export async function postJson(url: string, body: string): Promise<string> {
  const req: http.HttpRequest = http.createHttp();
  const header: Record<string, string> = { 'Content-Type': 'application/json' };
  const opts: http.HttpRequestOptions = {
    method: http.RequestMethod.POST,
    header: header,
    extraData: body,
    connectTimeout: 10000,
    readTimeout: 20000,
    expectDataType: http.HttpDataType.STRING
  };
  try {
    const res: http.HttpResponse = await req.request(url, opts);
    hilog.info(0, TAG, 'POST %{public}s → %{public}d', url, res.responseCode);
    return `${res.result}`;
  } finally {
    req.destroy();
  }
}

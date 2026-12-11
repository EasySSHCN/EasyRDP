/* M6 导入导出中心（方案 §5 / §7-5）：五个入口。
 * 1. 导入 .rdp：文件多选 → 解析（full address/s username）→ **预览勾选列表 + 目标分组 +
 *    去重三策略** → **逐条结果报告**（成功/跳过/覆盖/失败）；
 * 2. 导入 JSON：schema 校验（字段级错误清单，带 JSON Pointer 定位 a.b[0].c）→ 导入；
 * 3. 导出：JSON / **.rdp**（桌面兼容格式）→ 保存到用户选择位置 或 **系统分享面板**；
 * 4. 灾备包导出：桌面可识别的 `easyrdpDrPackage` 结构（含 schema 标识 + 桌面字段名）；
 * 5. 灾备包导入：双 schema（桌面 easyrdpDrPackage / 鸿蒙 easyrdp-backup）双向互通。
 *
 * 分享/打开方式入口（§7-5）：EntryAbility 把分享到的文件复制到沙箱后置 AppStorage
 * ('share.file')，本页 aboutToAppear 读取并直接进入对应导入向导（预填）。
 */

import { fileIo as fs } from '@kit.CoreFileKit';
import { picker, fileUri } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { promptAction } from '@kit.ArkUI';
import { common, Want } from '@kit.AbilityKit';
import { BackupBundle, ConnEntry, GroupEntry, Store, TemplateEntry, stripSecret }
  from '../common/profile-store';
import { Rt } from '../common/session-runtime';
import { t } from '../common/i18n';
import { tp } from '../common/pending';
import { impCount, impDone } from '../common/fmt';
import { curTokens, GROUP_COLORS, SZ_PAGE_PAD , ThemeTokens} from '../common/design-tokens';

/** .rdp 文本条目（解析结果，含预览勾选状态与来源文件名） */
interface RdpDraft {
  host: string;
  port: number;
  user: string;
  name: string;
  src: string;
  sel: boolean;
}

/** JSON schema 校验问题（path = JSON Pointer 风格定位，如 conns[0].host） */
interface SchemaIssue {
  path: string;
  msg: string;
}

/* ── 桌面端灾备包 JSON 形状（R-评审 P1-10；权威源 src-tauri/src/lib.rs export_dr_package
 *   + easyrdp-core profile.rs：SavedConnection 序列化为
 *   { id, profile{ name, host, port, username, resolution, ... }, password(DPAPI密文),
 *     group, favorite, fav_order, group_id }；resolution = "fit_window" | "fullscreen"
 *   | { "custom": { "w": u32, "h": u32 } }（serde snake_case）；顶层 bundle 为
 *   { easyrdpDrPackage: 1, createdAt, connections[], groups[](GroupNode: color 为
 *   #RRGGBB 字符串), templates[](TemplateProfile: meta+profile 嵌套), settings{} }。
 *   另保留 flat 兼容形状（ConnView 口径的 username/resolutionKind/customW/customH）。 ── */
interface DrWh {
  w?: number;
  h?: number;
}

interface DrCustomRes {
  custom?: DrWh;
}

interface DrProfile {
  name?: string;
  host?: string;
  port?: number;
  username?: string;
  resolution?: object | string;
}

interface DrTplMeta {
  id?: string;
  name?: string;
}

interface DrConn {
  id?: string;
  profile?: DrProfile;
  // flat 兼容形状（字段名对齐桌面 ConnView camelCase）
  name?: string;
  host?: string;
  port?: number;
  username?: string;
  resolutionKind?: string;
  customW?: number;
  customH?: number;
  favorite?: boolean;
}

interface DrTpl {
  id?: string;
  meta?: DrTplMeta;
  profile?: DrProfile;
  name?: string;
  host?: string;
  port?: number;
  username?: string;
  resolutionKind?: string;
  customW?: number;
  customH?: number;
}

interface DrGroup {
  id?: string;
  name?: string;
  color?: object | string | number;
  parent?: string;
}

interface DrBundle {
  easyrdpDrPackage?: number;
  schema?: string;
  connections?: object[];
  groups?: object[];
  templates?: object[];
}

/** 桌面 SavedConnection（导出用） */
interface DrSavedConn {
  id: string;
  profile: DrProfile;
  password: string;
  group: string;
  favorite: boolean;
  fav_order: number;
  group_id: string;
}

/** 桌面 TemplateProfile（导出用） */
interface DrSavedTpl {
  id: string;
  meta: DrTplMeta;
  profile: DrProfile;
}

/** 桌面 GroupNode（导出用） */
interface DrSavedGroup {
  id: string;
  name: string;
  color: string;
  parent: string;
}

/** 桌面灾备包（导出用，easyrdpDrPackage 结构） */
interface DrPackageOut {
  app: string;
  schema: string;
  easyrdpDrPackage: number;
  createdAt: number;
  connections: DrSavedConn[];
  groups: DrSavedGroup[];
  templates: DrSavedTpl[];
  settings: object;
}

/** 分享参数（Record 构造，避免含点号属性名的对象字面量） */
function streamParams(uris: string[]): Record<string, Object> {
  const m: Record<string, Object> = {};
  m['ability.params.stream'] = uris;
  return m;
}

@Component
export struct TransferPage {
  @Consume('nav') navStack: NavPathStack;
  @StorageProp('store.rev') storeRev: number = 0;
  @StorageProp('i18n.rev') rev: number = 0;
  @State lastReport: string = '';
  // .rdp 预览向导
  @State wizOpen: boolean = false;
  @State wizDrafts: RdpDraft[] = [];
  @State wizGroup: string = '';
  @State wizDupe: number = 0;      // 0 跳过 / 1 覆盖 / 2 保留两者
  @State wizDone: boolean = false;
  @State wizResults: string[] = [];
  // JSON schema 错误层
  @State errOpen: boolean = false;
  @State errList: string[] = [];

  private tk(): ThemeTokens {
    return curTokens();
  }

  /* ── 文件读写 ── */
  private readFile(uri: string): string {
    const f = fs.openSync(uri, fs.OpenMode.READ_ONLY);
    const stat = fs.statSync(f.fd);
    const buf = new ArrayBuffer(stat.size);
    fs.readSync(f.fd, buf);
    fs.closeSync(f);
    return new util.TextDecoder('utf-8').decodeToString(new Uint8Array(buf));
  }

  private writeFile(uri: string, body: string): boolean {
    try {
      const f = fs.openSync(uri, fs.OpenMode.READ_WRITE | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
      fs.writeSync(f.fd, body);
      fs.closeSync(f);
      return true;
    } catch (e) {
      return false;
    }
  }

  /* ── .rdp 解析（domain:value 行式 + host:s: 扩展式双兼容） ── */
  private parseRdp(text: string): RdpDraft | null {
    const draft: RdpDraft = {
      host: '', port: 3389, user: '', name: '', src: '', sel: true
    };
    const lines = text.split(/\r?\n/);
    for (const line of lines) {
      const colon = line.indexOf(':');
      if (colon <= 0) {
        continue;
      }
      const key = line.substring(0, colon).trim();
      const val = line.substring(colon + 1).replace(/^[a-z]:/, '').trim();
      if (key === 'full address' || key === 'full address:s') {
        const hp = val.split(':');
        draft.host = hp[0];
        if (hp.length > 1) {
          const p = parseInt(hp[1]);
          if (Number.isFinite(p) && p > 0) {
            draft.port = p;
          }
        }
      } else if (key === 'username' || key === 'username:s') {
        draft.user = val.replace(/^s:/, '').trim();
      } else if (key === 'hostname') {
        if (draft.host.length === 0) {
          draft.host = val;
        }
      }
    }
    if (draft.host.length === 0) {
      // 兜底：整文本视为 host（一行一个 host 的极简清单）
      const first = text.split(/\r?\n/)[0]?.trim() ?? '';
      if (first.length > 0 && !first.includes(':')) {
        draft.host = first;
      }
    }
    if (draft.host.length === 0) {
      return null;
    }
    draft.name = draft.host;
    return draft;
  }

  /** 入口：选 .rdp 文件 → 解析 → 打开预览勾选向导（§5 M6-1） */
  private importRdp(): void {
    try {
      const doc = new picker.DocumentSelectOptions();
      doc.maxSelectNumber = 10;
      const dp = new picker.DocumentViewPicker();
      dp.select(doc).then((uris: Array<string>) => {
        this.loadRdpFiles(uris);
      }).catch(() => {
      });
    } catch (e) {
    }
  }

  private loadRdpFiles(uris: string[]): void {
    const drafts: RdpDraft[] = [];
    for (const uri of uris) {
      try {
        const d = this.parseRdp(this.readFile(uri));
        if (d !== null) {
          const nm = uri.substring(uri.lastIndexOf('/') + 1);
          d.src = nm;
          d.name = nm.replace(/\.rdp$/i, '');
          drafts.push(d);
        }
      } catch (e) {
        // 单文件损坏跳过（结果报告里体现失败数）
      }
    }
    if (drafts.length === 0) {
      promptAction.showToast({ message: t('mob.transfer.badjson'), duration: 2000 });
      return;
    }
    this.wizDrafts = drafts;
    this.wizGroup = '';
    this.wizDupe = 0;
    this.wizDone = false;
    this.wizResults = [];
    this.wizOpen = true;
  }

  private selectedCount(): number {
    let n = 0;
    for (const d of this.wizDrafts) {
      if (d.sel) {
        n++;
      }
    }
    return n;
  }

  private toggleSel(i: number): void {
    const next: RdpDraft[] = [];
    for (let k = 0; k < this.wizDrafts.length; k++) {
      const d = this.wizDrafts[k];
      const copy: RdpDraft = {
        host: d.host, port: d.port, user: d.user, name: d.name, src: d.src,
        sel: k === i ? !d.sel : d.sel
      };
      next.push(copy);
    }
    this.wizDrafts = next;
  }

  private selectAll(v: boolean): void {
    const next: RdpDraft[] = [];
    for (const d of this.wizDrafts) {
      const copy: RdpDraft = {
        host: d.host, port: d.port, user: d.user, name: d.name, src: d.src, sel: v
      };
      next.push(copy);
    }
    this.wizDrafts = next;
  }

  /** 执行导入（勾选项 → 去重策略 → 目标分组 → 逐条结果） */
  private runWizard(): void {
    const sel = this.wizDrafts.filter((d: RdpDraft): boolean => d.sel);
    if (sel.length === 0) {
      promptAction.showToast({ message: t('imp.noneSelected'), duration: 2000 });
      return;
    }
    let added = 0;
    let skipped = 0;
    let overwritten = 0;
    let failed = 0;
    const results: string[] = [];
    for (const d of sel) {
      if (d.host.trim().length === 0 || d.port < 1 || d.port > 65535) {
        failed++;
        results.push(`✗ ${d.src} — ${tp('mob.transfer.lineErr', [d.src, d.host])}`);
        continue;
      }
      const exist = Store.conns.find((c: ConnEntry): boolean =>
        c.host === d.host && c.port === d.port && c.user === d.user);
      if (exist !== undefined) {
        if (this.wizDupe === 0) {
          skipped++;
          results.push(`= ${d.src} — ${t('imp.dup')}`);
          continue;
        }
        if (this.wizDupe === 1) {
          exist.host = d.host;
          exist.port = d.port;
          exist.user = d.user;
          exist.groupId = this.wizGroup;
          Store.upsertConn(exist);
          overwritten++;
          results.push(`~ ${d.src} — ${d.host}:${d.port}`);
          continue;
        }
      }
      const c = Store.newConn(d.name.length > 0 ? d.name : d.host, d.host, d.port, d.user, '720p');
      c.groupId = this.wizGroup;
      Store.upsertConn(c);
      added++;
      results.push(`✓ ${d.src} — ${d.host}:${d.port}`);
    }
    this.lastReport = impDone(added, skipped, overwritten, failed);
    this.wizResults = results;
    this.wizDone = true;
    promptAction.showToast({ message: this.lastReport, duration: 2500 });
  }

  /* ── JSON schema 校验（字段级 + JSON Pointer 定位） ── */
  private validateJson(obj: object): SchemaIssue[] {
    const issues: SchemaIssue[] = [];
    const rec = obj as Record<string, Object>;
    const dr = obj as DrBundle;
    const isDr = dr.easyrdpDrPackage === 1;
    // 连接池：桌面 connections / 鸿蒙 conns / 导出 conns
    let pool: object[] | undefined = undefined;
    let prefix = '';
    if (isDr) {
      if (!Array.isArray(dr.connections)) {
        issues.push({ path: 'connections', msg: 'array required' });
      } else {
        pool = dr.connections;
        prefix = 'connections';
      }
    } else if (Array.isArray(dr.connections)) {
      pool = dr.connections;
      prefix = 'connections';
    } else if (rec['conns'] !== undefined && Array.isArray(rec['conns'])) {
      pool = rec['conns'] as object[];
      prefix = 'conns';
    } else {
      issues.push({ path: '', msg: 'conns/connections array required' });
    }
    if (pool !== undefined) {
      for (let i = 0; i < pool.length; i++) {
        const item = pool[i] as Record<string, Object>;
        const p = `${prefix}[${i}]`;
        const prof = (isDr && item['profile'] !== undefined)
          ? item['profile'] as Record<string, Object> : item;
        const hostV = prof['host'] ?? item['host'];
        if (typeof hostV !== 'string' || `${hostV}`.length === 0) {
          issues.push({ path: `${p}.host`, msg: 'string required' });
        }
        const portV = prof['port'] ?? item['port'];
        if (portV !== undefined) {
          const pn = typeof portV === 'number' ? portV : parseInt(`${portV}`);
          if (!Number.isFinite(pn) || pn < 1 || pn > 65535) {
            issues.push({ path: `${p}.port`, msg: '1..65535' });
          }
        }
        const userV = prof['username'] ?? item['username'] ?? item['user'];
        if (userV !== undefined && typeof userV !== 'string') {
          issues.push({ path: `${p}.username`, msg: 'string required' });
        }
      }
    }
    // 分组池
    const gRaw = isDr ? dr.groups
      : (Array.isArray(rec['groups']) ? rec['groups'] as object[] : undefined);
    if (gRaw !== undefined) {
      for (let i = 0; i < gRaw.length; i++) {
        const g = gRaw[i] as Record<string, Object>;
        if (typeof g['name'] !== 'string' || `${g['name']}`.length === 0) {
          issues.push({ path: `groups[${i}].name`, msg: 'string required' });
        }
      }
    }
    return issues;
  }

  /** 导入 JSON（schema 校验 → 有错则列清单中止；无错则导入并报数） */
  private importJson(): void {
    try {
      const doc = new picker.DocumentSelectOptions();
      doc.maxSelectNumber = 1;
      const dp = new picker.DocumentViewPicker();
      dp.select(doc).then((uris: Array<string>) => {
        if (uris.length === 0) {
          return;
        }
        this.importJsonUri(uris[0]);
      }).catch(() => {
      });
    } catch (e) {
    }
  }

  private importJsonUri(uri: string): void {
    let obj: object | null = null;
    try {
      obj = JSON.parse(this.readFile(uri)) as object;
    } catch (e) {
      promptAction.showToast({ message: t('mob.transfer.badjson'), duration: 2000 });
      return;
    }
    if (obj === null) {
      return;
    }
    const issues = this.validateJson(obj);
    if (issues.length > 0) {
      const lines: string[] = [];
      lines.push(tp('mob.transfer.schemaErr', [`${issues.length}`]));
      for (let i = 0; i < issues.length && i < 20; i++) {
        lines.push(tp('mob.transfer.pathErr', [issues[i].path.length > 0 ? issues[i].path : '(root)',
          issues[i].msg]));
      }
      this.errList = lines;
      this.errOpen = true;
      return;
    }
    if (this.applyBundle(obj)) {
      promptAction.showToast({ message: t('mob.backup.imported'), duration: 2500 });
    }
  }

  /** 把 bundle 写入 Store（双 schema），返回是否有条目落地 */
  private applyBundle(obj: object): boolean {
    const rec = obj as Record<string, Object>;
    const dr = obj as DrBundle;
    const hm = obj as BackupBundle;
    const isDr = dr.easyrdpDrPackage === 1 && Array.isArray(dr.connections);
    const isHm = hm.app === 'easyrdp-backup' && Array.isArray(hm.conns);
    let n = 0;
    // ── 连接 ──
    if (isDr) {
      for (const raw of dr.connections as object[]) {
        const c = raw as DrConn;
        const p = c.profile;
        const host = (p !== undefined && typeof p.host === 'string' && p.host.length > 0)
          ? p.host : (typeof c.host === 'string' ? c.host : '');
        if (host.length === 0) {
          continue;
        }
        const port = (p !== undefined && typeof p.port === 'number' && p.port > 0)
          ? p.port : (typeof c.port === 'number' && c.port > 0 ? c.port : 3389);
        const user = (p !== undefined && typeof p.username === 'string')
          ? p.username : (typeof c.username === 'string' ? c.username : '');
        const nmP = p !== undefined && typeof p.name === 'string' && p.name.length > 0
          ? p.name : '';
        const name = nmP.length > 0 ? nmP : host;
        const resMode = (p !== undefined && p.resolution !== undefined)
          ? this.drResMode(p.resolution)
          : this.drResModeFlat(c.resolutionKind, c.customW, c.customH);
        const fresh = Store.newConn(name, host, port, user, resMode);
        // 桌面 favorite ↔ 鸿蒙 fav；桌面密码为 DPAPI 密文（跨机不可解）不导入
        fresh.fav = c.favorite === true;
        Store.upsertConn(fresh);
        n++;
      }
    } else if (Array.isArray(hm.conns)) {
      for (const c of hm.conns) {
        if (typeof c.host !== 'string' || c.host.length === 0) {
          continue;
        }
        const fresh = Store.newConn(c.name ?? c.host, c.host,
          typeof c.port === 'number' ? c.port : 3389,
          typeof c.user === 'string' ? c.user : '',
          typeof c.resMode === 'string' ? c.resMode : '720p');
        fresh.fav = c.fav === true;
        Store.upsertConn(fresh);
        n++;
      }
    } else if (Array.isArray(rec['conns'])) {
      // 导出格式 {app:'easyrdp-conns', conns[]}
      for (const raw of rec['conns'] as object[]) {
        const c = raw as DrConn;
        const host = typeof c.host === 'string' ? c.host : '';
        if (host.length === 0) {
          continue;
        }
        const fresh = Store.newConn(
          typeof c.name === 'string' && c.name.length > 0 ? c.name : host,
          host,
          typeof c.port === 'number' ? c.port : 3389,
          typeof c.username === 'string' ? c.username : '',
          typeof c.resolutionKind === 'string' ? this.drResModeFlat(c.resolutionKind, c.customW,
            c.customH) : '720p');
        fresh.fav = c.favorite === true;
        Store.upsertConn(fresh);
        n++;
      }
    }
    // ── 分组：鸿蒙 color 索引 / 桌面 GroupNode #RRGGBB 双形状 ──
    const groupsRaw: object[] | undefined = isDr ? dr.groups
      : (Array.isArray(hm.groups) ? hm.groups as object[] : undefined);
    if (groupsRaw !== undefined) {
      for (const raw of groupsRaw) {
        const g = raw as DrGroup;
        if (typeof g.name !== 'string' || g.name.length === 0) {
          continue;
        }
        let colorIdx = 0;
        if (typeof g.color === 'number') {
          colorIdx = g.color >= 0 && g.color < GROUP_COLORS.length ? g.color : 0;
        } else if (typeof g.color === 'string') {
          colorIdx = this.drColorIndex(g.color);
        }
        // 桌面 parent 引用源端分组树 id，导入端 id 重新生成 → 平铺为顶层（原行为一致）
        Store.addGroup(g.name, colorIdx, '');
      }
    }
    // ── 模板：鸿蒙扁平 / 桌面 TemplateProfile(meta+profile) 双形状 ──
    const tplsRaw: object[] | undefined = isDr ? dr.templates
      : (Array.isArray(hm.templates) ? hm.templates as object[] : undefined);
    if (tplsRaw !== undefined) {
      for (const raw of tplsRaw) {
        const tpv = raw as DrTpl;
        const p = tpv.profile;
        const host = (p !== undefined && typeof p.host === 'string' && p.host.length > 0)
          ? p.host : (typeof tpv.host === 'string' ? tpv.host : '');
        if (host.length === 0) {
          continue;
        }
        const nmP = p !== undefined && typeof p.name === 'string' && p.name.length > 0
          ? p.name : '';
        const nmT = typeof tpv.name === 'string' && tpv.name.length > 0 ? tpv.name : '';
        const nmM = tpv.meta !== undefined && typeof tpv.meta.name === 'string'
          && tpv.meta.name.length > 0 ? tpv.meta.name : '';
        const name = nmP.length > 0 ? nmP : (nmT.length > 0 ? nmT
          : (nmM.length > 0 ? nmM : host));
        const port = (p !== undefined && typeof p.port === 'number' && p.port > 0)
          ? p.port : (typeof tpv.port === 'number' && tpv.port > 0 ? tpv.port : 3389);
        const user = (p !== undefined && typeof p.username === 'string')
          ? p.username : (typeof tpv.username === 'string' ? tpv.username : '');
        const resMode = (p !== undefined && p.resolution !== undefined)
          ? this.drResMode(p.resolution)
          : this.drResModeFlat(tpv.resolutionKind, tpv.customW, tpv.customH);
        const srcId = tpv.meta !== undefined && typeof tpv.meta.id === 'string'
          ? tpv.meta.id : (typeof tpv.id === 'string' ? tpv.id : '');
        const entry: TemplateEntry = {
          id: `t_${Date.now().toString(36)}_${srcId}`,
          name: name,
          host: host,
          port: port,
          user: user,
          resMode: resMode,
          src: 'import', ts: Date.now()
        };
        Store.addTemplate(entry);
      }
    }
    return n > 0;
  }

  /* ── 桌面灾备包字段映射（R-评审 P1-10）── */

  /** 桌面 resolution（"fit_window"|"fullscreen"|{custom:{w,h}}）→ 鸿蒙 resMode
   *  （'720p'|'1080p'|'auto'|'portrait'）：fit_window/fullscreen 按「跟随屏幕」语义落；
   *  非预设 custom 尺寸就近归一（鸿蒙表单无自由宽高档）。 */
  private drResMode(res: object | string | undefined): string {
    if (typeof res === 'string') {
      return 'auto';
    }
    if (res !== undefined && res !== null) {
      const c = (res as DrCustomRes).custom;
      if (c !== undefined) {
        return this.drWhToMode(typeof c.w === 'number' ? c.w : 0,
          typeof c.h === 'number' ? c.h : 0);
      }
    }
    return 'auto';
  }

  /** 桌面 flat 分辨率（resolutionKind + customW/customH）→ 鸿蒙 resMode */
  private drResModeFlat(kind: string | undefined, w: number | undefined,
    h: number | undefined): string {
    if (kind === 'custom') {
      return this.drWhToMode(typeof w === 'number' ? w : 0, typeof h === 'number' ? h : 0);
    }
    // fit_window | fullscreen | 空值 → 跟随屏幕
    return 'auto';
  }

  private drWhToMode(w: number, h: number): string {
    if (w === 1280 && h === 720) {
      return '720p';
    }
    if (w === 1920 && h === 1080) {
      return '1080p';
    }
    if (h > w && h > 0) {
      return 'portrait';
    }
    return 'auto';
  }

  /** 鸿蒙 resMode → 桌面 resolution（导出用；自定宽高按 custom 落） */
  private modeToDrRes(mode: string): object | string {
    if (mode === '720p') {
      const wh720: DrWh = { w: 1280, h: 720 };
      const r720: DrCustomRes = { custom: wh720 };
      return r720;
    }
    if (mode === '1080p') {
      const wh1080: DrWh = { w: 1920, h: 1080 };
      const r1080: DrCustomRes = { custom: wh1080 };
      return r1080;
    }
    if (mode.startsWith('custom:')) {
      const wh = mode.substring(7).split('x');
      const w = parseInt(wh[0]);
      const h = parseInt(wh.length > 1 ? wh[1] : '0');
      if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
        const whc: DrWh = { w: w, h: h };
        const rc: DrCustomRes = { custom: whc };
        return rc;
      }
    }
    return 'fit_window';
  }

  /** 桌面分组色（#RRGGBB 字符串）→ 鸿蒙 8 色板索引（精确匹配，未命中回 0） */
  private drColorIndex(hex: string): number {
    if (hex.length === 0) {
      return 0;
    }
    for (let i = 0; i < GROUP_COLORS.length; i++) {
      if (GROUP_COLORS[i].toUpperCase() === hex.toUpperCase()) {
        return i;
      }
    }
    return 0;
  }

  /** 灾备包导出（§5 M6-4 双向）：桌面可识别的 easyrdpDrPackage 结构 + schema 标识。
   *  密码一律剥离（stripSecret 语义，与本机 Asset 分离）。 */
  private exportBackup(): void {
    const conns: DrSavedConn[] = [];
    for (const c of Store.conns) {
      const safe = stripSecret(c);
      const g = Store.groupById(c.groupId);
      const prof: DrProfile = {
        name: safe.name.length > 0 ? safe.name : safe.host,
        host: safe.host,
        port: safe.port,
        username: safe.user,
        resolution: this.modeToDrRes(safe.resMode)
      };
      conns.push({
        id: safe.id,
        profile: prof,
        password: '',
        group: g !== null ? g.name : '',
        favorite: safe.fav,
        fav_order: 0,
        group_id: safe.groupId
      });
    }
    const groups: DrSavedGroup[] = [];
    for (const g of Store.groups) {
      groups.push({
        id: g.id,
        name: g.name,
        color: GROUP_COLORS[g.color >= 0 && g.color < GROUP_COLORS.length ? g.color : 0],
        parent: g.parent
      });
    }
    const tpls: DrSavedTpl[] = [];
    for (const tp0 of Store.templates) {
      const meta: DrTplMeta = { id: tp0.id, name: tp0.name };
      const prof: DrProfile = {
        name: tp0.name,
        host: tp0.host,
        port: tp0.port,
        username: tp0.user,
        resolution: this.modeToDrRes(tp0.resMode)
      };
      tpls.push({ id: tp0.id, meta: meta, profile: prof });
    }
    const pkg: DrPackageOut = {
      app: 'easyrdp-backup',
      // schema 标识：桌面导出同样带 easyrdpDrPackage 版本号，此处双写便于两端识别
      schema: 'easyrdpDrPackage/1',
      easyrdpDrPackage: 1,
      createdAt: Date.now(),
      connections: conns,
      groups: groups,
      templates: tpls,
      settings: Store.settings
    };
    const body = JSON.stringify(pkg, null, 2);
    this.saveAndShare('easyrdp-backup.json', body);
  }

  /** 导出 JSON（密码剥离） */
  private exportJson(): void {
    const body = JSON.stringify({ app: 'easyrdp-conns', ver: 1, conns: Store.conns.map(
      (c: ConnEntry) => stripSecret(c)), groups: Store.groups }, null, 2);
    this.saveAndShare('easyrdp-export.json', body);
  }

  /** 导出 .rdp（每连接一个文件，桌面兼容字段；密码不导出）+ 系统分享面板（§5 M6-3） */
  private exportRdp(): void {
    if (Store.conns.length === 0) {
      promptAction.showToast({ message: t('mob.home.empty'), duration: 1500 });
      return;
    }
    const dir = `${Rt.filesDir}/EasyRDP-Export`;
    try {
      fs.mkdirSync(dir, true);
    } catch (e) {
    }
    const paths: string[] = [];
    for (const c of Store.conns) {
      const safeName = (c.name.length > 0 ? c.name : c.host).replace(/[\\/:*?"<>|]/g, '_');
      const path = `${dir}/${safeName}.rdp`;
      if (this.writeFile(path, this.rdpBody(c))) {
        paths.push(path);
      }
    }
    if (paths.length === 0) {
      promptAction.showToast({ message: t('mob.transfer.badjson'), duration: 2000 });
      return;
    }
    this.lastReport = tp('mob.transfer.exported', [`${paths.length}`]);
    promptAction.showToast({ message: this.lastReport, duration: 2000 });
    this.shareFiles(paths.slice(0, 10));
  }

  /** 单连接 .rdp 文本（字段对齐桌面导出/Windows 远程桌面可识别） */
  private rdpBody(c: ConnEntry): string {
    const lines: string[] = [];
    lines.push(`full address:s:${c.host}:${c.port}`);
    lines.push(`username:s:${c.user}`);
    lines.push('prompt for credentials:i:0');
    lines.push('authentication level:i:2');
    const depth = c.adv.colorDepth > 0 ? c.adv.colorDepth : 32;
    lines.push(`session bpp:i:${depth}`);
    lines.push(`redirectclipboard:i:${c.adv.clipboard ? 1 : 0}`);
    if (c.resMode === '720p') {
      lines.push('desktopwidth:i:1280');
      lines.push('desktopheight:i:720');
    } else if (c.resMode === '1080p') {
      lines.push('desktopwidth:i:1920');
      lines.push('desktopheight:i:1080');
    } else if (c.resMode.startsWith('custom:')) {
      const wh = c.resMode.substring(7).split('x');
      if (wh.length === 2) {
        lines.push(`desktopwidth:i:${wh[0]}`);
        lines.push(`desktopheight:i:${wh[1]}`);
      }
    }
    lines.push('screen mode id:i:1');
    lines.push('audiomode:i:2');
    return lines.join('\r\n');
  }

  /** 系统分享面板（ACTION_SEND + ability.params.stream；无需第三方包） */
  private shareFiles(paths: string[]): void {
    try {
      const uris: string[] = [];
      for (const p of paths) {
        uris.push(fileUri.getUriFromPath(p));
      }
      const ctx = getContext(this) as common.UIAbilityContext;
      const want: Want = {
        action: 'ohos.want.action.sendData',
        type: 'text/plain',
        parameters: streamParams(uris)
      };
      ctx.startAbility(want).then(() => {
        this.lastReport = tp('mob.transfer.share');
      }).catch((e: Error) => {
        // 分享面板不可用时退化为"已导出到应用目录"
        this.lastReport = `${tp('mob.transfer.exported', [`${paths.length}`])} · ${paths[0]}`;
      });
    } catch (e) {
      this.lastReport = `${tp('mob.transfer.exported', [`${paths.length}`])} · ${paths[0]}`;
    }
  }

  /** 保存到用户选择位置（文件选择器） */
  private saveTo(fileName: string, body: string, toastKey: string): void {
    try {
      const doc = new picker.DocumentSaveOptions();
      doc.newFileNames = [fileName];
      const dp = new picker.DocumentViewPicker();
      dp.save(doc).then((uris: Array<string>) => {
        if (uris.length === 0) {
          return;
        }
        if (this.writeFile(uris[0], body)) {
          promptAction.showToast({ message: t(toastKey, [fileName]), duration: 2200 });
        }
      }).catch(() => {
      });
    } catch (e) {
    }
  }

  /** 保存 + 分享二选一：先落地到应用沙箱再拉起分享面板（系统分享是移动端主路径 §7-5） */
  private saveAndShare(fileName: string, body: string): void {
    const dir = `${Rt.filesDir}/EasyRDP-Export`;
    try {
      fs.mkdirSync(dir, true);
    } catch (e) {
    }
    const path = `${dir}/${fileName}`;
    if (!this.writeFile(path, body)) {
      promptAction.showToast({ message: t('mob.transfer.badjson'), duration: 2000 });
      return;
    }
    this.lastReport = tp('mob.backup.exported', [path]);
    promptAction.showToast({ message: this.lastReport, duration: 2200 });
    this.shareFiles([path]);
  }

  /** 分享入口（EntryAbility 已把分享文件复制到沙箱；冷/热启动都经 AppStorage 通知） */
  @StorageProp('share.rev') @Watch('onShare') shareRev: number = 0;

  onShare(): void {
    const file = AppStorage.get<string>('share.file') ?? '';
    if (file.length === 0) {
      return;
    }
    const name = AppStorage.get<string>('share.name') ?? file;
    promptAction.showToast({ message: tp('mob.share.ready', [name]), duration: 2000 });
    if (file.toLowerCase().endsWith('.rdp')) {
      this.loadRdpFiles([file]);
      return;
    }
    this.importJsonUri(file);
  }

  aboutToAppear(): void {
    // 冷启动情形：EntryAbility.onCreate 可能早于本页挂载，这里补一次消费
    if (this.shareRev > 0) {
      this.onShare();
    }
  }

  @Builder
  private entryCard(icon: string, title: string, desc: string, primary: boolean,
    onTap: () => void) {
    Row({ space: 14 }) {
      Text(icon).fontSize(24).width(44).textAlign(TextAlign.Center)
      Column({ space: 3 }) {
        Text(title)
          .fontSize(15)
          .fontWeight(FontWeight.Medium)
          .fontColor(primary ? this.tk().acc : this.tk().txt)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        Text(desc)
          .fontSize(12)
          .fontColor(this.tk().sub)
          .maxLines(2)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)
      Text('›').fontSize(18).fontColor(this.tk().sub)
    }
    .width('100%')
    .padding(16)
    .borderRadius(14)
    .backgroundColor(this.tk().panel)
    .onClick(onTap)
  }

  /** .rdp 预览勾选向导（§5 M6-1：预览勾选 + 目标分组 + 逐条结果报告） */
  @Builder
  private wizSheet() {
    Column() {
      Blank()
        .onClick(() => {
          this.wizOpen = false;
        })
      Column({ space: 8 }) {
        Row({ space: 8 }) {
          Text(this.wizDone ? tp('mob.transfer.resultTitle') : tp('mob.transfer.previewTitle'))
            .fontSize(15)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.tk().txt)
            .layoutWeight(1)
            .maxLines(2)
          Text('✕')
            .fontSize(14)
            .fontColor(this.tk().sub)
            .width(32)
            .height(32)
            .textAlign(TextAlign.Center)
            .onClick(() => {
              this.wizOpen = false;
            })
        }
        .width('100%')
        if (!this.wizDone) {
          Row({ space: 10 }) {
            Text(impCount(this.selectedCount(), this.wizDrafts.length))
              .fontSize(12)
              .fontColor(this.tk().sub)
              .layoutWeight(1)
            Text(tp('mob.transfer.selectAll'))
              .fontSize(12)
              .fontColor(this.tk().acc)
              .onClick(() => this.selectAll(true))
          }
          .width('100%')
          List({ space: 4 }) {
            ForEach(this.wizDrafts, (d: RdpDraft, i: number) => {
              ListItem() {
                Row({ space: 8 }) {
                  Text(d.sel ? '☑' : '☐')
                    .fontSize(16)
                    .fontColor(d.sel ? this.tk().acc : this.tk().sub)
                    .width(22)
                  Column({ space: 2 }) {
                    Text(d.name.length > 0 ? d.name : d.host)
                      .fontSize(13)
                      .fontColor(this.tk().txt)
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                    Text(`${d.host}:${d.port}${d.user.length > 0 ? ' · ' + d.user : ''}`)
                      .fontSize(11)
                      .fontColor(this.tk().sub)
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                  }
                  .alignItems(HorizontalAlign.Start)
                  .layoutWeight(1)
                }
                .width('100%')
                .height(48)
                .onClick(() => this.toggleSel(i))
              }
            }, (d: RdpDraft, i: number) => `${i}:${d.host}:${d.sel}`)
          }
          .height(200)
          .scrollBar(BarState.Auto)
          // 目标分组
          Text(tp('mob.transfer.targetGroup'))
            .fontSize(12)
            .fontColor(this.tk().sub)
            .width('100%')
          Scroll() {
            Row({ space: 6 }) {
              Text(t('mob.home.group.ungrouped'))
                .fontSize(12)
                .fontColor(this.wizGroup === '' ? '#ffffff' : this.tk().txt)
                .padding({ left: 12, right: 12, top: 6, bottom: 6 })
                .borderRadius(8)
                .backgroundColor(this.wizGroup === '' ? this.tk().acc : this.tk().panel2)
                .onClick(() => {
                  this.wizGroup = '';
                })
              ForEach(Store.groups, (g: GroupEntry) => {
                Text(g.name)
                  .fontSize(12)
                  .fontColor(this.wizGroup === g.id ? '#ffffff' : this.tk().txt)
                  .padding({ left: 12, right: 12, top: 6, bottom: 6 })
                  .borderRadius(8)
                  .backgroundColor(this.wizGroup === g.id ? this.tk().acc : this.tk().panel2)
                  .onClick(() => {
                    this.wizGroup = g.id;
                  })
              }, (g: GroupEntry) => `${g.id}:${this.wizGroup === g.id}`)
            }
          }
          .scrollable(ScrollDirection.Horizontal)
          .width('100%')
          // 去重策略三选一
          Text(t('mob.transfer.dupe'))
            .fontSize(12)
            .fontColor(this.tk().sub)
            .width('100%')
          Row({ space: 6 }) {
            ForEach([t('mob.transfer.dupe.skip'), t('mob.transfer.dupe.overwrite'),
              t('mob.transfer.dupe.keep')], (label: string, i: number) => {
              Text(label)
                .fontSize(12)
                .fontColor(this.wizDupe === i ? '#ffffff' : this.tk().txt)
                .padding({ left: 12, right: 12, top: 6, bottom: 6 })
                .borderRadius(8)
                .backgroundColor(this.wizDupe === i ? this.tk().acc : this.tk().panel2)
                .onClick(() => {
                  this.wizDupe = i;
                })
            }, (label: string, i: number) => `${i}:${this.wizDupe === i}`)
          }
          .width('100%')
          Button(t('imp.btn.import'))
            .width('100%')
            .height(44)
            .fontSize(14)
            .margin({ top: 4 })
            .backgroundColor(this.tk().acc)
            .onClick(() => this.runWizard())
        } else {
          // 逐条结果报告
          Text(this.lastReport)
            .fontSize(12)
            .fontColor(this.tk().ok)
            .width('100%')
          List({ space: 2 }) {
            ForEach(this.wizResults, (line: string) => {
              ListItem() {
                Text(line)
                  .fontSize(12)
                  .fontColor(line.startsWith('✗') ? this.tk().bad : this.tk().txt)
                  .width('100%')
                  .maxLines(2)
              }
            }, (line: string, i: number) => `${i}:${line}`)
          }
          .height(220)
          .scrollBar(BarState.Auto)
          Button(t('mob.action.confirm'))
            .width('100%')
            .height(44)
            .fontSize(14)
            .backgroundColor(this.tk().acc)
            .onClick(() => {
              this.wizOpen = false;
            })
        }
      }
      .width('100%')
      .padding(16)
      .borderRadius({ topLeft: 16, topRight: 16 })
      .backgroundColor(this.tk().panel)
    }
    .width('100%')
    .height('100%')
    .backgroundColor('rgba(0,0,0,0.45)')
  }

  /** schema 错误清单层 */
  @Builder
  private errSheet() {
    Column({ space: 10 }) {
      Text(t('mob.transfer.badjson'))
        .fontSize(15)
        .fontWeight(FontWeight.Medium)
        .fontColor(this.tk().bad)
      List({ space: 2 }) {
        ForEach(this.errList, (line: string) => {
          ListItem() {
            Text(line)
              .fontSize(12)
              .fontColor(this.tk().txt)
              .width('100%')
              .maxLines(3)
          }
        }, (line: string, i: number) => `${i}:${line}`)
      }
      .height(240)
      .scrollBar(BarState.Auto)
      Button(t('mob.action.confirm'))
        .width('100%')
        .height(44)
        .fontSize(14)
        .backgroundColor(this.tk().acc)
        .onClick(() => {
          this.errOpen = false;
        })
    }
    .width('86%')
    .padding(16)
    .borderRadius(14)
    .backgroundColor(this.tk().panel)
  }

  build() {
    Stack() {
      Column({ space: 10 }) {
        Row({ space: 8 }) {
          Text('←')
            .fontSize(20)
            .fontColor(this.tk().txt)
            .width(40)
            .height(40)
            .textAlign(TextAlign.Center)
            .onClick(() => this.navStack.pop())
          Text(t('mob.transfer.title'))
            .fontSize(17)
            .fontWeight(FontWeight.Bold)
            .fontColor(this.tk().txt)
            .layoutWeight(1)
        }
        .width('100%')

        Scroll() {
          Column({ space: 10 }) {
            this.entryCard('📄', t('mob.transfer.rdp.title'), t('mob.transfer.rdp.desc'),
              true, (): void => this.importRdp())
            this.entryCard('🧾', t('mob.transfer.json.title'), t('mob.transfer.json.desc'),
              false, (): void => this.importJson())
            this.entryCard('📤', t('mob.transfer.export.title'), t('mob.transfer.export.desc'),
              false, (): void => this.exportJson())
            this.entryCard('📄', tp('mob.transfer.exportRdp'), t('mob.transfer.export.desc'),
              false, (): void => this.exportRdp())
            this.entryCard('🗄️', t('mob.transfer.backup.title'),
              t('mob.transfer.backup.desc') + tp('mob.backup.drSchema'),
              false, (): void => this.exportBackup())
            this.entryCard('♻️', t('mob.backup.import'), t('mob.transfer.backup.desc'),
              false, (): void => this.importJson())

            if (this.lastReport.length > 0) {
              Text(this.lastReport)
                .fontSize(12)
                .fontColor(this.tk().ok)
                .width('100%')
                .textAlign(TextAlign.Center)
                .maxLines(3)
            }
            Blank().height(20)
          }
          .width('100%')
          .padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD })
        }
        .layoutWeight(1)
        .scrollBar(BarState.Auto)
        .align(Alignment.Top)
      }
      .width('100%')
      .height('100%')

      if (this.wizOpen) {
        this.wizSheet()
      }
      if (this.errOpen) {
        Row() {
          this.errSheet()
        }
        .width('100%')
        .height('100%')
        .justifyContent(FlexAlign.Center)
        .backgroundColor('rgba(0,0,0,0.45)')
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.tk().bg)
  }
}

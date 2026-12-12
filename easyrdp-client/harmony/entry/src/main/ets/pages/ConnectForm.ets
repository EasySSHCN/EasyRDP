/* M2 连接表单（方案 §5）：四段折叠 Section（基本/网关/敲门/高级），
 * 结构对齐桌面表单折叠区；折叠区标题右侧状态摘要（已配置/未配置）；
 * 主机非空/端口 1-65535 内联红字校验；底部双按钮（保存 / 保存并连接）。
 * 新建（param=''）与编辑（param=connId）双模式；凭据走 securestore。
 *
 * 本轮补齐（方案 §5 M2）：
 * - 网关：备用网关列表增删、完整地址（https://host:port）粘贴解析、检测连通性、
 *   TOFU 指纹手动固定输入；
 * - 敲门：knockd.conf 文本导入（解析 sequence）、fwknop SPA 密钥随机生成；
 * - 高级：组合键预置（一键加入「我的组合键」）、自定义分辨率（宽×高）。
 */

import { promptAction } from '@kit.ArkUI';
import { picker, fileIo as fs } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { socket } from '@kit.NetworkKit';
import { ConnEntry, GroupEntry, Store } from '../common/profile-store';
import { Rt } from '../common/session-runtime';
import { t } from '../common/i18n';
import { tp } from '../common/pending';
import { randomToken } from '../common/feedbackclient';
import { curTokens, SZ_INPUT_H, SZ_PAGE_PAD , ThemeTokens} from '../common/design-tokens';

@Component
export struct ConnectForm {
  @Consume('nav') navStack: NavPathStack;
  @StorageProp('store.rev') storeRev: number = 0;
  @State editingId: string = '';
  // 基本区
  @State host: string = '';
  @State port: string = '3389';
  @State user: string = '';
  @State pass: string = '';
  @State name: string = '';
  @State showPass: boolean = false;
  @State resMode: string = '720p';
  @State groupId: string = '';
  @State colorIdx: number = 0;
  // 网关区
  @State gwOn: boolean = false;
  @State gwAddr: string = '';
  @State gwMode: string = 'token';
  @State gwToken: string = '';
  @State gwOtp: string = '';
  @State gwBackups: string[] = [];   // 备用网关列表（§5 M2 增删）
  @State gwFp: string = '';          // TOFU 已固定指纹（手动输入/固定）
  @State gwHealth: string = '';      // '' | running | ok | fail
  // 敲门区
  @State knockPre: string = '';
  @State knockSeq: string = '';
  @State spaKey: string = '';
  // 高级区
  @State depth: number = 32;
  @State clipOn: boolean = true;
  @State postCmd: string = '';
  // 自定义分辨率（§5 M2 分辨率「自定义」档）
  @State resW: string = '1920';
  @State resH: string = '1080';
  // 折叠
  @State secBasic: boolean = true;
  @State secGw: boolean = false;
  @State secKnock: boolean = false;
  @State secAdv: boolean = false;
  @State errHost: string = '';
  @State errPort: string = '';

  private tk(): ThemeTokens {
    return curTokens();
  }

  aboutToAppear(): void {
    // R-真机修复 P1(f1)：NavDestination 实例复用可能残留上一次的折叠态与焦点——
    // 进入表单强制复位为「基本区展开、其余折叠」，并清除全局残留焦点防 IME 自动弹出
    //（现象：连接 Tab + FAB 进入表单后短暂出现网关区 + IME，而非预期的顶部基本区）。
    this.secBasic = true;
    this.secGw = false;
    this.secKnock = false;
    this.secAdv = false;
    this.showPass = false;
    try {
      this.getUIContext().getFocusController().clearFocus();
    } catch (e) {
    }
    setTimeout(() => {
      // 转场动画结束后系统可能恢复残留焦点，二次兜底清除（350ms 内用户无法聚焦输入框）
      try {
        this.getUIContext().getFocusController().clearFocus();
      } catch (e) {
      }
    }, 350);
    const id = this.navStack.getParamByName('ConnectForm') as string | string[] | undefined;
    const connId = Array.isArray(id) ? `${id[0] ?? ''}` : `${id ?? ''}`;
    if (connId.length === 0) {
      // R-评审 P1-13：新建连接预填默认网关地址（设置页持久化值；gwOn 保持关，仅预填）
      this.gwAddr = Store.settings.gwDefault;
      return;
    }
    const c = Store.connById(connId);
    if (c === null) {
      return;
    }
    this.editingId = c.id;
    this.host = c.host;
    this.port = String(c.port);
    this.user = c.user;
    this.pass = Store.connPass(getContext(this), c.id);
    this.name = c.name;
    this.resMode = c.resMode;
    this.groupId = c.groupId;
    this.colorIdx = c.color;
    this.gwOn = c.gw.enabled;
    // R-评审 P1-13：连接自身未配置网关地址时，预填默认网关（gwOn 保持原状）
    this.gwAddr = c.gw.addr.length > 0 ? c.gw.addr : Store.settings.gwDefault;
    this.gwMode = c.gw.mode;
    this.gwToken = c.gw.token;
    this.gwOtp = c.gw.otp;
    this.gwBackups = c.gw.backupAddrs.slice();
    this.gwFp = c.gw.fp;
    this.knockPre = c.knock.preCmd;
    this.knockSeq = c.knock.knockd;
    this.spaKey = c.knock.spaKey;
    this.depth = c.adv.colorDepth;
    this.clipOn = c.adv.clipboard;
    this.postCmd = c.adv.postCmd;
    // 自定义分辨率回填（resMode = 'custom:WxH'）
    if (c.resMode.startsWith('custom:')) {
      const wh = c.resMode.substring(7).split('x');
      if (wh.length === 2) {
        this.resW = wh[0];
        this.resH = wh[1];
      }
    }
  }

  /* ── 网关地址解析（对齐桌面「完整地址粘贴解析」）──
   * 接受 https://host:port / http://host / wss://host:port / host:port，
   * 归一为 host:port（TLS 由协议头隐含：https/wss 默认 443、http/ws 默认 80，均在提示文案中说明）。 */
  private parseGwAddr(raw: string): string {
    let v = raw.trim();
    if (v.length === 0) {
      return '';
    }
    const lower = v.toLowerCase();
    let port = '443';
    if (lower.startsWith('https://')) {
      v = v.substring(8);
    } else if (lower.startsWith('http://')) {
      v = v.substring(7);
      port = '80';
    } else if (lower.startsWith('wss://')) {
      v = v.substring(6);
    } else if (lower.startsWith('ws://')) {
      v = v.substring(5);
      port = '80';
    } else {
      port = '';
    }
    // 去掉路径/查询
    const slash = v.indexOf('/');
    if (slash >= 0) {
      v = v.substring(0, slash);
    }
    const ci = v.lastIndexOf(':');
    if (ci > 0 && /^[0-9]+$/.test(v.substring(ci + 1))) {
      return v;
    }
    if (v.length === 0) {
      return '';
    }
    return port.length > 0 ? `${v}:${port}` : v;
  }

  /** 检测网关连通性（TCP 探测：主网关优先，失败按序试备用网关） */
  private async probeTcp(host: string, port: number): Promise<boolean> {
    try {
      const tcp: socket.TCPSocket = socket.constructTCPSocketInstance();
      const addr: socket.NetAddress = { address: host, port: port, family: 1 };
      const opts: socket.TCPConnectOptions = {
        address: addr,
        timeout: 4000
      };
      await tcp.connect(opts);
      tcp.close();
      return true;
    } catch (e) {
      return false;
    }
  }

  private async checkGw(): Promise<void> {
    this.gwHealth = 'running';
    const all: string[] = [];
    if (this.gwAddr.trim().length > 0) {
      all.push(this.parseGwAddr(this.gwAddr));
    }
    for (const b of this.gwBackups) {
      const nb = this.parseGwAddr(b);
      if (nb.length > 0) {
        all.push(nb);
      }
    }
    if (all.length === 0) {
      this.gwHealth = 'fail';
      promptAction.showToast({ message: t('form.gw.healthEmpty'), duration: 2000 });
      return;
    }
    for (const a of all) {
      const ci = a.lastIndexOf(':');
      const host = ci > 0 ? a.substring(0, ci) : a;
      const port = ci > 0 ? parseInt(a.substring(ci + 1)) : 443;
      const ok = await this.probeTcp(host, Number.isFinite(port) ? port : 443);
      if (ok) {
        this.gwHealth = 'ok';
        promptAction.showToast({ message: tp('mob.gw.healthOk', [a]), duration: 2000 });
        return;
      }
    }
    this.gwHealth = 'fail';
    promptAction.showToast({ message: t('form.gw.healthFail'), duration: 2000 });
  }

  /** knockd.conf 导入：解析 sequence 行 → 逗号序列 */
  private importKnockd(): void {
    try {
      const doc = new picker.DocumentSelectOptions();
      doc.maxSelectNumber = 1;
      const dp = new picker.DocumentViewPicker();
      dp.select(doc).then((uris: Array<string>) => {
        if (uris.length === 0) {
          return;
        }
        try {
          const f = fs.openSync(uris[0], fs.OpenMode.READ_ONLY);
          const stat = fs.statSync(f.fd);
          const buf = new ArrayBuffer(stat.size);
          fs.readSync(f.fd, buf);
          fs.closeSync(f);
          const text = new util.TextDecoder('utf-8').decodeToString(new Uint8Array(buf));
          // match 行取 sequence = 7000,8000,9000（knockd.conf 语法）
          const m = text.match(/sequence\s*=\s*([0-9，,\s]+)/i);
          if (m === null) {
            promptAction.showToast({ message: t('mob.transfer.badjson'), duration: 2000 });
            return;
          }
          const ports = m[1].split(/[,，\s]+/).filter((s: string) => s.length > 0);
          this.knockSeq = ports.join(',');
          promptAction.showToast({ message: tp('mob.knock.imported', [this.knockSeq]), duration: 2200 });
        } catch (e) {
          promptAction.showToast({ message: t('mob.transfer.badjson'), duration: 2000 });
        }
      }).catch(() => {
      });
    } catch (e) {
    }
  }

  /** 一组常用组合键预置（scheme §6.5 桌面 SAS 菜单同源；点击即加入「我的组合键」） */
  private comboPresets(): string[] {
    return ['Win+D', 'Win+E', 'Win+R', 'Win+L', 'Alt+Tab', 'Ctrl+Shift+Esc'];
  }

  /** 预置 → VK 序列（0x5B Win / 0x11 Ctrl / 0x12 Alt / 0x10 Shift） */
  private addPreset(name: string): void {
    let mods: number[] = [];
    let key: number = 0;
    if (name === 'Win+D') {
      mods = [0x5B];
      key = 0x44;
    } else if (name === 'Win+E') {
      mods = [0x5B];
      key = 0x45;
    } else if (name === 'Win+R') {
      mods = [0x5B];
      key = 0x52;
    } else if (name === 'Win+L') {
      mods = [0x5B];
      key = 0x4C;
    } else if (name === 'Alt+Tab') {
      mods = [0x12];
      key = 0x09;
    } else if (name === 'Ctrl+Shift+Esc') {
      mods = [0x11, 0x10];
      key = 0x1B;
    } else {
      return;
    }
    const exists = Store.combos.find((c) => c.name === name);
    if (exists !== undefined) {
      promptAction.showToast({ message: t('mob.toast.saved'), duration: 1200 });
      return;
    }
    Store.upsertCombo(Store.newCombo(name, mods, key));
    promptAction.showToast({ message: t('mob.toast.saved'), duration: 1200 });
  }

  private validate(): boolean {
    this.errHost = this.host.trim().length === 0 ? t('err.hostEmpty') : '';
    const p = parseInt(this.port);
    this.errPort = !Number.isFinite(p) || p < 1 || p > 65535 ? t('err.badPort', [this.port]) : '';
    return this.errHost.length === 0 && this.errPort.length === 0;
  }

  /** 分辨率提交值：自定义档折叠为 'custom:WxH'（Rt.resolveResolution 解析；非法回 auto） */
  private resModeValue(): string {
    if (this.resMode === 'custom') {
      const w = parseInt(this.resW);
      const h = parseInt(this.resH);
      if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
        return `custom:${w}x${h}`;
      }
      return 'auto';
    }
    return this.resMode;
  }

  private buildConn(): ConnEntry {
    const p = parseInt(this.port);
    const c: ConnEntry = Store.newConn(this.name.trim(), this.host.trim(),
      Number.isFinite(p) ? p : 3389, this.user.trim(), this.resModeValue());
    if (this.editingId.length > 0) {
      const old = Store.connById(this.editingId);
      if (old !== null) {
        c.id = old.id;
        c.fav = old.fav;
        c.lastTs = old.lastTs;
      }
    }
    c.groupId = this.groupId;
    c.color = this.colorIdx;
    c.gw.enabled = this.gwOn;
    c.gw.addr = this.gwAddr;
    c.gw.mode = this.gwMode;
    c.gw.token = this.gwToken;
    c.gw.otp = this.gwOtp;
    c.gw.backupAddrs = this.gwBackups.slice();
    c.gw.fp = this.gwFp;
    c.knock.preCmd = this.knockPre;
    c.knock.knockd = this.knockSeq;
    c.knock.spaKey = this.spaKey;
    c.adv.colorDepth = this.depth;
    c.adv.clipboard = this.clipOn;
    c.adv.postCmd = this.postCmd;
    return c;
  }

  private saveOnly(): void {
    if (!this.validate()) {
      return;
    }
    const c = this.buildConn();
    Store.upsertConn(c);
    Store.saveConnPass(getContext(this), c.id, this.pass);
    promptAction.showToast({ message: t('mob.toast.saved'), duration: 1500 });
    this.navStack.pop();
  }

  private saveAndConnect(): void {
    if (!this.validate()) {
      return;
    }
    const c = this.buildConn();
    Store.upsertConn(c);
    Store.saveConnPass(getContext(this), c.id, this.pass);
    // 方案 §7-4 第二档：连接前身份校验（bioCreds 开启时；密码已在本页输入，
    // 故用 App 层 bioGate 单一校验，不重复触发 Asset challenge 读）
    Store.bioGate(t('mob.bio.hint')).then((ok: boolean) => {
      if (!ok) {
        promptAction.showToast({ message: tp('mob.bio.denied'), duration: 2000 });
        return;
      }
      const key = Rt.startFromConn(c.id, c.name, c.host, c.port, c.user, this.pass, c.resMode);
      this.navStack.pop();
      if (key > 0) {
        this.navStack.pushPathByName('ConnectProgress', key);
      } else {
        promptAction.showToast({ message: t('mob.session.cap'), duration: 2000 });
      }
    }).catch(() => {
    });
  }

  @Builder
  private sectionHead(title: string, summary: string, open: boolean, toggle: () => void) {
    Row({ space: 8 }) {
      Text(open ? '▾' : '▸').fontSize(13).fontColor(this.tk().sub).width(16)
      Text(title)
        .fontSize(15)
        .fontWeight(FontWeight.Medium)
        .fontColor(this.tk().txt)
        .layoutWeight(1)
      if (summary.length > 0) {
        Text(summary)
          .fontSize(12)
          .fontColor(this.tk().sub)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
    }
    .width('100%')
    .height(44)
    .onClick(toggle)
  }

  @Builder
  private field(label: string, value: string, ph: string, onChange: (v: string) => void,
    isPass: boolean) {
    Column({ space: 4 }) {
      Text(label).fontSize(13).fontColor(this.tk().sub)
      Row() {
        TextInput({ text: value, placeholder: ph })
          .height(SZ_INPUT_H)
          .fontSize(14)
          .layoutWeight(1)
          .type(isPass && !this.showPass ? InputType.Password : InputType.Normal)
          .backgroundColor(this.tk().panel2)
          .fontColor(this.tk().txt)
          .placeholderColor(this.tk().sub)
          .onChange(onChange)
        if (isPass) {
          Text(this.showPass ? '🙈' : '👁')
            .fontSize(16)
            .width(40)
            .height(SZ_INPUT_H)
            .textAlign(TextAlign.Center)
            .onClick(() => {
              this.showPass = !this.showPass;
            })
        }
      }
      .width('100%')
    }
    .alignItems(HorizontalAlign.Start)
    .width('100%')
  }

  @Builder
  private errLine(msg: string) {
    if (msg.length > 0) {
      Text(msg)
        .fontSize(12)
        .fontColor(this.tk().bad)
        .width('100%')
    }
  }

  build() {
    Column() {
      // 顶栏：返回 + 标题 + 保存
      Row({ space: 8 }) {
        Text('←')
          .fontSize(20)
          .fontColor(this.tk().txt)
          .width(40)
          .height(40)
          .textAlign(TextAlign.Center)
          .onClick(() => this.navStack.pop())
        Text(this.editingId.length > 0 ? t('mob.form.title.edit') : t('mob.form.title.new'))
          .fontSize(17)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.tk().txt)
          .layoutWeight(1)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        Text(t('mob.action.save'))
          .fontSize(14)
          .fontColor(this.tk().acc)
          .padding({ left: 12, right: 12, top: 8, bottom: 8 })
          .onClick(() => this.saveOnly())
      }
      .width('100%')
      .padding({ left: 8, right: 8, top: 8 })

      Scroll() {
        Column({ space: 12 }) {
          // ── 基本 ──
          Column({ space: 8 }) {
            this.sectionHead(t('mob.form.section.basic'), '', this.secBasic, () => {
              this.secBasic = !this.secBasic;
            })
            if (this.secBasic) {
              this.field(t('form.label.host'), this.host, '10.0.0.11', (v: string) => {
                this.host = v;
              }, false)
              this.errLine(this.errHost)
              this.field(t('form.label.port'), this.port, '3389', (v: string) => {
                this.port = v;
              }, false)
              this.errLine(this.errPort)
              this.field(t('form.label.username'), this.user, 'Administrator', (v: string) => {
                this.user = v;
              }, false)
              this.field(t('form.label.password'), this.pass, '', (v: string) => {
                this.pass = v;
              }, true)
              this.field(t('form.label.name'), this.name, t('mob.form.nameAuto'), (v: string) => {
                this.name = v;
              }, false)
              // 分组
              Column({ space: 4 }) {
                Text(t('form.label.group')).fontSize(13).fontColor(this.tk().sub)
                Scroll() {
                  Row({ space: 6 }) {
                    Text(t('mob.home.group.ungrouped'))
                      .fontSize(13)
                      .fontColor(this.groupId === '' ? '#ffffff' : this.tk().txt)
                      .padding({ left: 12, right: 12, top: 8, bottom: 8 })
                      .borderRadius(8)
                      .backgroundColor(this.groupId === '' ? this.tk().acc : this.tk().panel2)
                      .onClick(() => {
                        this.groupId = '';
                      })
                    ForEach(Store.groups, (g: GroupEntry) => {
                      Text(g.name)
                        .fontSize(13)
                        .fontColor(this.groupId === g.id ? '#ffffff' : this.tk().txt)
                        .padding({ left: 12, right: 12, top: 8, bottom: 8 })
                        .borderRadius(8)
                        .backgroundColor(this.groupId === g.id ? this.tk().acc : this.tk().panel2)
                        .onClick(() => {
                          this.groupId = g.id;
                          this.colorIdx = g.color;
                        })
                    }, (g: GroupEntry) => `${g.id}:${this.groupId === g.id}`)
                  }
                }
                .scrollable(ScrollDirection.Horizontal)
                .width('100%')
              }
              .alignItems(HorizontalAlign.Start)
              .width('100%')
              // 分辨率预设（含竖屏比例 §7-8、自定义档 §5 M2）
              Column({ space: 4 }) {
                Text(t('mob.form.res.label')).fontSize(13).fontColor(this.tk().sub)
                Scroll() {
                  Row({ space: 6 }) {
                    ForEach(['720p', '1080p', 'auto', 'portrait', 'custom'], (m: string) => {
                      Text(m === '720p' ? t('mob.form.res.720p')
                        : (m === '1080p' ? t('mob.form.res.1080p')
                          : (m === 'auto' ? t('mob.form.res.followScreen')
                            : (m === 'portrait' ? t('mob.form.res.portrait')
                              : t('mob.form.res.custom')))))
                        .fontSize(13)
                        .fontColor(this.resMode === m ? '#ffffff' : this.tk().txt)
                        .padding({ left: 12, right: 12, top: 8, bottom: 8 })
                        .borderRadius(8)
                        .backgroundColor(this.resMode === m ? this.tk().acc : this.tk().panel2)
                        .onClick(() => {
                          this.resMode = m;
                        })
                    }, (m: string) => `${m}:${this.resMode === m}`)
                  }
                }
                .scrollable(ScrollDirection.Horizontal)
                .width('100%')
                // 自定义档：宽 × 高（对齐桌面 form.ph.cw / form.ph.ch）
                if (this.resMode === 'custom') {
                  Row({ space: 8 }) {
                    TextInput({ text: this.resW, placeholder: t('form.ph.cw') })
                      .height(40)
                      .fontSize(13)
                      .layoutWeight(1)
                      .type(InputType.Number)
                      .backgroundColor(this.tk().panel2)
                      .fontColor(this.tk().txt)
                      .onChange((v: string) => {
                        this.resW = v;
                      })
                    Text('×').fontSize(13).fontColor(this.tk().sub)
                    TextInput({ text: this.resH, placeholder: t('form.ph.ch') })
                      .height(40)
                      .fontSize(13)
                      .layoutWeight(1)
                      .type(InputType.Number)
                      .backgroundColor(this.tk().panel2)
                      .fontColor(this.tk().txt)
                      .onChange((v: string) => {
                        this.resH = v;
                      })
                  }
                  .width('100%')
                }
              }
              .alignItems(HorizontalAlign.Start)
              .width('100%')
            }
          }
          .width('100%')
          .padding(SZ_PAGE_PAD)
          .borderRadius(14)
          .backgroundColor(this.tk().panel)

          // ── 网关 ──
          Column({ space: 8 }) {
            this.sectionHead(t('mob.form.section.gateway'),
              this.gwOn ? t('mob.form.summary.on') : t('mob.form.summary.off'),
              this.secGw, () => {
                this.secGw = !this.secGw;
              })
            if (this.secGw) {
              Row({ space: 8 }) {
                Text(t('mob.form.gw.enable')).fontSize(14).fontColor(this.tk().txt).layoutWeight(1)
                Toggle({ type: ToggleType.Switch, isOn: this.gwOn })
                  .selectedColor(this.tk().acc)
                  .onChange((on: boolean) => {
                    this.gwOn = on;
                  })
              }
              .width('100%')
              if (this.gwOn) {
                // R-真机修复 P1：网关地址占位对齐桌面权威口径 form.ph.gwHost（官方云网关
                // = easyrdp.cn，可粘贴完整 https:// 地址）——消除任何旧域名占位残留
                this.field(t('mob.form.gw.addr'), this.gwAddr, t('form.ph.gwHost'), (v: string) => {
                  this.gwAddr = v;
                  // 完整地址粘贴解析（对齐桌面）：带协议头时即时归一为 host:port
                  if (v.includes('://')) {
                    const norm = this.parseGwAddr(v);
                    if (norm.length > 0) {
                      this.gwAddr = norm;
                      promptAction.showToast({
                        message: tp('mob.gw.pasteParsed', [norm]), duration: 1800
                      });
                    }
                  }
                }, false)
                // 检测连通性（TCP 探测主/备网关）
                Row({ space: 10 }) {
                  Button(this.gwHealth === 'running' ? '…' : t('mob.gw.health.check'))
                    .height(40)
                    .fontSize(13)
                    .layoutWeight(1)
                    .backgroundColor(this.gwHealth === 'ok' ? this.tk().ok
                      : (this.gwHealth === 'fail' ? this.tk().bad : this.tk().panel2))
                    .fontColor(this.gwHealth === '' ? this.tk().txt : '#ffffff')
                    .onClick(() => {
                      this.checkGw();
                    })
                  Text(this.gwHealth === 'running' ? t('form.gw.healthRunning')
                    : (this.gwHealth === 'fail' ? t('form.gw.healthFail') : ''))
                    .fontSize(11)
                    .fontColor(this.tk().sub)
                    .layoutWeight(1)
                }
                .width('100%')
                // 备用网关列表（增删；主网关失败时按序切换）
                Column({ space: 4 }) {
                  Text(t('form.gw.fbTitle'))
                    .fontSize(11)
                    .fontColor(this.tk().sub)
                    .width('100%')
                  ForEach(this.gwBackups, (b: string, i: number) => {
                    Row({ space: 8 }) {
                      TextInput({ text: b, placeholder: t('form.gw.fbHostPh') })
                        .height(40)
                        .fontSize(13)
                        .layoutWeight(1)
                        .backgroundColor(this.tk().panel2)
                        .fontColor(this.tk().txt)
                        .onChange((v: string) => {
                          const next: string[] = this.gwBackups.slice();
                          next[i] = v;
                          this.gwBackups = next;
                        })
                      Text('✕')
                        .fontSize(14)
                        .fontColor(this.tk().bad)
                        .width(34)
                        .height(40)
                        .textAlign(TextAlign.Center)
                        .onClick(() => {
                          const next: string[] = this.gwBackups.slice();
                          next.splice(i, 1);
                          this.gwBackups = next;
                        })
                    }
                    .width('100%')
                  }, (b: string, i: number) => `${i}:${b}`)
                  Text(t('form.gw.fbAdd'))
                    .fontSize(12)
                    .fontColor(this.tk().acc)
                    .padding({ top: 4, bottom: 4 })
                    .onClick(() => {
                      this.gwBackups = this.gwBackups.concat(['']);
                    })
                }
                .width('100%')
                .alignItems(HorizontalAlign.Start)
                // 认证方式（Token / 用户名密码，桌面 form.gw.authToken/authUserPass）
                Row({ space: 6 }) {
                  Text(t('form.gw.authToken')).fontSize(13)
                    .fontColor(this.gwMode === 'token' ? '#ffffff' : this.tk().txt)
                    .padding({ left: 12, right: 12, top: 8, bottom: 8 })
                    .borderRadius(8)
                    .backgroundColor(this.gwMode === 'token' ? this.tk().acc : this.tk().panel2)
                    .onClick(() => {
                      this.gwMode = 'token';
                    })
                  Text(t('form.gw.authUserPass')).fontSize(13)
                    .fontColor(this.gwMode === 'password' ? '#ffffff' : this.tk().txt)
                    .padding({ left: 12, right: 12, top: 8, bottom: 8 })
                    .borderRadius(8)
                    .backgroundColor(this.gwMode === 'password' ? this.tk().acc : this.tk().panel2)
                    .onClick(() => {
                      this.gwMode = 'password';
                    })
                }
                .width('100%')
                this.field(t('mob.form.gw.token'), this.gwToken, '', (v: string) => {
                  this.gwToken = v;
                }, false)
                this.field(t('mob.form.gw.otp'), this.gwOtp, '123456', (v: string) => {
                  this.gwOtp = v;
                }, false)
                // TOFU：已存指纹提示 + 手动固定输入（导出剥离指纹，见 profile-store.stripSecret）
                Column({ space: 4 }) {
                  Row({ space: 8 }) {
                    Text(this.gwFp.length > 0 ? tp('mob.gw.fpPinned') : t('mob.form.gw.fpHint'))
                      .fontSize(11)
                      .fontColor(this.gwFp.length > 0 ? this.tk().ok : this.tk().sub)
                      .layoutWeight(1)
                      .maxLines(2)
                    if (this.gwFp.length > 0) {
                      Text(t('mob.fp.clear'))
                        .fontSize(11)
                        .fontColor(this.tk().bad)
                        .onClick(() => {
                          this.gwFp = '';
                        })
                    }
                  }
                  .width('100%')
                  TextInput({ text: this.gwFp, placeholder: tp('mob.gw.fpPh') })
                    .height(40)
                    .fontSize(12)
                    .backgroundColor(this.tk().panel2)
                    .fontColor(this.tk().txt)
                    .onChange((v: string) => {
                      this.gwFp = v.trim();
                    })
                  if (this.gwFp.length > 0) {
                    Text(tp('mob.gw.fpPin'))
                      .fontSize(12)
                      .fontColor(this.tk().acc)
                      .onClick(() => {
                        Store.addFingerprint(this.gwFp);
                        promptAction.showToast({ message: tp('mob.gw.fpPinned'), duration: 1500 });
                      })
                  }
                }
                .width('100%')
                .alignItems(HorizontalAlign.Start)
              }
            }
          }
          .width('100%')
          .padding(SZ_PAGE_PAD)
          .borderRadius(14)
          .backgroundColor(this.tk().panel)

          // ── 端口敲门 ──
          Column({ space: 8 }) {
            this.sectionHead(t('mob.form.section.knock'),
              (this.knockPre.length > 0 || this.knockSeq.length > 0 || this.spaKey.length > 0)
                ? t('mob.form.summary.on') : t('mob.form.summary.off'),
              this.secKnock, () => {
                this.secKnock = !this.secKnock;
              })
            if (this.secKnock) {
              this.field(t('mob.form.knock.pre'), this.knockPre, '', (v: string) => {
                this.knockPre = v;
              }, false)
              this.field(t('mob.form.knock.seq'), this.knockSeq, '6000,7000,8000', (v: string) => {
                this.knockSeq = v;
              }, false)
              // knockd.conf 文本导入（解析 sequence 行）
              Text(tp('mob.knock.importKnockd'))
                .fontSize(12)
                .fontColor(this.tk().acc)
                .padding({ top: 2, bottom: 6 })
                .onClick(() => this.importKnockd())
              this.field(t('mob.form.knock.spa'), this.spaKey, '', (v: string) => {
                this.spaKey = v;
              }, true)
              // fwknop SPA 密钥随机生成（32 字节 CSPRNG → base64url，去掉填充）
              Text(tp('mob.knock.genSpa'))
                .fontSize(12)
                .fontColor(this.tk().acc)
                .padding({ top: 2 })
                .onClick(() => {
                  this.spaKey = randomToken(32);
                })
            }
          }
          .width('100%')
          .padding(SZ_PAGE_PAD)
          .borderRadius(14)
          .backgroundColor(this.tk().panel)

          // ── 高级 ──
          Column({ space: 8 }) {
            this.sectionHead(t('mob.form.section.advanced'),
              (this.depth !== 32 || !this.clipOn || this.postCmd.length > 0)
                ? t('mob.form.summary.on') : t('mob.form.summary.off'),
              this.secAdv, () => {
                this.secAdv = !this.secAdv;
              })
            if (this.secAdv) {
              Column({ space: 4 }) {
                Text(t('mob.form.adv.depth')).fontSize(13).fontColor(this.tk().sub)
                Row({ space: 6 }) {
                  ForEach([32, 24, 16], (d: number) => {
                    Text(`${d}`)
                      .fontSize(13)
                      .fontColor(this.depth === d ? '#ffffff' : this.tk().txt)
                      .padding({ left: 14, right: 14, top: 8, bottom: 8 })
                      .borderRadius(8)
                      .backgroundColor(this.depth === d ? this.tk().acc : this.tk().panel2)
                      .onClick(() => {
                        this.depth = d;
                      })
                  }, (d: number) => `${d}:${this.depth === d}`)
                }
                .width('100%')
              }
              .alignItems(HorizontalAlign.Start)
              .width('100%')
              Row({ space: 8 }) {
                Text(t('mob.form.adv.clip')).fontSize(14).fontColor(this.tk().txt).layoutWeight(1)
                Toggle({ type: ToggleType.Switch, isOn: this.clipOn })
                  .selectedColor(this.tk().acc)
                  .onChange((on: boolean) => {
                    this.clipOn = on;
                  })
              }
              .width('100%')
              this.field(t('mob.form.adv.post'), this.postCmd, '', (v: string) => {
                this.postCmd = v;
              }, false)
              // 组合键预置（§5 M2 高级区；点击即加入「我的组合键」，与组合键面板同源 Store.combos）
              Column({ space: 4 }) {
                Text(tp('mob.form.adv.comboPreset'))
                  .fontSize(11)
                  .fontColor(this.tk().sub)
                  .width('100%')
                Scroll() {
                  Row({ space: 6 }) {
                    ForEach(this.comboPresets(), (nm: string) => {
                      Text(nm)
                        .fontSize(12)
                        .fontColor(this.tk().txt)
                        .padding({ left: 12, right: 12, top: 6, bottom: 6 })
                        .borderRadius(8)
                        .backgroundColor(this.tk().panel2)
                        .onClick(() => this.addPreset(nm))
                    }, (nm: string) => nm)
                  }
                }
                .scrollable(ScrollDirection.Horizontal)
                .width('100%')
              }
              .width('100%')
              .alignItems(HorizontalAlign.Start)
            }
          }
          .width('100%')
          .padding(SZ_PAGE_PAD)
          .borderRadius(14)
          .backgroundColor(this.tk().panel)

          Blank().height(12)
        }
        .width('100%')
        .padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 12 })
      }
      .layoutWeight(1)
      .scrollBar(BarState.Auto)
      .align(Alignment.Top)

      // 底部双按钮（主次分明）
      Row({ space: 12 }) {
        Button() {
          Text(t('mob.action.save'))
            .fontSize(15)
            .maxFontSize(15)
            .minFontSize(12)
            .maxLines(1)
            .fontColor(this.tk().txt)
        }
        .layoutWeight(1)
        .height(46)
        .backgroundColor(this.tk().panel2)
        .onClick(() => this.saveOnly())
        Button() {
          Text(t('mob.action.saveConnect'))
            .fontSize(15)
            .maxFontSize(15)
            .minFontSize(12)
            .maxLines(1)
            .fontColor('#ffffff')
        }
        .layoutWeight(1.6)
        .height(46)
        .backgroundColor(this.tk().acc)
        .onClick(() => this.saveAndConnect())
      }
      .width('100%')
      .padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 10, bottom: 16 })
      .backgroundColor(this.tk().panel)
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.tk().bg)
  }
}

import bridgeAny from 'libeasyrdp_napi.so';
import { fileIo as fs } from '@kit.CoreFileKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { util } from '@kit.ArkTS';

// 显式接口钉住 NAPI 面（编译器未从 .d.ts 解析 so 模块时 import 为 any，
// 双重 cast 为 ArkTS 合法写法，全部调用点获得静态类型）
interface EasyRdpBridge {
  version(): string;
  rdpSetLogDir(dir: string): void;
  rdpConnect(host: string, port: number, username: string, password: string,
    width: number, height: number,
    onEvent: (err: Error | null, msg: string) => void): number;
  rdpInputMouse(sessionId: number, x: number, y: number, button: string, action: string): void;
  rdpInputKey(sessionId: number, keyCode: string, down: boolean): void;
  rdpDisconnect(sessionId: number): void;
}
const bridge = bridgeAny as object as EasyRdpBridge;

const TAG: string = 'easyrdp-poc';

/**
 * EasyRDP P0 首帧验证页（EasySSH H2 PocPage 同款模式，不动业务首页 Index）。
 * 自动序列：version → rdpSetLogDir(filesDir) → rdpConnect(la.trae.show:3389)
 * → 首帧 JPEG 落盘 → 3s 后鼠标点击冒烟 → 8s 后断开闭环。
 * 通过 hdc shell aa start -a EntryAbility -b cn.easyrdp.client --ps poc 1
 * [--ps pocHost h --ps pocPort p --ps pocUser u --ps pocPass p] 打开。
 * hilog tag: easyrdp-poc；帧文件: <filesDir>/frame_<SEQ>.jpg（前 5 帧）。
 */
@Entry
@Component
struct RdpPocPage {
  @State versionText: string = '(pending)';
  @State statusText: string = '(idle)';
  @State frameCount: number = 0;
  @State fpsText: string = '-';
  @State lastFrame: string = '-';
  @State connId: number = -1;
  @State logLines: string[] = [];
  // 最新帧 dataurl（画面可视化 + snapshot_display 截屏取证；沙箱帧文件
  // shell uid 拉不出，屏幕截图是唯一全链人工可辨证据通道）
  @State latestFrameDataUrl: string = '';
  private filesDir: string = '';
  private savedFrames: number = 0;
  private firstFrameAt: number = 0;
  private clicked: boolean = false;
  private disconnectTimer: number = -1;
  private clickTimer: number = -1;
  private moveTimers: number[] = [];
  private frameIntervals: number[] = [];
  private lastFrameTs: number = 0;
  private lastSavedTs: number = 0;
  private moveCount: number = 0;

  private log(s: string): void {
    const line = `${new Date().toISOString().substring(11, 23)} ${s}`;
    this.logLines.push(line);
    if (this.logLines.length > 200) {
      this.logLines.splice(0, this.logLines.length - 200);
    }
    hilog.info(0, TAG, '%{public}s', line);
  }

  private targetHost(): string {
    const v = AppStorage.get<string>('pocHost');
    return (v && v.length > 0) ? v : 'la.trae.show';
  }

  private targetPort(): number {
    const v = AppStorage.get<string>('pocPort');
    const n = v ? parseInt(v) : NaN;
    return Number.isFinite(n) ? n : 3389;
  }

  private targetUser(): string {
    const v = AppStorage.get<string>('pocUser');
    return (v && v.length > 0) ? v : 'hmtest';
  }

  private targetPass(): string {
    const v = AppStorage.get<string>('pocPass');
    return (v && v.length > 0) ? v : 'HmTest2026!';
  }

  private targetHold(): number {
    const v = AppStorage.get<string>('pocHold');
    const n = v ? parseInt(v) : NaN;
    return Number.isFinite(n) && n > 0 ? n : 25;
  }

  private targetMoveWin(): number {
    const v = AppStorage.get<string>('pocMoveWin');
    const n = v ? parseInt(v) : NaN;
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  private intervalSummary(): string {
    if (this.frameIntervals.length === 0) {
      return 'n/a';
    }
    const arr: number[] = [...this.frameIntervals].sort((a: number, b: number) => a - b);
    const n = arr.length;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      sum += arr[i];
    }
    const p95 = arr[Math.min(n - 1, Math.floor(n * 0.95))];
    return `n=${n} min=${arr[0]} avg=${(sum / n).toFixed(0)} p95=${p95} max=${arr[n - 1]} ms`;
  }

  private startMoveLoop(durationS: number): void {
    if (this.connId <= 0) {
      return;
    }
    this.log(`move loop start (${durationS}s)`);
    const total = durationS * 10; // 100ms 间隔
    for (let i = 0; i < total; i++) {
      const id = setTimeout(() => {
        if (this.connId <= 0) {
          return;
        }
        // 全屏伪随机扫描（1280x720 内，触发悬停/焦点/光标渲染）
        const x = 40 + ((this.moveCount * 53) % 1200);
        const y = 40 + ((this.moveCount * 31) % 640);
        this.moveCount++;
        try {
          bridge.rdpInputMouse(this.connId, x, y, 'left', 'move');
          // 每 20 次移动注入一次左键点击：扫过面板/菜单/图标时产生真实
          // 窗口级重绘（菜单开合/图标悬停/启动器），用于压测管线持续帧率
          if (this.moveCount % 20 === 0) {
            bridge.rdpInputMouse(this.connId, x, y, 'left', 'down');
            bridge.rdpInputMouse(this.connId, x, y, 'left', 'up');
          }
        } catch (e) {
          // 会话可能已断开
        }
      }, i * 100);
      this.moveTimers.push(id);
    }
    const endId = setTimeout(() => this.log(`move loop end (moves=${this.moveCount})`), total * 100 + 50);
    this.moveTimers.push(endId);
  }

  private saveFrame(name: string, data: Uint8Array): void {
    try {
      const path = `${this.filesDir}/${name}`;
      const f = fs.openSync(path, fs.OpenMode.READ_WRITE | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
      fs.writeSync(f.fd, data.buffer as ArrayBuffer);
      fs.closeSync(f.fd);
      this.log(`saved ${path} (${data.length} bytes)`);
    } catch (e) {
      const err = e as Error;
      this.log(`saveFrame ${name} failed: ${err.message}`);
    }
  }

  private onEvent = (err: Error | null, msg: string): void => {
    if (err) {
      this.log(`onEvent err: ${err.message}`);
      return;
    }
    if (msg.startsWith('f:')) {
      const p1 = msg.indexOf('|');
      const b64 = msg.substring(2, p1);
      const params = msg.substring(p1 + 1);
      const kv: Map<string, string> = new Map();
      params.split('|').forEach((p: string) => {
        const eq = p.indexOf('=');
        if (eq > 0) {
          kv.set(p.substring(0, eq), p.substring(eq + 1));
        }
      });
      const w = kv.get('W') ?? '?';
      const h = kv.get('H') ?? '?';
      const seq = kv.get('SEQ') ?? '?';
      const src = kv.get('SRC') ?? '?';
      this.frameCount++;
      const now = Date.now();
      if (this.frameCount === 1) {
        this.firstFrameAt = now;
        this.statusText = '已收到首帧';
        // 首帧后 3s 鼠标冒烟；pocHold 秒后断开闭环（P1 压测默认 45）
        this.clickTimer = setTimeout(() => this.clickSmoke(), 3000);
        this.disconnectTimer = setTimeout(() => this.doDisconnect('auto'), this.targetHold() * 1000);
        const moveWin = this.targetMoveWin();
        if (moveWin > 0) {
          // 空闲基线 15s 后开移动窗口（生成远端渲染活动），到点自动停
          setTimeout(() => this.startMoveLoop(moveWin), 15000);
        }
      }
      // TSFN 帧间隔统计（P1-2）
      if (this.lastFrameTs > 0) {
        this.frameIntervals.push(now - this.lastFrameTs);
        if (this.frameIntervals.length > 4000) {
          this.frameIntervals.splice(0, 1000);
        }
      }
      this.lastFrameTs = now;
      this.lastFrame = `#${this.frameCount} SEQ=${seq} ${w}x${h} ${src} ${b64.length}B(b64)`;
      // 帧画面可视化：前 20 帧更新 dataurl（截屏人工可辨 xfce 桌面）
      if (this.frameCount <= 20) {
        this.latestFrameDataUrl = `data:image/jpeg;base64,${b64}`;
      }
      const elapsed = this.firstFrameAt > 0 ? (now - this.firstFrameAt) / 1000 : 0;
      this.fpsText = this.frameCount > 1 ? `${(this.frameCount / Math.max(elapsed, 0.001)).toFixed(1)} fps` : '-';
      // 抽样落盘：前 2 帧 + 每 10s 一帧（桌面取证 t≈0/10/20/30s），上限 8 张
      const due = now - this.lastSavedTs >= 10000;
      if (this.savedFrames < 8 && (this.frameCount <= 2 || due)) {
        try {
          const u = new util.Base64Helper();
          const data: Uint8Array = u.decodeSync(b64);
          this.saveFrame(`frame_${seq}.jpg`, data);
          this.savedFrames++;
          this.lastSavedTs = now;
        } catch (e) {
          const err2 = e as Error;
          this.log(`b64 decode failed: ${err2.message}`);
        }
      }
      return;
    }
    if (msg.startsWith('s:closed:')) {
      this.statusText = `已断开: ${msg.substring(9)}`;
      this.connId = -1;
      this.log(`CLOSED ${msg.substring(9)}`);
      this.log(`INTERVALS ${this.intervalSummary()}`);
      return;
    }
    if (msg.startsWith('s:stats:')) {
      this.fpsText = msg.substring(8);
      this.log(`STATS ${msg.substring(8)}`);
      return;
    }
    if (msg.startsWith('s:clip:')) {
      this.log(`CLIP ${msg.substring(7)}`);
      return;
    }
    if (msg.startsWith('s:error:')) {
      this.log(`ENGINE-ERR ${msg.substring(8)}`);
      return;
    }
    this.log(`EVENT ${msg}`);
  };

  private runVersion(): void {
    try {
      this.versionText = bridge.version();
      this.log(`version: ${this.versionText}`);
    } catch (e) {
      const err = e as Error;
      this.versionText = `THROW: ${err.message}`;
      hilog.error(0, TAG, 'version threw: %{public}s', err.message);
    }
  }

  private doConnect(): void {
    if (this.connId > 0) {
      this.log('already connecting/connected');
      return;
    }
    try {
      this.filesDir = getContext(this).filesDir;
      try {
        bridge.rdpSetLogDir(this.filesDir);
        this.log(`wlog dir: ${this.filesDir}`);
      } catch (e) {
        const err = e as Error;
        this.log(`rdpSetLogDir threw: ${err.message}`);
      }
      const host = this.targetHost();
      const id = bridge.rdpConnect(host, this.targetPort(), this.targetUser(), this.targetPass(),
        1280, 720, this.onEvent);
      this.connId = id;
      this.statusText = `connecting ${host}:${this.targetPort()} (id=${id})`;
      this.log(`rdpConnect -> id=${id}`);
    } catch (e) {
      const err = e as Error;
      this.statusText = `connect THROW: ${err.message}`;
      this.log(`rdpConnect threw: ${err.name}: ${err.message}`);
    }
  }

  private clickSmoke(): void {
    if (this.connId <= 0 || this.clicked) {
      return;
    }
    this.clicked = true;
    try {
      bridge.rdpInputMouse(this.connId, 640, 360, 'left', 'move');
      bridge.rdpInputMouse(this.connId, 640, 360, 'left', 'down');
      bridge.rdpInputMouse(this.connId, 640, 360, 'left', 'up');
      this.log('mouse smoke: move(640,360)+left down/up OK');
    } catch (e) {
      const err = e as Error;
      this.log(`mouse smoke threw: ${err.message}`);
    }
  }

  private doDisconnect(why: string): void {
    if (this.connId <= 0) {
      return;
    }
    try {
      bridge.rdpDisconnect(this.connId);
      this.log(`rdpDisconnect(${why}) called`);
    } catch (e) {
      const err = e as Error;
      this.log(`rdpDisconnect threw: ${err.message}`);
    }
  }

  aboutToAppear(): void {
    setTimeout(() => {
      this.runVersion();
      this.doConnect();
    }, 800);
  }

  aboutToDisappear(): void {
    if (this.clickTimer >= 0) {
      clearTimeout(this.clickTimer);
    }
    if (this.disconnectTimer >= 0) {
      clearTimeout(this.disconnectTimer);
    }
    this.moveTimers.forEach((id: number) => clearTimeout(id));
    this.moveTimers = [];
    this.doDisconnect('page leave');
  }

  build() {
    Column({ space: 10 }) {
      Text('EasyRDP P0: FreeRDP 首帧验证').fontSize(18).fontWeight(FontWeight.Bold)

      Row({ space: 8 }) {
        Button('连接').onClick(() => this.doConnect())
        Button('鼠标冒烟').onClick(() => this.clickSmoke())
        Button('断开').onClick(() => this.doDisconnect('manual'))
      }

      Text(`version: ${this.versionText}`).fontSize(12)
      Text(`status: ${this.statusText}`).fontSize(13).fontColor(Color.Orange)
      Text(`frames: ${this.frameCount}`).fontSize(13)
      Text(`last: ${this.lastFrame}`).fontSize(11).maxLines(2)
      Text(`stats: ${this.fpsText}`).fontSize(12).fontColor(Color.Green)

      if (this.latestFrameDataUrl !== '') {
        Image(this.latestFrameDataUrl)
          .objectFit(ImageFit.Contain)
          .width('96%')
          .height(240)
          .backgroundColor('#000000')
          .border({ width: 1, color: '#00ff00' })
      }

      List({ space: 2 }) {
        ForEach(this.logLines, (line: string, idx: number) => {
          ListItem() {
            Text(line).fontSize(10).fontColor(Color.Gray)
          }
        }, (line: string, idx: number) => `${idx}-${line}`)
      }
      .layoutWeight(1)
      .width('96%')
      .backgroundColor('#101010')
      .padding(6)
    }
    .width('100%')
    .height('100%')
    .padding(12)
    .backgroundColor('#181818')
  }
}

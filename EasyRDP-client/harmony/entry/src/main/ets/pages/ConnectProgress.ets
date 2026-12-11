/* M10 连接进度状态机页（方案 §7-2 手机增强）：
 * 步骤可视化：解析目标 → 端口敲门 → 网关握手 → NLA 认证 → 协商能力与图形通道 → 首帧。
 * 步骤由会话 phase + 错误分类推断（引擎无步骤级事件，M10 为 UI 层推断展示）：
 *   phase=connecting → 推进到网关/NLA（含网关/OTP 配置则点亮敲门/网关步）；
 *   首帧 → 全部完成，自动返回画布；失败 → classifyError 定位到步 + 红字 + 重试/日志/返回编辑。
 * 凭据缺失（NLA 类错误且密码为空）时弹凭据补填层（存入此连接 → securestore）。
 * 返回键不杀会话：取消 = 断开；返回编辑 = pop 两层回表单。
 */

import { Rt, RtSession } from '../common/session-runtime';
import { Store } from '../common/profile-store';
import { failedStepOf, ERR_NLA, ERR_NETWORK } from '../common/errormap';
import { t } from '../common/i18n';
import { curTokens, SEM_BAD, SEM_OK, SZ_PAGE_PAD , ThemeTokens} from '../common/design-tokens';

@Component
export struct ConnectProgress {
  @Consume('nav') navStack: NavPathStack;
  @StorageLink('rt.list') @Watch('onRtList') rtList: RtSession[] = [];
  @StorageProp('i18n.rev') rev: number = 0;
  @State rtKey: number = -1;
  @State showLog: boolean = false;
  @State credLayer: boolean = false;
  @State credUser: string = '';
  @State credPass: string = '';
  @State credSave: boolean = true;
  @State tick: number = 0;
  private entered: boolean = false;

  /** R-真机修复（进度页冻结根因）：@StorageLink('rt.list') 在 build 内零消费 →
   *  ArkUI V1 不建立渲染依赖，ARC 循环期间页面冻结在首帧（恒显「网关握手 ●」）。
   *  onRtList 由 @Watch 保证回调（独立于 UI 绑定），tick 落为 @State 并在步骤
   *  ForEach key 中消费 → 每次会话事件强制步骤树重建、stepState 重算。 */
  onRtList(): void {
    this.tick = this.tick + 1;
    if (this.entered) {
      return;
    }
    const rt = Rt.rt(this.rtKey);
    if (rt !== null && rt.phase === 'active' && rt.frameCount > 0) {
      this.entered = true;
      this.navStack.replacePathByName('SessionCanvas', this.rtKey);
    }
  }

  private tk(): ThemeTokens {
    return curTokens();
  }

  aboutToAppear(): void {
    const p = this.navStack.getParamByName('ConnectProgress') as number | number[] | undefined;
    const k = Array.isArray(p) ? p[0] : p;
    this.rtKey = typeof k === 'number' ? k : parseInt(`${k ?? -1}`);
    const rt = Rt.rt(this.rtKey);
    if (rt !== null) {
      this.credUser = rt.user;
    }
  }

  private rt(): RtSession {
    const r = Rt.rt(this.rtKey);
    return r !== null ? r : new RtSession();
  }

  /** 当前推进到的步骤（0..6；6=完成）：由 phase/配置/错误推断 */
  private currentStep(): number {
    const rt = this.rt();
    if (rt.phase === 'active' && rt.frameCount > 0) {
      return 6;
    }
    if (rt.phase === 'error' || rt.phase === 'closed') {
      return failedStepOf(rt.errKey) >= 0 ? failedStepOf(rt.errKey) : 2;
    }
    if (rt.phase === 'connecting' || rt.phase === 'reconnecting') {
      const c = rt.connId.length > 0 ? Store.connById(rt.connId) : null;
      if (c !== null && c.gw.enabled && c.gw.addr.length > 0) {
        return 2; // 网关握手中
      }
      if (c !== null && (c.knock.preCmd.length > 0 || c.knock.knockd.length > 0
        || c.knock.spaKey.length > 0)) {
        return 1; // 敲门进行中
      }
      // R-真机修复：直连（无网关/敲门配置）不应标「网关握手」——引擎直连路径
      // TCP 之后即进入 TLS/NLA 阶段，推进到 NLA 步（0/1/2 由 stepState 视为已完成）
      return 3;
    }
    return 0;
  }

  private stepLabel(i: number): string {
    switch (i) {
      case 0:
        return t('mob.progress.step.resolve');
      case 1:
        return t('mob.progress.step.knock');
      case 2:
        return t('mob.progress.step.gateway');
      case 3:
        return t('mob.progress.step.nla');
      case 4:
        return t('mob.progress.step.negotiate');
      default:
        return t('mob.progress.step.firstFrame');
    }
  }

  private stepState(i: number): string {
    // done | active | pending | failed
    const cur = this.currentStep();
    const rt = this.rt();
    if (rt.phase === 'error' || rt.phase === 'closed') {
      if (i === cur && failedStepOf(rt.errKey) === i) {
        return 'failed';
      }
      return i < cur ? 'done' : 'pending';
    }
    if (i < cur) {
      return 'done';
    }
    if (i === cur) {
      return cur >= 6 ? 'done' : 'active';
    }
    return 'pending';
  }

  private stepDetail(i: number): string {
    const rt = this.rt();
    if (i === 0) {
      return `${rt.host}:${rt.port}`;
    }
    if (i === 2) {
      const c = rt.connId.length > 0 ? Store.connById(rt.connId) : null;
      return c !== null && c.gw.enabled && c.gw.addr.length > 0 ? c.gw.addr : '';
    }
    return '';
  }

  private retry(): void {
    const rt = Rt.rt(this.rtKey);
    if (rt === null) {
      return;
    }
    const pass = Store.connPass(getContext(this), rt.connId);
    Rt.stopArc(this.rtKey);
    Rt.connect(this.rtKey, pass, false);
  }

  private cancel(): void {
    Rt.stopArc(this.rtKey);
    Rt.disconnect(this.rtKey, 'progress cancel');
    this.navStack.pop();
  }

  private backToEdit(): void {
    const rt = Rt.rt(this.rtKey);
    if (rt !== null) {
      Rt.stopArc(this.rtKey);
      Rt.disconnect(this.rtKey, 'back to edit');
      if (rt.connId.length > 0) {
        this.navStack.replacePathByName('ConnectForm', rt.connId);
        return;
      }
    }
    this.navStack.pop();
  }

  private saveCred(): void {
    const rt = Rt.rt(this.rtKey);
    if (rt === null) {
      return;
    }
    if (this.credSave && rt.connId.length > 0) {
      const c = Store.connById(rt.connId);
      if (c !== null) {
        c.user = this.credUser;
        Store.upsertConn(c);
        Store.saveConnPass(getContext(this), rt.connId, this.credPass);
      }
    }
    this.credLayer = false;
    // 更新会话用户名后重试
    rt.user = this.credUser;
    this.retry();
  }

  build() {
    Stack() {
      Column() {
        // 顶栏
        Row({ space: 8 }) {
          Text('←')
            .fontSize(20)
            .fontColor(this.tk().txt)
            .width(40)
            .height(40)
            .textAlign(TextAlign.Center)
            .onClick(() => this.cancel())
          Text(t('mob.progress.connecting', [this.rt().name.length > 0 ? this.rt().name : this.rt().host]))
            .fontSize(17)
            .fontWeight(FontWeight.Bold)
            .fontColor(this.tk().txt)
            .layoutWeight(1)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(t('mob.progress.cancel'))
            .fontSize(14)
            .fontColor(this.tk().bad)
            .padding({ left: 12, right: 12, top: 8, bottom: 8 })
            .onClick(() => this.cancel())
        }
        .width('100%')
        .padding({ left: 8, right: 8, top: 8 })

        // 步骤列表
        Column({ space: 14 }) {
          ForEach([0, 1, 2, 3, 4, 5], (i: number) => {
            Row({ space: 12 }) {
              // 状态图标
              if (this.stepState(i) === 'done') {
                Text('✓').fontSize(16).fontColor(SEM_OK).width(26).textAlign(TextAlign.Center)
              } else if (this.stepState(i) === 'failed') {
                Text('✕').fontSize(16).fontColor(SEM_BAD).width(26).textAlign(TextAlign.Center)
              } else if (this.stepState(i) === 'active') {
                Text('●')
                  .fontSize(16)
                  .fontColor(this.tk().acc)
                  .width(26)
                  .textAlign(TextAlign.Center)
              } else {
                Text('○').fontSize(16).fontColor(this.tk().sub).width(26).textAlign(TextAlign.Center)
              }
              Column({ space: 2 }) {
                Text(this.stepLabel(i))
                  .fontSize(15)
                  .fontColor(this.stepState(i) === 'failed' ? SEM_BAD
                    : (this.stepState(i) === 'pending' ? this.tk().sub : this.tk().txt))
                  .maxLines(2)
                if (this.stepDetail(i).length > 0) {
                  Text(this.stepDetail(i))
                    .fontSize(12)
                    .fontColor(this.tk().sub)
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                }
                if (this.stepState(i) === 'failed' && this.rt().errText.length > 0) {
                  Text(this.rt().errText)
                    .fontSize(12)
                    .fontColor(SEM_BAD)
                    .width('100%')
                }
              }
              .alignItems(HorizontalAlign.Start)
              .layoutWeight(1)
            }
            .width('100%')
          }, (i: number) => `${i}:${this.stepState(i)}:${this.tick}`)
        }
        .width('100%')
        .padding(SZ_PAGE_PAD)
        .borderRadius(14)
        .backgroundColor(this.tk().panel)
        .margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 20 })

        // 状态/错误区（R-真机修复：ARC 重连循环 phase=reconnecting 也呈现失败区，
        // 此前仅在 error/closed 显示——引擎快速失败 + ARC 轮转时失败 UI 永不出现）
        if (this.rt().phase === 'error' || this.rt().phase === 'closed'
          || (this.rt().phase === 'reconnecting' && this.rt().arcAttempt > 0)) {
          Column({ space: 10 }) {
            Text(t('mob.progress.failed'))
              .fontSize(14)
              .fontWeight(FontWeight.Medium)
              .fontColor(SEM_BAD)
            // R-真机排查：引擎 s:closed 原始 reason（含 FreeRDP last_error 码）直显取证
            if (this.rt().errRaw.length > 0) {
              Text(this.rt().errRaw)
                .fontSize(11)
                .fontColor(this.tk().sub)
                .width('100%')
                .maxLines(3)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
            }
            Row({ space: 10 }) {
              Button() {
                Text(t('mob.progress.retry'))
                  .fontSize(14)
                  .maxFontSize(14)
                  .minFontSize(12)
                  .maxLines(1)
                  .fontColor('#ffffff')
              }
              .layoutWeight(1)
              .height(44)
              .backgroundColor(this.tk().acc)
              .onClick(() => this.retry())
              Button() {
                Text(t('mob.progress.viewLog'))
                  .fontSize(14)
                  .maxFontSize(14)
                  .minFontSize(12)
                  .maxLines(1)
                  .fontColor(this.tk().txt)
              }
              .layoutWeight(1)
              .height(44)
              .backgroundColor(this.tk().panel2)
              .onClick(() => {
                this.showLog = !this.showLog;
              })
              Button() {
                Text(t('mob.progress.backEdit'))
                  .fontSize(14)
                  .maxFontSize(14)
                  .minFontSize(12)
                  .maxLines(1)
                  .fontColor(this.tk().txt)
              }
              .layoutWeight(1.4)
              .height(44)
              .backgroundColor(this.tk().panel2)
              .onClick(() => this.backToEdit())
            }
            .width('100%')
            // NLA 凭据缺失 → 补填层入口
            if (this.rt().errKey === ERR_NLA || this.rt().errKey === ERR_NETWORK) {
              Button(t('mob.creds.title'))
                .width('100%')
                .height(44)
                .fontSize(14)
                .backgroundColor(this.tk().panel)
                .fontColor(this.tk().txt)
                .border({ width: 1, color: this.tk().line })
                .onClick(() => {
                  this.credLayer = true;
                })
            }
          }
          .width('100%')
          .padding(SZ_PAGE_PAD)
        } else if (this.rt().phase === 'active') {
          Text(t('mob.progress.ok'))
            .fontSize(14)
            .fontColor(SEM_OK)
            .margin({ top: 24 })
        }

        // 日志区
        if (this.showLog) {
          List({ space: 1 }) {
            ForEach(Rt.logLines.slice(-60), (line: string, idx: number) => {
              ListItem() {
                Text(line).fontSize(10).fontColor(this.tk().sub)
              }
            }, (line: string, idx: number) => `${idx}-${line.substring(0, 20)}`)
          }
          .width('92%')
          .height(160)
          .backgroundColor(this.tk().panel)
          .borderRadius(10)
          .padding(8)
          .margin({ top: 12 })
        }

        Blank()
      }
      .width('100%')
      .height('100%')

      // 凭据补填层（M9 NLA 层）
      if (this.credLayer) {
        Column() {
          Blank().opacity(0.5).backgroundColor('#000000')
            .onClick(() => {
              this.credLayer = false;
            })
          Column({ space: 12 }) {
            Text(t('mob.creds.title'))
              .fontSize(16)
              .fontWeight(FontWeight.Medium)
              .fontColor(this.tk().txt)
            TextInput({ text: this.credUser, placeholder: t('form.label.username') })
              .height(44)
              .fontSize(14)
              .backgroundColor(this.tk().panel2)
              .fontColor(this.tk().txt)
              .onChange((v: string) => {
                this.credUser = v;
              })
            TextInput({ text: this.credPass, placeholder: t('form.label.password') })
              .height(44)
              .fontSize(14)
              .type(InputType.Password)
              .backgroundColor(this.tk().panel2)
              .fontColor(this.tk().txt)
              .onChange((v: string) => {
                this.credPass = v;
              })
            Row({ space: 8 }) {
              Checkbox()
                .select(this.credSave)
                .selectedColor(this.tk().acc)
                .onChange((on: boolean) => {
                  this.credSave = on;
                })
              Text(t('mob.creds.save')).fontSize(13).fontColor(this.tk().txt)
              Blank()
            }
            .width('100%')
            Button(t('mob.progress.retry'))
              .width('100%')
              .height(46)
              .fontSize(15)
              .backgroundColor(this.tk().acc)
              .onClick(() => this.saveCred())
          }
          .width('100%')
          .padding(16)
          .borderRadius({ topLeft: 16, topRight: 16 })
          .backgroundColor(this.tk().panel)
        }
        .width('100%')
        .height('100%')
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.tk().bg)
  }
}

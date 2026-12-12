/* M8 反馈页（方案 §5 / §8.1）：分类（功能建议/问题反馈/其他）+ 联系方式选填 +
 * 内容（5-2000 字计数校验）——与桌面字段一致。
 *
 * 提交通道（本轮启用，对齐桌面 feedback.rs 契约）：POST https://easyrdp.cn/api/feedback/submit.php，
 * 信封 {v:1,alg:"A256GCM-HS256",ts,nonce,ct,tag,mac}（AES-256-GCM + HMAC-SHA256，
 * 见 common/netenvelope.ets / common/feedbackclient.ets）。明文带匿名系统信息
 * （版本/系统/架构/分辨率），不含 IP/主机名/用户名。失败时如实报错并保留草稿，不伪装成功。
 * 字数计数走 mob.feedback.count（实时）。
 */

import { promptAction } from '@kit.ArkUI';
import { t } from '../common/i18n';
import { Rt } from '../common/session-runtime';
import { FeedbackOutcome, screenText, submitFeedback } from '../common/feedbackclient';
import { appVersion } from '../common/ota';
import { curTokens, SEM_BAD, SZ_PAGE_PAD , ThemeTokens} from '../common/design-tokens';

@Component
export struct FeedbackPage {
  @Consume('nav') navStack: NavPathStack;
  @StorageProp('i18n.rev') rev: number = 0;
  @State cat: string = 'suggest';   // suggest | bug | other
  @State contact: string = '';
  @State body: string = '';
  @State busy: boolean = false;
  @State errText: string = '';

  private tk(): ThemeTokens {
    return curTokens();
  }

  private lenOk(): boolean {
    const n = this.body.trim().length;
    return n >= 5 && n <= 2000;
  }

  /** 真实提交（桌面同端点同信封）；成功后清空草稿，失败保留并显示服务端原因 */
  private submit(): void {
    if (!this.lenOk()) {
      promptAction.showToast({ message: t('mob.feedback.errLen'), duration: 2000 });
      return;
    }
    if (this.busy) {
      return;
    }
    this.busy = true;
    this.errText = '';
    const ver = appVersion();
    const scr = screenText(Rt.canvasW, Rt.canvasH);
    submitFeedback(this.cat, this.contact.trim(), this.body.trim(), ver, scr)
      .then((r: FeedbackOutcome) => {
        this.busy = false;
        if (r.ok) {
          this.body = '';
          this.errText = '';
          promptAction.showToast({ message: t('mob.feedback.ok'), duration: 2200 });
          this.navStack.pop();
        } else {
          this.errText = `${t('fb.msg.fail')}：${r.message}`;
          promptAction.showToast({ message: this.errText, duration: 3000 });
        }
      }).catch((e: Error) => {
        this.busy = false;
        this.errText = `${t('fb.msg.fail')}：${e.message}`;
        promptAction.showToast({ message: this.errText, duration: 3000 });
      });
  }

  build() {
    Column({ space: 10 }) {
      Row({ space: 8 }) {
        Text('←')
          .fontSize(20)
          .fontColor(this.tk().txt)
          .width(40)
          .height(40)
          .textAlign(TextAlign.Center)
          .onClick(() => this.navStack.pop())
        Text(t('mob.feedback.title'))
          .fontSize(17)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.tk().txt)
          .layoutWeight(1)
      }
      .width('100%')

      Scroll() {
        Column({ space: 12 }) {
          // 分类
          Column({ space: 6 }) {
            Text(t('mob.feedback.category'))
              .fontSize(13)
              .fontColor(this.tk().sub)
              .width('100%')
            Row({ space: 8 }) {
              ForEach([['suggest', t('mob.feedback.cat.suggest')],
                ['bug', t('mob.feedback.cat.bug')],
                ['other', t('mob.feedback.cat.other')]], (pair: string[]) => {
                Text(pair[1])
                  .fontSize(13)
                  .fontColor(this.cat === pair[0] ? '#ffffff' : this.tk().txt)
                  .padding({ left: 12, right: 12, top: 8, bottom: 8 })
                  .borderRadius(8)
                  .backgroundColor(this.cat === pair[0] ? this.tk().acc : this.tk().panel2)
                  .onClick(() => {
                    this.cat = pair[0];
                  })
              }, (pair: string[]) => `${pair[0]}:${this.cat === pair[0]}`)
            }
            .width('100%')
          }
          .width('100%')
          .padding(14)
          .borderRadius(14)
          .backgroundColor(this.tk().panel)

          // 联系方式（选填）
          Column({ space: 6 }) {
            Text(t('mob.feedback.contact'))
              .fontSize(13)
              .fontColor(this.tk().sub)
              .width('100%')
            TextInput({ text: this.contact, placeholder: 'email@' })
              .height(44)
              .fontSize(14)
              .backgroundColor(this.tk().panel2)
              .fontColor(this.tk().txt)
              .onChange((v: string) => {
                this.contact = v;
              })
          }
          .width('100%')
          .padding(14)
          .borderRadius(14)
          .backgroundColor(this.tk().panel)
          .alignItems(HorizontalAlign.Start)

          // 内容（计数）
          Column({ space: 6 }) {
            Row() {
              Text(t('mob.feedback.content.ph'))
                .fontSize(13)
                .fontColor(this.tk().sub)
                .layoutWeight(1)
              Text(t('mob.feedback.count', [`${this.body.trim().length}`]))
                .fontSize(12)
                .fontColor(this.lenOk() ? this.tk().ok : SEM_BAD)
            }
            .width('100%')
            TextArea({ text: this.body, placeholder: '' })
              .height(160)
              .fontSize(14)
              .backgroundColor(this.tk().panel2)
              .fontColor(this.tk().txt)
              .width('100%')
              .onChange((v: string) => {
                this.body = v;
              })
          }
          .width('100%')
          .padding(14)
          .borderRadius(14)
          .backgroundColor(this.tk().panel)
          .alignItems(HorizontalAlign.Start)

          // 提交（真实通道；提交中禁用防重复，失败展示服务端原因）
          Button() {
            Text(this.busy ? t('fb.msg.submitting') : t('mob.feedback.submit'))
              .fontSize(15)
              .maxFontSize(15)
              .minFontSize(12)
              .maxLines(1)
              .fontColor(this.busy ? this.tk().sub : '#ffffff')
          }
          .width('100%')
          .height(46)
          .backgroundColor(this.busy ? this.tk().panel2 : (this.lenOk() ? this.tk().acc : this.tk().panel2))
          .enabled(!this.busy)
          .onClick(() => this.submit())
          if (this.errText.length > 0) {
            Text(this.errText)
              .fontSize(12)
              .fontColor(SEM_BAD)
              .width('100%')
              .maxLines(3)
          } else {
            Text(t('fb.privacy'))
              .fontSize(12)
              .fontColor(this.tk().sub)
              .width('100%')
              .textAlign(TextAlign.Center)
              .maxLines(2)
          }
          Blank().height(20)
        }
        .width('100%')
        .padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 12 })
      }
      .layoutWeight(1)
      .scrollBar(BarState.Auto)
      .align(Alignment.Top)
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.tk().bg)
  }
}

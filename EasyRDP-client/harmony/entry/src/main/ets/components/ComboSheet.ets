/* 组合键面板（方案 §6.5 抽屉）：
 * SAS 大按钮置顶 + Win 系列（桌面 SAS 菜单全集）+ 我的组合键（Store.combos 同源
 * customCombos 格式）+ 新建（按键捕获行：修饰键 chips 多选 + 主键 chips 单选，
 * 不用系统键盘捕获——规避移动端系统快捷键抑制难题）。 */

import { CustomCombo, Store } from '../common/profile-store';
import { Rt, RtSession } from '../common/session-runtime';
import { t } from '../common/i18n';
import { ACC_COMBO, curTokens, SZ_TOUCH_MIN , ThemeTokens} from '../common/design-tokens';

/** Win 系列预置（桌面 SAS 菜单全集） */
interface ComboPreset {
  label: string;
  mods: number[];
  key: number;
}

const PRESETS: ComboPreset[] = [
  { label: 'Win', mods: [], key: 0x5B },
  { label: 'Win+D', mods: [0x5B], key: 0x44 },
  { label: 'Win+E', mods: [0x5B], key: 0x45 },
  { label: 'Win+R', mods: [0x5B], key: 0x52 },
  { label: 'Win+L', mods: [0x5B], key: 0x4C },
  { label: 'Alt+Tab', mods: [0x12], key: 0x09 },
  { label: 'Ctrl+Shift+Esc', mods: [0x11, 0x10], key: 0x2B }
];

const MOD_CHIPS: string[] = ['Ctrl', 'Alt', 'Shift', 'Win'];
const MOD_VKS: number[] = [0x11, 0x12, 0x10, 0x5B];
/** 主键录入 chips（字母 + 常用控制键） */
const MAIN_KEYS: string[] = [
  'A', 'B', 'C', 'D', 'E', 'F', 'R', 'L', 'S', 'V', 'X', 'P',
  'Tab', 'Esc', 'Del', 'Space', 'Enter', 'F4'
];

@Component
export struct ComboSheet {
  @StorageLink('rt.list') rtList: RtSession[] = [];
  @StorageLink('rt.active') activeKey: number = -1;
  private rt(): RtSession {
    const r = this.rtList.find((x: RtSession): boolean => x.key === this.activeKey);
    return r !== undefined ? r : new RtSession();
  }

  @StorageProp('store.rev') storeRev: number = 0;
  @State recMods: number[] = [];
  @State recMain: string = '';
  @State recName: string = '';
  @State recOpen: boolean = false;

  private tk(): ThemeTokens {
    return curTokens();
  }

  private mainVk(label: string): number {
    if (label === 'Tab') {
      return 0x09;
    }
    if (label === 'Esc') {
      return 0x1B;
    }
    if (label === 'Del') {
      return 0x2E;
    }
    if (label === 'Space') {
      return 0x20;
    }
    if (label === 'Enter') {
      return 0x0D;
    }
    if (label === 'F4') {
      return 0x73;
    }
    const c = label.charAt(0);
    const code = c.toUpperCase().charCodeAt(0);
    return code >= 65 && code <= 90 ? code : 0;
  }

  private sendMods(mods: number[], key: number, via: string): void {
    if (this.rt().id <= 0 || key <= 0) {
      return;
    }
    Rt.sendCombo(this.rt(), mods, key, via);
  }

  private saveCombo(): void {
    if (this.recMain.length === 0) {
      return;
    }
    const name = this.recName.trim().length > 0 ? this.recName.trim()
      : `${this.recMods.length > 0 ? 'Combo+' : ''}${this.recMain}`;
    const c: CustomCombo = Store.newCombo(name, this.recMods, this.mainVk(this.recMain));
    Store.upsertCombo(c);
    this.recOpen = false;
    this.recMods = [];
    this.recMain = '';
    this.recName = '';
  }

  @Builder
  private comboBtn(label: string, mods: number[], key: number) {
    Text(label)
      .fontSize(13)
      .fontColor(this.tk().txt)
      .textAlign(TextAlign.Center)
      .maxLines(1)
      .maxFontSize(13)
      .minFontSize(11)
      .padding({ left: 12, right: 12, top: SZ_TOUCH_MIN / 2 - 12, bottom: SZ_TOUCH_MIN / 2 - 12 })
      .borderRadius(10)
      .backgroundColor(this.tk().panel2)
      .border({ width: 1, color: this.tk().line })
      .onClick(() => this.sendMods(mods, key, 'combo'))
  }

  build() {
    Scroll() {
      Column({ space: 10 }) {
        // SAS 大按钮（安全诉求最高频）
        Text(t('mob.combo.sas'))
          .fontSize(15)
          .fontWeight(FontWeight.Medium)
          .fontColor('#ffffff')
          .textAlign(TextAlign.Center)
          .maxLines(1)
          .maxFontSize(15)
          .minFontSize(12)
          .width('100%')
          .height(48)
          .borderRadius(12)
          .backgroundColor(ACC_COMBO)
          .onClick(() => Rt.sendCtrlAltDel(this.rt(), 'combo-sheet'))
        // R-评审 P1-11：SAS 为等效按键序列注入，非原生安全请求 —— 明示局限
        Text(t('mob.combo.sasNote'))
          .fontSize(11)
          .fontColor(this.tk().sub)
          .width('100%')
          .textAlign(TextAlign.Center)

        // Win 系列
        Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.Start }) {
          ForEach(PRESETS, (p: ComboPreset) => {
            Column() {
              this.comboBtn(p.label, p.mods, p.key)
            }
            .padding(4)
          }, (p: ComboPreset) => p.label)
        }
        .width('100%')

        // 我的组合键
        Text(t('mob.combo.mine'))
          .fontSize(13)
          .fontColor(this.tk().sub)
          .width('100%')
        if (Store.combos.length === 0 && !this.recOpen) {
          Text(t('mob.combo.empty'))
            .fontSize(12)
            .fontColor(this.tk().sub)
            .width('100%')
        }
        Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.Start }) {
          ForEach(Store.combos, (c: CustomCombo) => {
            Column() {
              this.comboBtn(c.name, c.mods, c.key)
            }
            .padding(4)
            .gesture(LongPressGesture().onAction(() => Store.deleteCombo(c.id)))
          }, (c: CustomCombo) => `${c.id}:${c.name}:${Store.combos.length}`)
          Column() {
            Text(this.recOpen ? '✕' : '＋')
              .fontSize(14)
              .fontColor(this.tk().acc)
              .width(44)
              .height(SZ_TOUCH_MIN)
              .textAlign(TextAlign.Center)
              .borderRadius(10)
              .border({ width: 1, color: this.tk().acc })
              .onClick(() => {
                this.recOpen = !this.recOpen;
              })
          }
          .padding(4)
        }
        .width('100%')

        if (this.recOpen) {
          Column({ space: 8 }) {
            TextInput({ text: this.recName, placeholder: t('mob.combo.name') })
              .height(40)
              .fontSize(13)
              .backgroundColor(this.tk().panel2)
              .fontColor(this.tk().txt)
              .onChange((v: string) => {
                this.recName = v;
              })
            Text(t('mob.combo.mods'))
              .fontSize(12)
              .fontColor(this.tk().sub)
            Row({ space: 8 }) {
              ForEach([0, 1, 2, 3], (i: number) => {
                Text(MOD_CHIPS[i])
                  .fontSize(12)
                  .fontColor(this.recMods.includes(MOD_VKS[i]) ? '#ffffff' : this.tk().txt)
                  .padding({ left: 12, right: 12, top: 8, bottom: 8 })
                  .borderRadius(8)
                  .backgroundColor(this.recMods.includes(MOD_VKS[i])
                    ? this.tk().acc : this.tk().panel2)
                  .onClick(() => {
                    if (this.recMods.includes(MOD_VKS[i])) {
                      this.recMods = this.recMods.filter((m: number): boolean => m !== MOD_VKS[i]);
                    } else {
                      this.recMods.push(MOD_VKS[i]);
                    }
                  })
              }, (i: number) => `${i}:${this.recMods.includes(MOD_VKS[i])}`)
            }
            Text(t('mob.combo.mainKey'))
              .fontSize(12)
              .fontColor(this.tk().sub)
            Scroll() {
              Row({ space: 6 }) {
                ForEach(MAIN_KEYS, (k: string) => {
                  Text(k)
                    .fontSize(12)
                    .fontColor(this.recMain === k ? '#ffffff' : this.tk().txt)
                    .padding({ left: 10, right: 10, top: 8, bottom: 8 })
                    .borderRadius(8)
                    .backgroundColor(this.recMain === k ? this.tk().acc : this.tk().panel2)
                    .onClick(() => {
                      this.recMain = k;
                    })
                }, (k: string) => k)
              }
            }
            .scrollable(ScrollDirection.Horizontal)
            .width('100%')
            Button() {
              Text(t('mob.combo.new'))
                .fontSize(14)
                .maxFontSize(14)
                .minFontSize(12)
                .maxLines(1)
                .fontColor('#ffffff')
            }
            .width('100%')
            .height(40)
            .backgroundColor(this.tk().acc)
            .onClick(() => this.saveCombo())
          }
          .width('100%')
          .padding(10)
          .borderRadius(12)
          .backgroundColor(this.tk().panel2)
        }
      }
      .width('100%')
      .padding(12)
    }
    .width('100%')
    .align(Alignment.Top)
  }
}

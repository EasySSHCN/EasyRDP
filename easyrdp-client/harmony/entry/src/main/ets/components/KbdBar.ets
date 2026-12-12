/* 软键盘增强条（方案 §6.4，kbBar 重构）：
 * 第一行粘滞修饰键（点亮 = 下次键入组合；发送后自动熄灭；双击锁定）；
 * 第二行系统/编辑/导航/功能键（横滑 Scroll）；
 * 第三行 IME TextInput → ASCII 走 VK 路径、中文等非 ASCII 走
 * rdpInputUnicode（Legacy onKbInput 语义：25ms/字错峰 + 退格 VK_BACK）。 */

import { Rt, RtSession } from '../common/session-runtime';
import { t } from '../common/i18n';
import { curTokens , ThemeTokens} from '../common/design-tokens';

const VK_CTRL: number = 0x11;
const VK_ALT: number = 0x12;
const VK_SHIFT: number = 0x10;
const VK_WIN: number = 0x5B;

/** 系统键行条目（横滑） */
interface SysKey {
  label: string;
  vk: number;
}

const SYS_KEYS: SysKey[] = [
  { label: 'Esc', vk: 0x1B },
  { label: 'Tab', vk: 0x09 },
  { label: '←', vk: 0x25 },
  { label: '→', vk: 0x27 },
  { label: '↑', vk: 0x26 },
  { label: '↓', vk: 0x28 },
  { label: 'Del', vk: 0x2E },
  { label: 'Home', vk: 0x24 },
  { label: 'End', vk: 0x23 },
  { label: 'PgUp', vk: 0x21 },
  { label: 'PgDn', vk: 0x22 },
  { label: 'F1', vk: 0x70 },
  { label: 'F2', vk: 0x71 },
  { label: 'F3', vk: 0x72 },
  { label: 'F4', vk: 0x73 },
  { label: 'F5', vk: 0x74 },
  { label: 'F6', vk: 0x75 },
  { label: 'F7', vk: 0x76 },
  { label: 'F8', vk: 0x77 },
  { label: 'F9', vk: 0x78 },
  { label: 'F10', vk: 0x79 },
  { label: 'F11', vk: 0x7A },
  { label: 'F12', vk: 0x7B }
];

@Component
export struct KbdBar {
  @StorageLink('rt.list') rtList: RtSession[] = [];
  @StorageLink('rt.active') activeKey: number = -1;
  private rt(): RtSession {
    const r = this.rtList.find((x: RtSession): boolean => x.key === this.activeKey);
    return r !== undefined ? r : new RtSession();
  }

  @State mods: number[] = [];
  @State modLock: boolean[] = [false, false, false, false];
  @State kbText: string = '';
  private kbLen: number = 0;
  private lastModTs: number[] = [0, 0, 0, 0];
  private static readonly LOCK_MS: number = 300;
  private static readonly MOD_VKS: number[] = [VK_CTRL, VK_ALT, VK_SHIFT, VK_WIN];
  private static readonly MOD_LABELS: string[] = ['Ctrl', 'Alt', 'Shift', 'Win'];

  private tk(): ThemeTokens {
    return curTokens();
  }

  /** 粘滞修饰键：点亮 = 下次键入组合；双击（≤300ms）锁定 */
  private toggleMod(idx: number): void {
    const now = Date.now();
    if (now - this.lastModTs[idx] <= KbdBar.LOCK_MS) {
      this.modLock[idx] = !this.modLock[idx];
    }
    this.lastModTs[idx] = now;
    const vk = KbdBar.MOD_VKS[idx];
    if (this.mods.includes(vk)) {
      this.mods = this.mods.filter((m: number): boolean => m !== vk);
    } else {
      this.mods.push(vk);
    }
  }

  /** 发送后熄灭未锁定的修饰键 */
  private burnMods(): void {
    const kept: number[] = [];
    for (let i = 0; i < KbdBar.MOD_VKS.length; i++) {
      if (this.modLock[i] && this.mods.includes(KbdBar.MOD_VKS[i])) {
        kept.push(KbdBar.MOD_VKS[i]);
      }
    }
    this.mods = kept;
  }

  private sendSys(vk: number): void {
    Rt.sendCombo(this.rt(), this.mods, vk, 'kbd');
    this.burnMods();
  }

  private onInput(v: string): void {
    this.kbLen = Rt.onKbInput(this.rt(), this.mods, v, this.kbLen);
    this.kbText = v;
    this.burnMods();
  }

  private clearKb(): void {
    this.kbText = '';
    this.kbLen = 0;
  }

  build() {
    Column({ space: 6 }) {
      // 粘滞修饰键行
      Row({ space: 8 }) {
        ForEach([0, 1, 2, 3], (i: number) => {
          Text(`${KbdBar.MOD_LABELS[i]}${this.modLock[i] ? '🔒' : ''}`)
            .fontSize(12)
            .fontColor(this.mods.includes(KbdBar.MOD_VKS[i]) ? '#ffffff' : this.tk().txt)
            .padding({ left: 12, right: 12, top: 7, bottom: 7 })
            .borderRadius(8)
            .backgroundColor(this.mods.includes(KbdBar.MOD_VKS[i])
              ? this.tk().acc : this.tk().panel2)
            .onClick(() => this.toggleMod(i))
        }, (i: number) => `${i}:${this.mods.includes(KbdBar.MOD_VKS[i])}:${this.modLock[i]}`)
      }
      .width('100%')

      // 系统键行（横滑）
      Scroll() {
        Row({ space: 6 }) {
          ForEach(SYS_KEYS, (k: SysKey) => {
            Text(k.label)
              .fontSize(12)
              .fontColor(this.tk().txt)
              .padding({ left: 10, right: 10, top: 7, bottom: 7 })
              .borderRadius(8)
              .backgroundColor(this.tk().panel2)
              .onClick(() => this.sendSys(k.vk))
          }, (k: SysKey) => k.label)
        }
      }
      .scrollable(ScrollDirection.Horizontal)
      .width('100%')

      // IME 输入行
      Row({ space: 6 }) {
        TextInput({ text: this.kbText, placeholder: t('mob.kbd.placeholder') })
          .height(36)
          .fontSize(13)
          .layoutWeight(1)
          .backgroundColor(this.tk().panel2)
          .fontColor(this.tk().txt)
          .onChange((v: string) => this.onInput(v))
          .onSubmit(() => {
            Rt.sendChar(this.rt(), '\n', this.mods, 'kb');
            this.burnMods();
          })
        Button(t('mob.kbd.enter'))
          .height(36)
          .fontSize(12)
          .padding({ left: 12, right: 12 })
          .backgroundColor(this.tk().panel2)
          .fontColor(this.tk().txt)
          .onClick(() => {
            Rt.sendChar(this.rt(), '\n', this.mods, 'kb');
            this.burnMods();
          })
        Button(t('mob.kbd.clear'))
          .height(36)
          .fontSize(12)
          .padding({ left: 12, right: 12 })
          .backgroundColor(this.tk().panel2)
          .fontColor(this.tk().txt)
          .onClick(() => this.clearKb())
      }
      .width('100%')
    }
    .padding(8)
    .borderRadius(12)
    .backgroundColor(this.tk().panel)
    .border({ width: 1, color: this.tk().line })
  }
}

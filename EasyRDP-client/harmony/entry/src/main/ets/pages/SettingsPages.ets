/* M7 设置子页集合（方案 §5）：外观（深浅/跟随系统 + 3 强调色可视化色块）、
 * 语言（四选一即时切换）、组合键管理（CRUD，与 ComboSheet 同源 Store.combos）、
 * 默认网关（全局兜底）、证书指纹管理（清除 gw.fp.*）、生物识别锁（两档落地）、
 * 会话（默认分辨率/剪贴板自动同步/帧率角标/触控板灵敏度/三指 SAS）、
 * 更新（真实 check.php 版本查询 + 清单 Ed25519 多钥验签 + 下载页引导）、高级（Git 同步折叠/日志导出/蜂窝提醒）、
 * 关于（版本/官网/协议/手册）。
 * 主题变更 = Store.updateSettings + AppStorage('ui.theme'/'ui.accent') 广播。
 */

import { promptAction } from '@kit.ArkUI';
import { AppSettings, CustomCombo, Store } from '../common/profile-store';
import { Rt } from '../common/session-runtime';
import { I18n, t, SUPPORTED_LANGS, LANG_LABELS } from '../common/i18n';
import { tp } from '../common/pending';
import { bioAvailable } from '../common/biometric';
import { setAssetAuthGate } from '../common/securestore';
import { checkUpdate, openDownloadPage, OtaCheck, appVersion } from '../common/ota';
import { common } from '@kit.AbilityKit';
import { AccentSel, curTokens, GROUP_COLORS, SZ_PAGE_PAD, ThemeMode, tokensOf , ThemeTokens} from '../common/design-tokens';

/** 组合键可录入主键（面板内虚拟按键行，规避移动端系统快捷键抑制 §6.5） */
interface VkItem {
  name: string;
  vk: number;
}

function vkItems(): VkItem[] {
  return [
    { name: 'Enter', vk: 0x0D }, { name: 'Esc', vk: 0x1B }, { name: 'Tab', vk: 0x09 },
    { name: 'Space', vk: 0x20 }, { name: 'Del', vk: 0x2E }, { name: 'Home', vk: 0x24 },
    { name: 'End', vk: 0x23 }, { name: 'PgUp', vk: 0x21 }, { name: 'PgDn', vk: 0x22 },
    { name: '←', vk: 0x25 }, { name: '↑', vk: 0x26 }, { name: '→', vk: 0x27 }, { name: '↓', vk: 0x28 },
    { name: 'F1', vk: 0x70 }, { name: 'F2', vk: 0x71 }, { name: 'F3', vk: 0x72 },
    { name: 'F4', vk: 0x73 }, { name: 'F5', vk: 0x74 }, { name: 'F12', vk: 0x7B }
  ];
}

/** 子页通用顶栏 */
@Component
export struct SetNavHead {
  @Consume('nav') navStack: NavPathStack;
  title: string = '';
  @StorageProp('i18n.rev') rev: number = 0;

  build() {
    Row({ space: 8 }) {
      Text('←')
        .fontSize(20)
        .fontColor(curTokens().txt)
        .width(40)
        .height(40)
        .textAlign(TextAlign.Center)
        .onClick(() => this.navStack.pop())
      Text(this.title)
        .fontSize(17)
        .fontWeight(FontWeight.Bold)
        .fontColor(curTokens().txt)
        .layoutWeight(1)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
    }
    .width('100%')
    .padding({ left: 8, right: 8, top: 8 })
  }
}

/** 开关行 */
@Component
export struct SetSwitchRow {
  label: string = '';
  @Prop on: boolean = false;
  onChangeCb: (v: boolean) => void = (_v: boolean) => {
  };

  build() {
    Row({ space: 10 }) {
      Text(this.label)
        .fontSize(14)
        .fontColor(curTokens().txt)
        .maxLines(2)
        .layoutWeight(1)
      Toggle({ type: ToggleType.Switch, isOn: this.on })
        .selectedColor(curTokens().acc)
        .onChange((v: boolean) => this.onChangeCb(v))
    }
    .width('100%')
    .height(48)
    .padding({ left: 14, right: 14 })
  }
}

/* ── 外观 ── */
@Component
export struct SettingsAppearance {
  @Consume('nav') navStack: NavPathStack;
  @StorageProp('store.rev') storeRev: number = 0;

  private tk(): ThemeTokens {
    return curTokens();
  }

  private setTheme(mode: ThemeMode): void {
    Store.updateSettings((s: AppSettings): void => {
      s.theme = mode;
    });
    AppStorage.setOrCreate('ui.theme', mode);
  }

  private setAccent(a: AccentSel): void {
    Store.updateSettings((s: AppSettings): void => {
      s.accent = a;
    });
    AppStorage.setOrCreate('ui.accent', a);
  }

  build() {
    Column() {
      // R-真机修复 P1：store.rev 哨兵翻转重建 —— 深浅/强调色切换即时刷新标题/预览色块/文案
      // （此前 storeRev 仅声明未消费，主题切换渲染层零响应，与语言页同根因）
      if (this.storeRev % 2 === 0) {
        this.appearBody()
      } else {
        this.appearBody()
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.tk().bg)
  }

  @Builder
  appearBody() {
    SetNavHead({ title: t('mob.settings.appearance') })
    Scroll() {
        Column({ space: 12 }) {
          // 深浅/跟随系统
          Row({ space: 8 }) {
            ForEach(['dark', 'light', 'system'], (m: string) => {
              Column({ space: 6 }) {
                // 预览色块（tokensOf 纯函数取对应主题底色）
                Column()
                  .width(56)
                  .height(36)
                  .borderRadius(8)
                  .backgroundColor(tokensOf(m as ThemeMode,
                    Store.settings.accent as AccentSel).bg)
                  .border({ width: Store.settings.theme === m ? 2 : 1,
                    color: Store.settings.theme === m ? this.tk().acc : this.tk().line })
                Text(m === 'dark' ? t('mob.settings.theme.dark')
                  : (m === 'light' ? t('mob.settings.theme.light')
                    : t('mob.settings.theme.system')))
                  .fontSize(12)
                  .fontColor(Store.settings.theme === m ? this.tk().acc : this.tk().sub)
                  .maxLines(1)
                  .maxFontSize(12)
                  .minFontSize(10)
              }
              .layoutWeight(1)
              .onClick(() => this.setTheme(m as ThemeMode))
            }, (m: string) => `${m}:${Store.settings.theme === m}`)
          }
          .width('100%')
          .padding(14)
          .borderRadius(14)
          .backgroundColor(this.tk().panel)

          // 3 强调色板（可视化色块）
          Column({ space: 8 }) {
            Text(t('mob.settings.accent'))
              .fontSize(13)
              .fontColor(this.tk().sub)
              .width('100%')
            Row({ space: 12 }) {
              ForEach(['a1', 'a2', 'a3'], (a: string) => {
                Column({ space: 4 }) {
                  Circle({ width: 40, height: 40 })
                    .fill(tokensOf('dark', a as AccentSel).acc)
                    .border({ width: Store.settings.accent === a ? 3 : 0,
                      color: this.tk().txt })
                  Text(a === 'a1' ? t('mob.settings.accent.a1')
                    : (a === 'a2' ? t('mob.settings.accent.a2')
                      : t('mob.settings.accent.a3')))
                    .fontSize(11)
                    .fontColor(Store.settings.accent === a ? this.tk().acc : this.tk().sub)
                    .maxLines(1)
                    .maxFontSize(11)
                    .minFontSize(9)
                }
                .layoutWeight(1)
                .onClick(() => this.setAccent(a as AccentSel))
              }, (a: string) => `${a}:${Store.settings.accent === a}`)
            }
            .width('100%')
          }
          .width('100%')
          .padding(14)
          .borderRadius(14)
          .backgroundColor(this.tk().panel)
        }
        .width('100%')
        .padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 12 })
      }
      .layoutWeight(1)
      .align(Alignment.Top)
    }
  }

  /* ── 语言（四选一即时切换） ── */
@Component
export struct SettingsLanguage {
  @Consume('nav') navStack: NavPathStack;
  @StorageProp('i18n.rev') rev: number = 0;

  private tk(): ThemeTokens {
    return curTokens();
  }

  private pick(lang: string): void {
    I18n.setLang(getContext(this), lang);
    Store.updateSettings((s: AppSettings): void => {
      s.lang = lang;
    });
  }

  build() {
    Column() {
      // R-真机修复 P2：SetNavHead 纳入翻转子树 —— 标题 t('mob.settings.lang') 随切随刷
      if (this.rev % 2 === 0) {
        this.langBody()
      } else {
        this.langBody()
      }
      Blank()
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.tk().bg)
  }

  @Builder
  langBody() {
    SetNavHead({ title: t('mob.settings.lang') })
    Column({ space: 8 }) {
      ForEach(SUPPORTED_LANGS, (lang: string) => {
        Row({ space: 10 }) {
          Text(LANG_LABELS[lang] ?? lang)
            .fontSize(15)
            .fontColor(I18n.lang === lang ? this.tk().acc : this.tk().txt)
            .layoutWeight(1)
          if (I18n.lang === lang) {
            Text('✓').fontSize(16).fontColor(this.tk().acc)
          }
        }
        .width('100%')
        .height(50)
        .padding({ left: 14, right: 14 })
        .borderRadius(12)
        .backgroundColor(this.tk().panel)
        .border({ width: I18n.lang === lang ? 1 : 0, color: this.tk().acc })
        .onClick(() => this.pick(lang))
      }, (lang: string) => `${lang}:${I18n.lang === lang}`)
    }
    .width('100%')
    .padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 16 })
    .alignItems(HorizontalAlign.Start)
  }
}

/* ── 组合键管理（方案 §5 M7 / §6.5：编辑改名、删除二次确认、管理页新建入口） ── */
@Component
export struct SettingsCombo {
  @Consume('nav') navStack: NavPathStack;
  @StorageProp('store.rev') storeRev: number = 0;
  // 编辑/新建共用录入层
  @State editorOpen: boolean = false;
  @State editId: string = '';       // '' = 新建
  @State draftName: string = '';
  @State draftMods: number[] = [];
  @State draftVk: number = 0x0D;

  private tk(): ThemeTokens {
    return curTokens();
  }

  private modsOf(mods: number[]): string {
    return mods.map((m: number): string => `0x${m.toString(16).toUpperCase()}`).join('+');
  }

  private openEditor(c: CustomCombo | null): void {
    if (c === null) {
      this.editId = '';
      this.draftName = '';
      this.draftMods = [0x11];
      this.draftVk = 0x0D;
    } else {
      this.editId = c.id;
      this.draftName = c.name;
      this.draftMods = c.mods.slice();
      this.draftVk = c.key;
    }
    this.editorOpen = true;
  }

  private toggleMod(vk: number): void {
    const next: number[] = this.draftMods.slice();
    const i = next.indexOf(vk);
    if (i >= 0) {
      next.splice(i, 1);
    } else {
      next.push(vk);
    }
    this.draftMods = next;
  }

  private saveDraft(): void {
    const nm = this.draftName.trim().length > 0 ? this.draftName.trim()
      : `0x${this.draftVk.toString(16).toUpperCase()}`;
    if (this.editId.length > 0) {
      const old = Store.combos.find((x: CustomCombo): boolean => x.id === this.editId);
      if (old !== undefined) {
        old.name = nm;
        old.mods = this.draftMods.slice();
        old.key = this.draftVk;
        Store.upsertCombo(old);
      }
    } else {
      Store.upsertCombo(Store.newCombo(nm, this.draftMods.slice(), this.draftVk));
    }
    this.editorOpen = false;
    promptAction.showToast({ message: t('mob.toast.saved'), duration: 1500 });
  }

  private confirmDelete(c: CustomCombo): void {
    promptAction.showDialog({
      title: c.name,
      message: tp('mob.combo.deleteConfirm'),
      buttons: [
        { text: t('mob.action.cancel'), color: this.tk().sub },
        { text: t('mob.action.delete'), color: this.tk().bad }
      ]
    }).then((res: promptAction.ShowDialogSuccessResponse) => {
      if (res.index === 1) {
        Store.deleteCombo(c.id);
        promptAction.showToast({ message: t('mob.toast.deleted'), duration: 1500 });
      }
    }).catch(() => {
    });
  }

  /** 录入层：名称 + 修饰键 + 主键虚拟按键行（§6.5） */
  @Builder
  private editorSheet() {
    Column() {
      Blank()
        .onClick(() => {
          this.editorOpen = false;
        })
      Column({ space: 10 }) {
        Text(this.editId.length > 0 ? t('mob.combo.edit') : tp('mob.combo.newTitle'))
          .fontSize(15)
          .fontWeight(FontWeight.Medium)
          .fontColor(this.tk().txt)
          .width('100%')
        TextInput({ text: this.draftName, placeholder: t('mob.combo.name') })
          .height(44)
          .fontSize(14)
          .backgroundColor(this.tk().panel2)
          .fontColor(this.tk().txt)
          .onChange((v: string) => {
            this.draftName = v;
          })
        Text(t('mob.combo.mods'))
          .fontSize(12)
          .fontColor(this.tk().sub)
          .width('100%')
        Row({ space: 6 }) {
          ForEach([0x11, 0x12, 0x10, 0x5B], (m: number) => {
            Text(m === 0x11 ? 'Ctrl' : (m === 0x12 ? 'Alt' : (m === 0x10 ? 'Shift' : 'Win')))
              .fontSize(13)
              .fontColor(this.draftMods.includes(m) ? '#ffffff' : this.tk().txt)
              .padding({ left: 14, right: 14, top: 8, bottom: 8 })
              .borderRadius(8)
              .backgroundColor(this.draftMods.includes(m) ? this.tk().acc : this.tk().panel2)
              .onClick(() => this.toggleMod(m))
          }, (m: number) => `${m}:${this.draftMods.includes(m)}`)
        }
        .width('100%')
        Text(tp('mob.combo.keyLabel'))
          .fontSize(12)
          .fontColor(this.tk().sub)
          .width('100%')
        Scroll() {
          Column({ space: 4 }) {
            Row({ space: 6 }) {
              ForEach(vkItems(), (k: VkItem) => {
                Text(k.name)
                  .fontSize(12)
                  .fontColor(this.draftVk === k.vk ? '#ffffff' : this.tk().txt)
                  .padding({ left: 10, right: 10, top: 6, bottom: 6 })
                  .borderRadius(8)
                  .backgroundColor(this.draftVk === k.vk ? this.tk().acc : this.tk().panel2)
                  .onClick(() => {
                    this.draftVk = k.vk;
                  })
              }, (k: VkItem) => `${k.vk}:${this.draftVk === k.vk}`)
            }
          }
        }
        .scrollable(ScrollDirection.Horizontal)
        .width('100%')
        Text(`${this.modsOf(this.draftMods)}${this.draftMods.length > 0 ? '+' : ''}` +
          `0x${this.draftVk.toString(16).toUpperCase()}`)
          .fontSize(11)
          .fontColor(this.tk().sub)
          .width('100%')
        Row({ space: 10 }) {
          Button(t('mob.action.cancel'))
            .layoutWeight(1)
            .height(44)
            .fontSize(14)
            .backgroundColor(this.tk().panel2)
            .fontColor(this.tk().txt)
            .onClick(() => {
              this.editorOpen = false;
            })
          Button(t('mob.action.save'))
            .layoutWeight(1)
            .height(44)
            .fontSize(14)
            .backgroundColor(this.tk().acc)
            .onClick(() => this.saveDraft())
        }
        .width('100%')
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

  build() {
    Stack() {
      Column() {
        SetNavHead({ title: t('mob.settings.combo.mgmt') })
        Column({ space: 8 }) {
          if (Store.combos.length === 0) {
            Text(t('mob.combo.empty'))
              .fontSize(13)
              .fontColor(this.tk().sub)
              .padding({ top: 30 })
          }
          ForEach(Store.combos, (c: CustomCombo) => {
            Row({ space: 8 }) {
              Text(c.name)
                .fontSize(14)
                .fontColor(this.tk().txt)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .layoutWeight(1)
              Text(`${this.modsOf(c.mods)}${c.mods.length > 0 ? '+' : ''}` +
                `0x${c.key.toString(16).toUpperCase()}`)
                .fontSize(11)
                .fontColor(this.tk().sub)
              Text('✎')
                .fontSize(14)
                .width(36)
                .height(36)
                .textAlign(TextAlign.Center)
                .fontColor(this.tk().txt)
                .onClick(() => this.openEditor(c))
              Text('🗑')
                .fontSize(14)
                .width(36)
                .height(36)
                .textAlign(TextAlign.Center)
                .onClick(() => this.confirmDelete(c))
            }
            .width('100%')
            .height(48)
            .padding({ left: 14, right: 8 })
            .borderRadius(12)
            .backgroundColor(this.tk().panel)
          }, (c: CustomCombo) => `${c.id}:${c.name}:${c.mods.join(',')}:${c.key}`)
          // 管理页新建入口（§5 M7）
          Button(t('mob.combo.new'))
            .width('100%')
            .height(44)
            .fontSize(14)
            .margin({ top: 10 })
            .backgroundColor(this.tk().panel2)
            .fontColor(this.tk().acc)
            .onClick(() => this.openEditor(null))
        }
        .width('100%')
        .padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 16 })
        .alignItems(HorizontalAlign.Start)
        Blank()
      }
      .width('100%')
      .height('100%')

      if (this.editorOpen) {
        this.editorSheet()
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.tk().bg)
  }
}

/* ── 默认网关 ── */
@Component
export struct SettingsGateway {
  @Consume('nav') navStack: NavPathStack;
  @StorageProp('store.rev') storeRev: number = 0;
  @State addr: string = '';

  aboutToAppear(): void {
    // R-评审 P1-13：读持久化默认网关（旧版本数据回退 AppStorage 旧键）
    this.addr = Store.settings.gwDefault.length > 0
      ? Store.settings.gwDefault : (AppStorage.get<string>('gw.default') ?? '');
  }

  private tk(): ThemeTokens {
    return curTokens();
  }

  private save(): void {
    // R-评审 P1-13：持久化到 preferences（settings.v1）+ 运行态广播（旧读点兼容）
    Store.updateSettings((s: AppSettings): void => {
      s.gwDefault = this.addr;
    });
    AppStorage.setOrCreate('gw.default', this.addr);
    promptAction.showToast({ message: t('mob.toast.saved'), duration: 1500 });
  }

  build() {
    Column() {
      SetNavHead({ title: t('mob.settings.gateway.default') })
      Column({ space: 10 }) {
        Text(t('mob.set.gw.default'))
          .fontSize(12)
          .fontColor(this.tk().sub)
          .width('100%')
        TextInput({ text: this.addr, placeholder: 'wss://easyrdp.cn' })
          .height(44)
          .fontSize(14)
          .backgroundColor(this.tk().panel2)
          .fontColor(this.tk().txt)
          .onChange((v: string) => {
            this.addr = v;
          })
        Button(t('mob.action.save'))
          .width('100%')
          .height(44)
          .fontSize(14)
          .backgroundColor(this.tk().acc)
          .onClick(() => this.save())
      }
      .width('100%')
      .padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 16 })
      .alignItems(HorizontalAlign.Start)
      Blank()
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.tk().bg)
  }
}

/* ── 证书指纹管理 ── */
@Component
export struct SettingsFingerprint {
  @Consume('nav') navStack: NavPathStack;
  @StorageProp('store.rev') storeRev: number = 0;

  private tk(): ThemeTokens {
    return curTokens();
  }

  build() {
    Column() {
      SetNavHead({ title: t('mob.settings.fp.mgmt') })
      Column({ space: 10 }) {
        if (Store.fingerprints.length === 0) {
          Text(t('mob.fp.empty'))
            .fontSize(13)
            .fontColor(this.tk().sub)
            .padding({ top: 30 })
        } else {
          List({ space: 6 }) {
            ForEach(Store.fingerprints, (fp: string) => {
              ListItem() {
                Text(fp)
                  .fontSize(11)
                  .fontColor(this.tk().txt)
                  .maxLines(2)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .width('100%')
                  .padding(10)
                  .borderRadius(10)
                  .backgroundColor(this.tk().panel)
              }
            }, (fp: string) => fp)
          }
          .height(220)
          Button(t('mob.fp.clear'))
            .width('100%')
            .height(44)
            .fontSize(14)
            .backgroundColor(this.tk().panel)
            .fontColor(this.tk().bad)
            .onClick(() => {
              Store.clearFingerprints();
              promptAction.showToast({ message: t('mob.toast.deleted'), duration: 1500 });
            })
        }
      }
      .width('100%')
      .padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 16 })
      .alignItems(HorizontalAlign.Start)
      Blank()
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.tk().bg)
  }
}

/* ── 生物识别锁（方案 §7-4 两档真正落地：开关持久化 + Asset AUTH_TYPE 联动） ── */
@Component
export struct SettingsBio {
  @Consume('nav') navStack: NavPathStack;
  @StorageProp('store.rev') storeRev: number = 0;

  private tk(): ThemeTokens {
    return curTokens();
  }

  /** 第一档：启动闸门（bioStart） */
  private setGate(v: boolean): void {
    Store.updateSettings((s: AppSettings): void => {
      s.bioStart = v;
    });
    if (v && !bioAvailable()) {
      promptAction.showToast({ message: tp('mob.bio.unavailable'), duration: 2500 });
    }
  }

  /** 第二档：查看凭据 + 连接前校验（bioCreds）。开启即时切换 Asset AUTH_TYPE（ANY/NONE），
   *  并立刻做一次身份校验，避免"开了但不可用"的假安全感。 */
  private setCreds(v: boolean): void {
    Store.updateSettings((s: AppSettings): void => {
      s.bioCreds = v;
    });
    setAssetAuthGate(v);
    if (v) {
      if (!bioAvailable()) {
        promptAction.showToast({ message: tp('mob.bio.unavailable'), duration: 2500 });
      }
      Store.bioGate(t('mob.bio.hint')).then((ok: boolean) => {
        if (!ok) {
          // 校验不通过：回滚开关（用户放弃后不应处于"半开"状态）
          Store.updateSettings((s: AppSettings): void => {
            s.bioCreds = false;
          });
          setAssetAuthGate(false);
        }
      }).catch(() => {
      });
    }
  }

  build() {
    Column() {
      SetNavHead({ title: t('mob.bio.title') })
      Column({ space: 8 }) {
        SetSwitchRow({
          label: t('mob.settings.bio.gate'),
          on: Store.settings.bioStart,
          onChangeCb: (v: boolean): void => this.setGate(v)
        })
        SetSwitchRow({
          label: t('mob.settings.bio.creds'),
          on: Store.settings.bioCreds,
          onChangeCb: (v: boolean): void => this.setCreds(v)
        })
        Text(t('mob.bio.hint'))
          .fontSize(12)
          .fontColor(this.tk().sub)
          .width('100%')
          .padding({ left: 14, top: 10 })
      }
      .width('100%')
      .padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 16 })
      .alignItems(HorizontalAlign.Start)
      Blank()
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.tk().bg)
  }
}

/* ── 会话设置 ── */
@Component
export struct SettingsSession {
  @Consume('nav') navStack: NavPathStack;
  @StorageProp('store.rev') storeRev: number = 0;

  private tk(): ThemeTokens {
    return curTokens();
  }

  private s(): AppSettings {
    return Store.settings;
  }

  build() {
    Column() {
      SetNavHead({ title: t('mob.settings.session') })
      Column({ space: 6 }) {
        SetSwitchRow({
          label: t('mob.settings.session.clip.auto'),
          on: this.s().clipAuto,
          onChangeCb: (v: boolean): void => {
            Store.updateSettings((x: AppSettings): void => {
              x.clipAuto = v;
            });
          }
        })
        SetSwitchRow({
          label: t('mob.settings.session.fps.badge'),
          on: this.s().fpsBadge,
          onChangeCb: (v: boolean): void => {
            Store.updateSettings((x: AppSettings): void => {
              x.fpsBadge = v;
            });
          }
        })
        SetSwitchRow({
          label: t('mob.set.threeFinger'),
          on: this.s().threeFingerSas,
          onChangeCb: (v: boolean): void => {
            Store.updateSettings((x: AppSettings): void => {
              x.threeFingerSas = v;
            });
          }
        })
        SetSwitchRow({
          label: t('mob.settings.cellular'),
          on: this.s().cellWarn,
          onChangeCb: (v: boolean): void => {
            Store.updateSettings((x: AppSettings): void => {
              x.cellWarn = v;
            });
          }
        })
        // 触控板灵敏度三档
        Column({ space: 6 }) {
          Text(t('mob.set.pointerSens'))
            .fontSize(13)
            .fontColor(this.tk().sub)
            .width('100%')
          Row({ space: 8 }) {
            ForEach([1, 2, 3], (lvl: number) => {
              Text(lvl === 1 ? t('mob.set.pointerSens1')
                : (lvl === 2 ? t('mob.set.pointerSens2') : t('mob.set.pointerSens3')))
                .fontSize(13)
                .fontColor(this.s().pointerSens === lvl ? '#ffffff' : this.tk().txt)
                .padding({ left: 16, right: 16, top: 8, bottom: 8 })
                .borderRadius(8)
                .backgroundColor(this.s().pointerSens === lvl ? this.tk().acc : this.tk().panel2)
                .onClick(() => {
                  Store.updateSettings((x: AppSettings): void => {
                    x.pointerSens = lvl;
                  });
                })
            }, (lvl: number) => `${lvl}:${this.s().pointerSens === lvl}`)
          }
          .width('100%')
        }
        .width('100%')
        .padding({ left: 14, right: 14, top: 8 })
        .alignItems(HorizontalAlign.Start)
      }
      .width('100%')
      .padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 16 })
      .alignItems(HorizontalAlign.Start)
      Blank()
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.tk().bg)
  }
}

/* ── 更新 ── */
@Component
export struct SettingsUpdate {
  @Consume('nav') navStack: NavPathStack;
  @StorageProp('store.rev') storeRev: number = 0;
  @State checking: boolean = false;
  /** 已通过 Ed25519 验签的清单 latestVersion（未检查 / 未通过时为空） */
  @State latest: string = '';
  /** 清单 notes（更新说明；仅验签通过后展示） */
  @State notes: string = '';
  /** 确有其新版本（验签通过 + latest > current，防降级） */
  @State hasUpdate: boolean = false;
  /** 状态行（成功/失败一律如实展示，不伪装「已是最新」） */
  @State lastMsg: string = '';
  /** 失败态（网络/信封/验签失败统一按失败色显示原因原文） */
  @State failed: boolean = false;
  /** 更新说明展开态 */
  @State notesOpen: boolean = false;

  private tk(): ThemeTokens {
    return curTokens();
  }

  /** 未落词典的新 key 兜底（lead 补字典后自动以词典为准，绝不显示裸 key） */
  private lb(key: string, zh: string): string {
    const s = t(key);
    return s === key ? zh : s;
  }

  private curVer(): string {
    // 2026-12-11 真机修正：Rt.versionShort 是 NAPI **引擎**版本（0.1.0），不是应用版本；
    // 用它会让更新页显示 v0.1.0 并把「已是最新」误判成「发现新版本」。应用版本取 ota.appVersion()。
    return appVersion();
  }

  /** 真实检查：POST check.php（信封，协议同桌面 updater.rs）→ 清单 Ed25519 多钥验签
   *  → 语义化版本比较；验签不过 = 拒绝并显示原因（不假装成功）。鸿蒙侧不下载不安装。 */
  private checkNow(): void {
    if (this.checking) {
      return;
    }
    this.checking = true;
    this.failed = false;
    this.hasUpdate = false;
    this.latest = '';
    this.notes = '';
    this.lastMsg = '';
    this.notesOpen = false;
    checkUpdate(this.curVer()).then((r: OtaCheck) => {
      this.checking = false;
      const why: string = r.reason !== undefined ? r.reason : '';
      const lt: string = r.latest !== undefined ? r.latest : '';
      if (!r.ok) {
        // 网络失败 / 信封异常 / 清单缺签名 / 验签不匹配 —— 原因原文展示
        this.failed = true;
        this.lastMsg = tp('mob.upgrade.checkFail', [why]);
        promptAction.showToast({ message: this.lastMsg, duration: 3500 });
        return;
      }
      this.latest = lt;
      this.notes = r.notes !== undefined ? r.notes : '';
      this.hasUpdate = r.hasUpdate;
      if (r.hasUpdate) {
        this.lastMsg = t('mob.upgrade.found', [lt]);
        promptAction.showToast({ message: this.lastMsg, duration: 3000 });
      } else {
        this.lastMsg = t('mob.upgrade.latest');
        promptAction.showToast({ message: this.lastMsg, duration: 2000 });
      }
    }).catch((e: Error) => {
      this.checking = false;
      this.failed = true;
      this.lastMsg = tp('mob.upgrade.checkFail', [e.message]);
    });
  }

  /** 打开官网下载页（@ohos.app.ability.common.startAbility；不自动安装，失败如实提示） */
  private openPage(): void {
    try {
      const ctx = getContext(this) as common.UIAbilityContext;
      openDownloadPage(ctx).catch((e: Error) => {
        const msg = `${this.lb('mob.upgrade.openFail', '打开下载页失败：')}${e.message}`;
        this.failed = true;
        this.lastMsg = msg;
        promptAction.showToast({ message: msg, duration: 3000 });
      });
    } catch (e) {
      const msg = `${this.lb('mob.upgrade.openFail', '打开下载页失败：')}${(e as Error).message}`;
      this.failed = true;
      this.lastMsg = msg;
    }
  }

  @Builder
  infoRow(label: string, value: string) {
    Row({ space: 8 }) {
      Text(label)
        .fontSize(14)
        .fontColor(this.tk().txt)
        .layoutWeight(1)
      Text(value)
        .fontSize(13)
        .fontColor(this.tk().sub)
    }
    .width('100%')
    .height(44)
    .padding({ left: 14, right: 14 })
    .borderRadius(12)
    .backgroundColor(this.tk().panel)
  }

  build() {
    Column() {
      SetNavHead({ title: t('mob.settings.update') })
      Column({ space: 10 }) {
        this.infoRow(t('mob.settings.update.current'),
          `v${this.curVer().length > 0 ? this.curVer() : '—'}`)
        this.infoRow(this.lb('mob.settings.update.latest', '最新版本'),
          this.latest.length > 0 ? `v${this.latest}` : '—')
        Button(this.checking ? tp('mob.upgrade.checkingNow') : t('mob.upgrade.check'))
          .width('100%')
          .height(44)
          .fontSize(14)
          .backgroundColor(this.checking ? this.tk().panel2 : this.tk().acc)
          .fontColor(this.checking ? this.tk().sub : '#ffffff')
          .onClick(() => this.checkNow())
        if (this.hasUpdate && this.notes.length > 0) {
          Column({ space: 6 }) {
            Row() {
              Text(this.lb('mob.upgrade.notes', '更新说明'))
                .fontSize(13)
                .fontColor(this.tk().sub)
                .layoutWeight(1)
              Text(this.notesOpen ? '▲' : '▼')
                .fontSize(11)
                .fontColor(this.tk().sub)
            }
            .width('100%')

            Text(this.notes)
              .fontSize(12)
              .fontColor(this.tk().txt)
              .width('100%')
              .maxLines(this.notesOpen ? 60 : 4)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          }
          .width('100%')
          .padding(14)
          .borderRadius(12)
          .backgroundColor(this.tk().panel)
          .alignItems(HorizontalAlign.Start)
          .onClick(() => {
            this.notesOpen = !this.notesOpen;
          })
        }
        if (this.lastMsg.length > 0) {
          Text(this.lastMsg)
            .fontSize(12)
            .fontColor(this.failed ? '#e5484d' : this.tk().sub)
            .width('100%')
            .maxLines(6)
        }
        if (this.hasUpdate) {
          Button(this.lb('mob.upgrade.openPage', '打开下载页'))
            .width('100%')
            .height(44)
            .fontSize(14)
            .backgroundColor(this.tk().panel2)
            .fontColor(this.tk().acc)
            .onClick(() => this.openPage())
        }
      }
      .width('100%')
      .padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 16 })
      .alignItems(HorizontalAlign.Start)
      Blank()
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.tk().bg)
  }
}

/* ── 高级 ── */
@Component
export struct SettingsAdvanced {
  @Consume('nav') navStack: NavPathStack;
  @StorageProp('store.rev') storeRev: number = 0;
  @State gitOpen: boolean = false;

  private tk(): ThemeTokens {
    return curTokens();
  }

  build() {
    Column() {
      SetNavHead({ title: t('mob.settings.advanced') })
      Column({ space: 10 }) {
        // Profile Git 同步（默认折叠）
        Row({ space: 8 }) {
          Text(this.gitOpen ? '▾' : '▸').fontSize(13).fontColor(this.tk().sub).width(16)
          Text(t('mob.settings.git.sync'))
            .fontSize(14)
            .fontColor(this.tk().txt)
            .layoutWeight(1)
        }
        .width('100%')
        .height(44)
        .padding({ left: 14 })
        .backgroundColor(this.tk().panel)
        .borderRadius(12)
        .onClick(() => {
          this.gitOpen = !this.gitOpen;
        })
        if (this.gitOpen) {
          Text(t('mob.settings.git.syncDesc'))
            .fontSize(12)
            .fontColor(this.tk().sub)
            .width('100%')
            .padding({ left: 30 })
        }
        Button(t('mob.settings.logs.export'))
          .width('100%')
          .height(44)
          .fontSize(14)
          .backgroundColor(this.tk().panel)
          .fontColor(this.tk().txt)
          .onClick(() => {
            promptAction.showToast({
              message: Rt.filesDir.length > 0 ? Rt.filesDir : '-',
              duration: 2500
            });
          })
      }
      .width('100%')
      .padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 16 })
      .alignItems(HorizontalAlign.Start)
      Blank()
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.tk().bg)
  }
}

/* ── 关于 ── */
@Component
export struct SettingsAbout {
  @Consume('nav') navStack: NavPathStack;
  @StorageProp('store.rev') storeRev: number = 0;

  private tk(): ThemeTokens {
    return curTokens();
  }

  @Builder
  private aboutRow(label: string, value: string) {
    Row({ space: 8 }) {
      Text(label).fontSize(14).fontColor(this.tk().txt).layoutWeight(1)
      Text(value)
        .fontSize(13)
        .fontColor(this.tk().sub)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
    }
    .width('100%')
    .height(44)
    .padding({ left: 14, right: 14 })
  }

  build() {
    Column() {
      SetNavHead({ title: t('mob.settings.about') })
      Column({ space: 8 }) {
        Column({ space: 0 }) {
          this.aboutRow(t('mob.about.version'), `v${appVersion()}`)
          Divider().color(this.tk().line).margin({ left: 14 })
          this.aboutRow(t('mob.about.website'), 'easyrdp.cn')
          Divider().color(this.tk().line).margin({ left: 14 })
          this.aboutRow(t('mob.about.license'), 'MIT')
          Divider().color(this.tk().line).margin({ left: 14 })
          this.aboutRow(t('mob.about.manual'), 'docs.easyrdp.cn')
        }
        .borderRadius(14)
        .backgroundColor(this.tk().panel)
        .clip(true)
      }
      .width('100%')
      .padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 16 })
      .alignItems(HorizontalAlign.Start)
      Blank()
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.tk().bg)
  }
}

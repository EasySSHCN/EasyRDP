/* M7 我的（方案 §5）：分组列表式设置入口（账户与网关/外观/语言/组合键/安全/
 * 会话/更新/高级/反馈/关于），每项一行 → NavDestination 子页。 */

import { t } from '../common/i18n';
import { Store } from '../common/profile-store';
import { Rt } from '../common/session-runtime';
import { curTokens, SZ_PAGE_PAD , ThemeTokens} from '../common/design-tokens';

@Component
export struct ProfileHome {
  @Consume('nav') navStack: NavPathStack;
  @StorageProp('store.rev') storeRev: number = 0;
  @StorageProp('i18n.rev') rev: number = 0;

  private tk(): ThemeTokens {
    return curTokens();
  }

  @Builder
  private rowItem(icon: string, label: string, dest: string) {
    Row({ space: 12 }) {
      Text(icon).fontSize(18).width(32).textAlign(TextAlign.Center)
      Text(label)
        .fontSize(15)
        .fontColor(this.tk().txt)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .layoutWeight(1)
      Text('›').fontSize(16).fontColor(this.tk().sub)
    }
    .width('100%')
    .height(48)
    .padding({ left: 12, right: 12 })
    .onClick(() => this.navStack.pushPathByName(dest, ''))
  }

  @Builder
  private sectionTitle(title: string) {
    Text(title)
      .fontSize(12)
      .fontColor(this.tk().sub)
      .width('100%')
      .padding({ left: 14, top: 8, bottom: 2 })
  }

  build() {
    Column({ space: 8 }) {
      Text(t('mob.tab.profile'))
        .fontSize(17)
        .fontWeight(FontWeight.Bold)
        .fontColor(this.tk().txt)
        .width('100%')
        .padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 12 })

      Scroll() {
        Column({ space: 2 }) {
          this.sectionTitle(t('mob.settings.security'))
          Column({ space: 0 }) {
            this.rowItem('🔐', t('mob.bio.title'), 'SettingsBio')
            Divider().color(this.tk().line).margin({ left: 44 })
            this.rowItem('🛡️', t('mob.settings.security'), 'SettingsFingerprint')
          }
          .borderRadius(14)
          .backgroundColor(this.tk().panel)
          .clip(true)
          .margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD })

          this.sectionTitle(t('mob.settings.appearance'))
          Column({ space: 0 }) {
            this.rowItem('🎨', t('mob.settings.appearance'), 'SettingsAppearance')
            Divider().color(this.tk().line).margin({ left: 44 })
            this.rowItem('🌐', t('mob.settings.lang'), 'SettingsLanguage')
            Divider().color(this.tk().line).margin({ left: 44 })
            this.rowItem('⌨️', t('mob.settings.combo.mgmt'), 'SettingsCombo')
            Divider().color(this.tk().line).margin({ left: 44 })
            this.rowItem('🖥️', t('mob.settings.session'), 'SettingsSession')
          }
          .borderRadius(14)
          .backgroundColor(this.tk().panel)
          .clip(true)
          .margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD })

          this.sectionTitle(t('mob.settings.gateway.default'))
          Column({ space: 0 }) {
            this.rowItem('🚪', t('mob.settings.gateway.default'), 'SettingsGateway')
          }
          .borderRadius(14)
          .backgroundColor(this.tk().panel)
          .clip(true)
          .margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD })

          this.sectionTitle(t('mob.settings.update'))
          Column({ space: 0 }) {
            this.rowItem('⬆️', t('mob.settings.update'), 'SettingsUpdate')
            Divider().color(this.tk().line).margin({ left: 44 })
            this.rowItem('🧪', t('mob.settings.advanced'), 'SettingsAdvanced')
          }
          .borderRadius(14)
          .backgroundColor(this.tk().panel)
          .clip(true)
          .margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD })

          this.sectionTitle(t('mob.settings.feedback'))
          Column({ space: 0 }) {
            this.rowItem('💬', t('mob.settings.feedback'), 'FeedbackPage')
            Divider().color(this.tk().line).margin({ left: 44 })
            this.rowItem('ℹ️', t('mob.settings.about'), 'SettingsAbout')
          }
          .borderRadius(14)
          .backgroundColor(this.tk().panel)
          .clip(true)
          .margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD })

          Blank().height(24)
        }
        .width('100%')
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

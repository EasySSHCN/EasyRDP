/* 工具 Tab（M4 工具入口页，方案 §3）：模板库 / 导入导出中心两张入口卡；
 * 系统分享接入（.rdp/.json/.erdp-template 直达导入）为 module.json5 skills
 * 配置对接点（P3 分享接入项），页内入口已就绪。 */

import { t } from '../common/i18n';
import { curTokens, SZ_PAGE_PAD , ThemeTokens} from '../common/design-tokens';

@Component
export struct ToolsHome {
  @Consume('nav') navStack: NavPathStack;
  @StorageProp('i18n.rev') rev: number = 0;

  private tk(): ThemeTokens {
    return curTokens();
  }

  @Builder
  private entryCard(icon: string, title: string, desc: string, onTap: () => void) {
    Row({ space: 14 }) {
      Text(icon).fontSize(26).width(48).textAlign(TextAlign.Center)
      Column({ space: 3 }) {
        Text(title)
          .fontSize(15)
          .fontWeight(FontWeight.Medium)
          .fontColor(this.tk().txt)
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

  build() {
    Column({ space: 12 }) {
      Text(t('mob.tab.tools'))
        .fontSize(17)
        .fontWeight(FontWeight.Bold)
        .fontColor(this.tk().txt)
        .width('100%')
        .padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 12 })

      Column({ space: 10 }) {
        this.entryCard('📋', t('mob.tpl.title'), t('mob.tools.templatesDesc'), (): void => {
          this.navStack.pushPathByName('TemplatesPage', '');
        })
        this.entryCard('🔄', t('mob.tools.transfer'), t('mob.tools.transferDesc'), (): void => {
          this.navStack.pushPathByName('TransferPage', '');
        })
      }
      .padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD })

      Blank()
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.tk().bg)
  }
}

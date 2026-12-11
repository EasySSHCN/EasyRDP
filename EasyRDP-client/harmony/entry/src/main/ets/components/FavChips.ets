/* 收藏横滑 chips（方案 M1：同桌面收藏栏语义；§4.6① 滚动优于截断，
 * 单 chip ellipsis 禁用，chip 最大宽 40% 屏宽，超出靠横向滚动消化）。 */

import { ConnEntry, Store } from '../common/profile-store';
import { t } from '../common/i18n';
import { curTokens, SEM_WARN , ThemeTokens} from '../common/design-tokens';

@Component
export struct FavChips {
  @StorageProp('store.rev') storeRev: number = 0;
  onPick: (c: ConnEntry) => void = (_c: ConnEntry) => {
  };

  private tk(): ThemeTokens {
    return curTokens();
  }

  private favs(): ConnEntry[] {
    return Store.conns.filter((c: ConnEntry): boolean => c.fav);
  }

  build() {
    if (this.favs().length > 0) {
      Scroll() {
        Row({ space: 8 }) {
          ForEach(this.favs(), (c: ConnEntry) => {
            Row({ space: 5 }) {
              Text('★')
                .fontSize(12)
                .fontColor(SEM_WARN)
              Text(c.name.length > 0 ? c.name : c.host)
                .fontSize(13)
                .fontColor(this.tk().txt)
                .maxLines(1)
            }
            .padding({ left: 12, right: 12, top: 8, bottom: 8 })
            .borderRadius(999)
            .backgroundColor(this.tk().panel2)
            .border({ width: 1, color: this.tk().line })
            .constraintSize({ maxWidth: '40%' })
            .onClick(() => this.onPick(c))
          }, (c: ConnEntry) => `${c.id}:${c.name}:${c.fav}`)
        }
      }
      .scrollable(ScrollDirection.Horizontal)
      .width('100%')
    } else {
      Text(t('mob.fav.empty'))
        .fontSize(12)
        .fontColor(this.tk().sub)
        .width('100%')
        .textAlign(TextAlign.Center)
        .padding({ top: 4, bottom: 4 })
    }
  }
}

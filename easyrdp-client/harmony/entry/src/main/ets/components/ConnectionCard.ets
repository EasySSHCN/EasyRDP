/* 连接卡片（方案 §4.7 / M1）：56dp 高，左 4dp 分组色条 + 名称/主机两行
 * + 状态点（绿=曾成功连接）+ 「⋯」菜单。
 * 文本长度适配（§4.6①）：名称侧 ellipsis、主机 IP 保完整（排障关键）；
 * 长按卡片 = 「⋯」（方案 M1 交互）。 */

import { ConnEntry, Store } from '../common/profile-store';
import { curTokens, GROUP_COLORS, SZ_CARD_H, SZ_COLOR_BAR, SEM_OK , ThemeTokens} from '../common/design-tokens';

@Component
export struct ConnectionCard {
  @Prop conn: ConnEntry;
  @StorageProp('store.rev') storeRev: number = 0;
  onConnect: (c: ConnEntry) => void = (_c: ConnEntry) => {
  };
  onMenu: (c: ConnEntry) => void = (_c: ConnEntry) => {
  };

  private tk(): ThemeTokens {
    return curTokens();
  }

  private colorOf(c: ConnEntry): string {
    if (c.groupId.length > 0) {
      const g = Store.groupById(c.groupId);
      if (g !== null) {
        return GROUP_COLORS[g.color % GROUP_COLORS.length];
      }
    }
    return GROUP_COLORS[c.color % GROUP_COLORS.length];
  }

  build() {
    Row() {
      // 分组色条 4dp
      Column()
        .width(SZ_COLOR_BAR)
        .height('100%')
        .backgroundColor(this.colorOf(this.conn))
      Column({ space: 2 }) {
        Row({ space: 6 }) {
          Text(this.conn.name.length > 0 ? this.conn.name : this.conn.host)
            .fontSize(15)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.tk().txt)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .layoutWeight(1)
          // 状态点：绿 = 保存的快照在线过
          Circle({ width: 8, height: 8 })
            .fill(this.conn.lastTs > 0 ? SEM_OK : '#6b7280')
            .opacity(this.conn.lastTs > 0 ? 1 : 0.5)
          Text('⋯')
            .fontSize(16)
            .fontColor(this.tk().sub)
            .width(32)
            .height(32)
            .textAlign(TextAlign.Center)
            .onClick(() => this.onMenu(this.conn))
        }
        .width('100%')
        Text(`${this.conn.host}:${this.conn.port} · ${this.conn.user.length > 0 ? this.conn.user : '—'}`)
          .fontSize(12)
          .fontColor(this.tk().sub)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)
      .margin({ left: 10, right: 4 })
    }
    .width('100%')
    .height(SZ_CARD_H)
    .clip(true)
    .borderRadius(12)
    .backgroundColor(this.tk().panel)
    .onClick(() => this.onConnect(this.conn))
    .gesture(LongPressGesture().onAction(() => this.onMenu(this.conn)))
  }
}

/* 可折叠分组树（方案 M1：8 色圆点 + 折叠箭头 + 组名 + 计数，3 层内递归；
 * 长按分组 → 菜单（重命名/改色/删除）由页面提供回调。
 * 折叠状态持久化（Store.collapsed）。 */

import { ConnEntry, GroupEntry, Store } from '../common/profile-store';
import { t } from '../common/i18n';
import { ConnectionCard } from './ConnectionCard';
import { curTokens, GROUP_COLORS, SZ_GROUP_ROW_H , ThemeTokens} from '../common/design-tokens';

@Component
export struct GroupList {
  @StorageProp('store.rev') storeRev: number = 0;
  onConnect: (c: ConnEntry) => void = (_c: ConnEntry) => {
  };
  onConnMenu: (c: ConnEntry) => void = (_c: ConnEntry) => {
  };
  onGroupMenu: (g: GroupEntry) => void = (_g: GroupEntry) => {
  };

  private tk(): ThemeTokens {
    return curTokens();
  }

  private roots(): GroupEntry[] {
    return Store.groups.filter((g: GroupEntry): boolean => g.parent.length === 0);
  }

  private childrenOf(parentId: string): GroupEntry[] {
    return Store.groups.filter((g: GroupEntry): boolean => g.parent === parentId);
  }

  private countOf(groupId: string): number {
    let n = Store.connsOfGroup(groupId).length;
    this.childrenOf(groupId).forEach((g: GroupEntry) => {
      n += this.countOf(g.id);
    });
    return n;
  }

  @Builder
  private groupRow(g: GroupEntry, depth: number) {
    Row({ space: 8 }) {
      Text(Store.isCollapsed(g.id) ? '▸' : '▾')
        .fontSize(13)
        .fontColor(this.tk().sub)
        .width(16)
      Circle({ width: 10, height: 10 })
        .fill(GROUP_COLORS[g.color % GROUP_COLORS.length])
      Text(g.name)
        .fontSize(14)
        .fontColor(this.tk().txt)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .layoutWeight(1)
      Text(`${this.countOf(g.id)}`)
        .fontSize(12)
        .fontColor(this.tk().sub)
    }
    .width('100%')
    .height(SZ_GROUP_ROW_H)
    .padding({ left: 8 + depth * 20, right: 8 })
    .borderRadius(10)
    .gesture(LongPressGesture().onAction(() => this.onGroupMenu(g)))
    .onClick(() => Store.toggleCollapsed(g.id))

    if (!Store.isCollapsed(g.id)) {
      ForEach(this.childrenOf(g.id), (child: GroupEntry) => {
        this.groupRow(child, depth + 1)
      }, (child: GroupEntry) => `${child.id}:${Store.isCollapsed(child.id)}:${child.color}:${child.name}`)
      ForEach(Store.connsOfGroup(g.id), (c: ConnEntry) => {
        Column() {
          ConnectionCard({
            conn: c,
            onConnect: (x: ConnEntry): void => this.onConnect(x),
            onMenu: (x: ConnEntry): void => this.onConnMenu(x)
          })
        }
        .padding({ left: 12 + depth * 20, right: 0 })
      }, (c: ConnEntry) => `${c.id}:${c.lastTs}:${c.name}`)
    }
  }

  build() {
    Column({ space: 2 }) {
      // 顶层分组
      ForEach(this.roots(), (g: GroupEntry) => {
        this.groupRow(g, 0)
      }, (g: GroupEntry) => `${g.id}:${Store.isCollapsed(g.id)}:${g.color}:${g.name}`)

      // 无分组
      if (Store.connsOfGroup('').length > 0 || this.roots().length === 0) {
        Row({ space: 8 }) {
          Text('·')
            .fontSize(13)
            .fontColor(this.tk().sub)
            .width(16)
            .textAlign(TextAlign.Center)
          Text(t('mob.home.group.ungrouped'))
            .fontSize(14)
            .fontColor(this.tk().txt)
            .layoutWeight(1)
          Text(`${Store.connsOfGroup('').length}`)
            .fontSize(12)
            .fontColor(this.tk().sub)
        }
        .width('100%')
        .height(SZ_GROUP_ROW_H)
        .padding({ left: 8, right: 8 })

        ForEach(Store.connsOfGroup(''), (c: ConnEntry) => {
          ConnectionCard({
            conn: c,
            onConnect: (x: ConnEntry): void => this.onConnect(x),
            onMenu: (x: ConnEntry): void => this.onConnMenu(x)
          })
        }, (c: ConnEntry) => `${c.id}:${c.lastTs}:${c.name}`)
      }
    }
    .width('100%')
  }
}

/* M1 连接中心（方案 §5）：搜索 + 收藏横滑 chips + 可折叠分组树 + 状态点 + FAB。
 * 交互：点卡片 → 直连（进 M10）；⋯/长按 → ActionSheet（连接/编辑/存为模板/
 * 收藏切换/移动到分组/复制凭据/删除）；⚙ → 我的 Tab。
 *
 * 本轮补齐（方案 §5 M1 / §7-4 / §7-6）：
 * - 「复制凭据」（生物锁校验）：用户名+密码写入系统剪贴板，bioCreds 开启时先过 userAuth；
 * - 「移动到分组」取消 5 个上限：自绘全量可滚动列表（原 ActionMenu 定长元组只能 6 项）；
 * - 长按分组补「重命名 / 排序」（原实现只有改色/删除，重命名靠删后重建）；
 * - 蜂窝网络首次连接提醒（非 Wi-Fi 且未勾"不再提醒"时弹一次，§7-6）。
 */

import { promptAction } from '@kit.ArkUI';
import { pasteboard } from '@kit.BasicServicesKit';
import { connection } from '@kit.NetworkKit';
import { ConnEntry, GroupEntry, Store } from '../common/profile-store';
import { Rt } from '../common/session-runtime';
import { t } from '../common/i18n';
import { tp } from '../common/pending';
import { curTokens, SZ_PAGE_PAD, GROUP_COLORS , ThemeTokens} from '../common/design-tokens';
import { ConnectionCard } from '../components/ConnectionCard';
import { FavChips } from '../components/FavChips';
import { GroupList } from '../components/GroupList';
import { appVersion } from '../common/ota';

@Component
export struct ConnectHome {
  @Consume('nav') navStack: NavPathStack;
  @StorageProp('store.rev') storeRev: number = 0;
  @StorageProp('i18n.rev') rev: number = 0;
  @State searchText: string = '';
  // 移动到分组：自绘全量列表（无 5 个上限）
  @State moveOpen: boolean = false;
  @State moveConnId: string = '';
  // 分组重命名层
  @State renameOpen: boolean = false;
  @State renameGroupId: string = '';
  @State renameDraft: string = '';
  // 蜂窝提醒层（§7-6）
  @State cellOpen: boolean = false;
  @State cellConnId: string = '';
  // 卡片动作菜单（7 项自绘层；showActionMenu 仅支持 6 项）
  @State menuOpen: boolean = false;
  @State menuConnId: string = '';

  private tk(): ThemeTokens {
    return curTokens();
  }

  private filtered(): ConnEntry[] {
    const q = this.searchText.trim().toLowerCase();
    if (q.length === 0) {
      return [];
    }
    return Store.conns.filter((c: ConnEntry): boolean =>
      c.name.toLowerCase().includes(q) || c.host.toLowerCase().includes(q)
      || c.user.toLowerCase().includes(q));
  }

  /** 点卡片直连：§7-4 连接前校验（bioCreds 开启时凭据读取自带 userAuth）
   *  → §7-6 蜂窝提醒 → 开会话 → M10 进度页 */
  private goConnect(c: ConnEntry): void {
    if (this.onCellular() && Store.settings.cellWarn && !Store.settings.cellOnce) {
      this.cellConnId = c.id;
      this.cellOpen = true;
      return;
    }
    this.startConnect(c);
  }

  /** 实际建会话（凭据读：bioCreds 开启走 Asset 认证读，null=未通过必须中止） */
  private startConnect(c: ConnEntry): void {
    Store.connPassAuthed(getContext(this), c.id, t('mob.bio.hint'))
      .then((pass: string | null) => {
        if (pass === null) {
          // §7-4：身份校验未通过 —— 不进会话、不落空密码（旧实现会静默用空密码直连）
          promptAction.showToast({ message: tp('mob.bio.denied'), duration: 2000 });
          return;
        }
        const key = Rt.startFromConn(c.id, c.name, c.host, c.port, c.user, pass, c.resMode);
        if (key > 0) {
          this.navStack.pushPathByName('ConnectProgress', key);
        } else {
          promptAction.showToast({ message: t('mob.session.cap'), duration: 2000 });
        }
      }).catch(() => {
      });
  }

  /** 当前是否蜂窝网络（取不到网络能力时按"非蜂窝"处理，不打扰用户） */
  private onCellular(): boolean {
    try {
      const net = connection.getDefaultNetSync();
      if (net === undefined || net.netId === 0) {
        return false;
      }
      const cap = connection.getNetCapabilitiesSync(net);
      for (const b of cap.bearerTypes) {
        if (b === connection.NetBearType.BEARER_CELLULAR) {
          return true;
        }
      }
      return false;
    } catch (e) {
      return false;
    }
  }

  /** 复制凭据（§5 M1「复制凭据（生物锁校验）」）：校验通过才把用户名+密码写剪贴板 */
  private copyCreds(c: ConnEntry): void {
    Store.connPassAuthed(getContext(this), c.id, t('mob.bio.hint'))
      .then((pass: string | null) => {
        if (pass === null) {
          promptAction.showToast({ message: tp('mob.bio.denied'), duration: 2000 });
          return;
        }
        const text = `${c.user.length > 0 ? c.user : '-'}\n${pass.length > 0 ? pass : ''}`;
        try {
          const board = pasteboard.getSystemPasteboard();
          const data = pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, text.trim());
          board.setData(data).then(() => {
            promptAction.showToast({ message: tp('mob.toast.copied'), duration: 1500 });
          }).catch(() => {
            promptAction.showToast({ message: tp('mob.toast.copyFail'), duration: 2000 });
          });
        } catch (e) {
          promptAction.showToast({ message: tp('mob.toast.copyFail'), duration: 2000 });
        }
      }).catch(() => {
      });
  }

  private connMenu(c: ConnEntry): void {
    // 方案 §5 M1 卡片菜单共 7 项（连接/编辑/存为模板/收藏/移动到分组/复制凭据/删除）——
    // promptAction.showActionMenu 的 buttons 为 6 槽定长元组，7 项必须自绘（见 menuSheet）。
    this.menuConnId = c.id;
    this.menuOpen = true;
  }

  /** 卡片菜单项文本（按索引与 handleMenu 一一对应） */
  private menuLabels(c: ConnEntry | null): string[] {
    const fav = c !== null && c.fav;
    return [
      t('mob.card.menu.connect'),
      t('mob.card.menu.edit'),
      t('mob.card.menu.saveTemplate'),
      fav ? t('mob.card.menu.unfav') : t('mob.card.menu.fav'),
      t('mob.card.menu.moveToGroup'),
      t('mob.card.menu.copyCreds'),
      t('mob.card.menu.delete')
    ];
  }

  private handleMenu(c: ConnEntry, idx: number): void {
    if (idx === 0) {
      this.goConnect(c);
    } else if (idx === 1) {
      this.navStack.pushPathByName('ConnectForm', c.id);
    } else if (idx === 2) {
      Store.saveAsTemplate(c);
      promptAction.showToast({ message: t('mob.toast.saved'), duration: 1500 });
    } else if (idx === 3) {
      c.fav = !c.fav;
      Store.upsertConn(c);
    } else if (idx === 4) {
      this.moveConnId = c.id;
      this.moveOpen = true;
    } else if (idx === 5) {
      this.copyCreds(c);
    } else if (idx === 6) {
      this.confirmDelete(c);
    }
  }

  /** 移动到分组（全量可滚动列表；0 个分组时仅"无分组"一项） */
  private moveTo(groupId: string): void {
    const c = Store.connById(this.moveConnId);
    if (c !== null) {
      c.groupId = groupId;
      Store.upsertConn(c);
      promptAction.showToast({ message: t('mob.toast.saved'), duration: 1500 });
    }
    this.moveOpen = false;
    this.moveConnId = '';
  }

  private confirmDelete(c: ConnEntry): void {
    promptAction.showDialog({
      title: t('mob.card.menu.delete'),
      message: t('mob.conn.deleteHint'),
      buttons: [
        { text: t('mob.action.cancel'), color: this.tk().sub },
        { text: t('mob.action.delete'), color: this.tk().bad }
      ]
    }).then((res: promptAction.ShowDialogSuccessResponse) => {
      if (res.index === 1) {
        Store.deleteConn(c.id);
        promptAction.showToast({ message: t('mob.toast.deleted'), duration: 1500 });
      }
    }).catch(() => {
    });
  }

  @Builder
  private emptyState() {
    Column({ space: 8 }) {
      Text('🖥️').fontSize(42)
      Text(t('mob.home.empty'))
        .fontSize(15)
        .fontWeight(FontWeight.Medium)
        .fontColor(this.tk().txt)
      Text(t('mob.home.emptyHint'))
        .fontSize(13)
        .fontColor(this.tk().sub)
    }
    .width('100%')
    .padding({ top: 80, bottom: 80 })
  }

  /** 移动到分组弹层（方案 §5 M1：取消 5 个上限，全量列表） */
  @Builder
  private moveSheet() {
    Column() {
      Blank()
        .onClick(() => {
          this.moveOpen = false;
        })
      Column({ space: 6 }) {
        Text(t('mob.conn.moveTitle', [Store.connById(this.moveConnId)?.name ?? '']))
          .fontSize(15)
          .fontWeight(FontWeight.Medium)
          .fontColor(this.tk().txt)
          .width('100%')
          .maxLines(2)
        List({ space: 4 }) {
          ListItem() {
            Row({ space: 8 }) {
              Text('○').fontSize(14).fontColor(this.tk().sub).width(18)
              Text(t('mob.home.group.ungrouped'))
                .fontSize(14)
                .fontColor(this.tk().txt)
                .layoutWeight(1)
            }
            .width('100%')
            .height(44)
            .padding({ left: 10, right: 10 })
            .onClick(() => this.moveTo(''))
          }
          ForEach(Store.groups, (g: GroupEntry) => {
            ListItem() {
              Row({ space: 8 }) {
                Text('●').fontSize(12).fontColor(GROUP_COLORS[g.color % GROUP_COLORS.length]).width(18)
                Text(g.name)
                  .fontSize(14)
                  .fontColor(this.tk().txt)
                  .layoutWeight(1)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                Text(`${Store.connsOfGroup(g.id).length}`)
                  .fontSize(11)
                  .fontColor(this.tk().sub)
              }
              .width('100%')
              .height(44)
              .padding({ left: 10, right: 10 })
              .onClick(() => this.moveTo(g.id))
            }
          }, (g: GroupEntry) => `${g.id}:${g.name}:${Store.connsOfGroup(g.id).length}`)
        }
        .height(320)
        .scrollBar(BarState.Auto)
        Button(t('mob.action.cancel'))
          .width('100%')
          .height(44)
          .fontSize(14)
          .backgroundColor(this.tk().panel2)
          .fontColor(this.tk().txt)
          .onClick(() => {
            this.moveOpen = false;
          })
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

  /** 分组重命名弹层 */
  @Builder
  private renameSheet() {
    Column() {
      Blank()
        .onClick(() => {
          this.renameOpen = false;
        })
      Column({ space: 10 }) {
        Text(tp('mob.group.rename'))
          .fontSize(15)
          .fontWeight(FontWeight.Medium)
          .fontColor(this.tk().txt)
          .width('100%')
        TextInput({ text: this.renameDraft, placeholder: tp('mob.group.renamePh') })
          .height(44)
          .fontSize(14)
          .backgroundColor(this.tk().panel2)
          .fontColor(this.tk().txt)
          .onChange((v: string) => {
            this.renameDraft = v;
          })
        Row({ space: 10 }) {
          Button(t('mob.action.cancel'))
            .layoutWeight(1)
            .height(44)
            .fontSize(14)
            .backgroundColor(this.tk().panel2)
            .fontColor(this.tk().txt)
            .onClick(() => {
              this.renameOpen = false;
            })
          Button(t('mob.action.save'))
            .layoutWeight(1)
            .height(44)
            .fontSize(14)
            .backgroundColor(this.tk().acc)
            .onClick(() => {
              Store.renameGroup(this.renameGroupId, this.renameDraft);
              this.renameOpen = false;
              promptAction.showToast({ message: t('mob.toast.saved'), duration: 1500 });
            })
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

  /** 蜂窝网络首连提醒（§7-6：可勾"不再提醒"，持久化到 settings.cellOnce） */
  @Builder
  private cellSheet() {
    Column({ space: 12 }) {
      Text(t('mob.cellular.warn'))
        .fontSize(15)
        .fontColor(this.tk().txt)
        .textAlign(TextAlign.Center)
      Row({ space: 10 }) {
        Button(t('mob.action.cancel'))
          .layoutWeight(1)
          .height(44)
          .fontSize(14)
          .backgroundColor(this.tk().panel2)
          .fontColor(this.tk().txt)
          .onClick(() => {
            this.cellOpen = false;
            this.cellConnId = '';
          })
        Button(t('mob.action.confirm'))
          .layoutWeight(1)
          .height(44)
          .fontSize(14)
          .backgroundColor(this.tk().acc)
          .onClick(() => {
            this.cellOpen = false;
            const c = Store.connById(this.cellConnId);
            this.cellConnId = '';
            if (c !== null) {
              this.startConnect(c);
            }
          })
      }
      .width('100%')
      Text(t('mob.cellular.once'))
        .fontSize(12)
        .fontColor(this.tk().acc)
        .onClick(() => {
          Store.updateSettings((s) => {
            s.cellOnce = true;
          });
          this.cellOpen = false;
          const c = Store.connById(this.cellConnId);
          this.cellConnId = '';
          if (c !== null) {
            this.startConnect(c);
          }
        })
    }
    .width('80%')
    .padding(16)
    .borderRadius(14)
    .backgroundColor(this.tk().panel)
  }

  /** 卡片动作菜单（自绘：7 项全部落地，含「复制凭据（生物锁校验）」） */
  @Builder
  private menuSheet() {
    Column() {
      Blank()
        .onClick(() => {
          this.menuOpen = false;
        })
      Column({ space: 4 }) {
        Text(this.menuConn()?.name ?? '')
          .fontSize(13)
          .fontColor(this.tk().sub)
          .width('100%')
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .padding({ left: 6, bottom: 4 })
        ForEach(this.menuLabels(this.menuConn()), (label: string, i: number) => {
          Text(label)
            .fontSize(15)
            .fontColor(i === 6 ? this.tk().bad : (i === 0 ? this.tk().acc : this.tk().txt))
            .width('100%')
            .height(46)
            .padding({ left: 6 })
            .maxLines(1)
            .onClick(() => {
              const c = this.menuConn();
              this.menuOpen = false;
              if (c !== null) {
                this.handleMenu(c, i);
              }
            })
        }, (label: string, i: number) => `${i}:${label}`)
        Button(t('mob.action.cancel'))
          .width('100%')
          .height(44)
          .fontSize(14)
          .margin({ top: 6 })
          .backgroundColor(this.tk().panel2)
          .fontColor(this.tk().txt)
          .onClick(() => {
            this.menuOpen = false;
          })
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

  private menuConn(): ConnEntry | null {
    return Store.connById(this.menuConnId);
  }

  build() {
    Stack({ alignContent: Alignment.BottomEnd }) {
      Column({ space: 12 }) {
        // 顶栏：品牌 LOGO（与 Windows 端 src/icons/logo.png 同源）+ 产品名 + 版本角标 + ⚙
        Row({ space: 8 }) {
          Image($rawfile('logo.png'))
            .width(18)
            .height(18)
            .borderRadius(4)
            .objectFit(ImageFit.Contain)
          Text('EasyRDP')
            .fontSize(17)
            .fontWeight(FontWeight.Bold)
            .fontColor(this.tk().txt)
          Text(`v${appVersion()}`)
              .fontSize(11)
              .fontColor(this.tk().sub)
          Blank()
          Text('⚙')
            .fontSize(20)
            .fontColor(this.tk().sub)
            .width(40)
            .height(40)
            .textAlign(TextAlign.Center)
            .onClick(() => {
              AppStorage.setOrCreate('tab.idx', 3);
            })
        }
        .width('100%')
        .padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, top: 12 })

        // 搜索（名称/主机/用户名，跨分组）
        TextInput({ text: this.searchText, placeholder: t('mob.home.search.ph') })
          .height(40)
          .fontSize(14)
          .borderRadius(12)
          .backgroundColor(this.tk().panel)
          .fontColor(this.tk().txt)
          .placeholderColor(this.tk().sub)
          .margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD })
          .onChange((v: string) => {
            this.searchText = v;
          })

        // 收藏横滑 chips
        Column() {
          FavChips({
            onPick: (c: ConnEntry): void => this.goConnect(c)
          })
        }
        .margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD })

        Divider().color(this.tk().line).margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD })

        // 分组树 / 搜索结果
        Scroll() {
          Column({ space: 4 }) {
            if (this.searchText.trim().length > 0) {
              if (this.filtered().length === 0) {
                Text(t('mob.home.empty'))
                  .fontSize(13)
                  .fontColor(this.tk().sub)
                  .width('100%')
                  .textAlign(TextAlign.Center)
                  .padding({ top: 40 })
              }
              ForEach(this.filtered(), (c: ConnEntry) => {
                Column() {
                  ConnectionCard({
                    conn: c,
                    onConnect: (x: ConnEntry): void => this.goConnect(x),
                    onMenu: (x: ConnEntry): void => this.connMenu(x)
                  })
                }
                .margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD, bottom: 4 })
              }, (c: ConnEntry) => `${c.id}:${c.lastTs}`)
            } else if (Store.conns.length === 0) {
              this.emptyState()
            } else {
              Column() {
                GroupList({
                  onConnect: (x: ConnEntry): void => this.goConnect(x),
                  onConnMenu: (x: ConnEntry): void => this.connMenu(x),
                  onGroupMenu: (g: GroupEntry): void => this.groupMenu(g)
                })
              }
              .margin({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD })
            }
            Blank().height(96)
          }
          .width('100%')
        }
        .layoutWeight(1)
        .scrollBar(BarState.Auto)
        .align(Alignment.Top)
      }
      .width('100%')
      .height('100%')

      // FAB 新建连接
      Button('＋')
        .width(56)
        .height(56)
        .fontSize(26)
        .fontColor('#ffffff')
        .type(ButtonType.Circle)
        .backgroundColor(this.tk().acc)
        .margin({ right: SZ_PAGE_PAD, bottom: 76 })
        .onClick(() => this.navStack.pushPathByName('ConnectForm', ''))

      // 弹层（覆盖层：移动到分组 / 分组重命名 / 蜂窝提醒 / 卡片动作菜单）
      if (this.menuOpen) {
        this.menuSheet()
      }
      if (this.moveOpen) {
        this.moveSheet()
      }
      if (this.renameOpen) {
        this.renameSheet()
      }
      if (this.cellOpen) {
        Row() {
          this.cellSheet()
        }
        .width('100%')
        .height('100%')
        .justifyContent(FlexAlign.Center)
        .backgroundColor('rgba(0,0,0,0.45)')
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.tk().bg)
  }

  /** 长按分组菜单：重命名 / 排序 / 改色 / 删除（方案 §5 M1） */
  private groupMenu(g: GroupEntry): void {
    promptAction.showActionMenu({
      title: g.name,
      buttons: [
        { text: tp('mob.group.rename'), color: this.tk().txt },
        { text: tp('mob.group.moveUp'), color: this.tk().txt },
        { text: tp('mob.group.moveDown'), color: this.tk().txt },
        { text: t('mob.group.color'), color: this.tk().txt },
        { text: t('mob.group.delete'), color: this.tk().bad }
      ]
    })
      .then((res: promptAction.ActionMenuSuccessResponse) => {
        if (res.index === 0) {
          this.renameGroupId = g.id;
          this.renameDraft = g.name;
          this.renameOpen = true;
        } else if (res.index === 1) {
          Store.moveGroup(g.id, -1);
        } else if (res.index === 2) {
          Store.moveGroup(g.id, 1);
        } else if (res.index === 3) {
          g.color = (g.color + 1) % GROUP_COLORS.length;
          Store.updateGroup(g);
        } else if (res.index === 4) {
          promptAction.showDialog({
            title: t('mob.group.delete'),
            message: t('mob.group.deleteHint'),
            buttons: [
              { text: t('mob.action.cancel'), color: this.tk().sub },
              { text: t('mob.action.delete'), color: this.tk().bad }
            ]
          }).then((d: promptAction.ShowDialogSuccessResponse) => {
            if (d.index === 1) {
              Store.deleteGroup(g.id);
              promptAction.showToast({ message: t('mob.toast.deleted'), duration: 1500 });
            }
          }).catch(() => {
          });
        }
      })
      .catch(() => {
      });
  }
}

/* M5 模板库（方案 §5）：模板卡片（名称/主机/来源时间）+ 用模板新建 /
 * 导出 .erdp-template（文件保存）+ 删除；右上导入模板包（文件选择）。
 * 凭据剥离语义：模板不携带密码（Store.saveAsTemplate 已保证）。 */

import { fileIo as fs } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { picker } from '@kit.CoreFileKit';
import { promptAction } from '@kit.ArkUI';
import { TemplateEntry, Store } from '../common/profile-store';
import { Rt } from '../common/session-runtime';
import { t } from '../common/i18n';
import { curTokens, SEM_BAD, SZ_PAGE_PAD , ThemeTokens} from '../common/design-tokens';

@Component
export struct TemplatesPage {
  @Consume('nav') navStack: NavPathStack;
  @StorageProp('store.rev') storeRev: number = 0;
  @StorageProp('i18n.rev') rev: number = 0;

  private tk(): ThemeTokens {
    return curTokens();
  }

  /** 用模板新建：预填一个新连接并进表单（编辑模式写入） */
  private useTemplate(tp: TemplateEntry): void {
    const c = Store.newConn(tp.name, tp.host, tp.port, tp.user, tp.resMode);
    c.groupId = '';
    Store.upsertConn(c);
    this.navStack.replacePathByName('ConnectForm', c.id);
  }

  private delTemplate(tp: TemplateEntry): void {
    promptAction.showDialog({
      title: t('mob.tpl.delete'),
      message: tp.name,
      buttons: [
        { text: t('mob.action.cancel'), color: this.tk().sub },
        { text: t('mob.action.delete'), color: SEM_BAD }
      ]
    }).then((res: promptAction.ShowDialogSuccessResponse) => {
      if (res.index === 1) {
        Store.deleteTemplate(tp.id);
        promptAction.showToast({ message: t('mob.toast.deleted'), duration: 1500 });
      }
    }).catch(() => {
    });
  }

  /** 导出 .erdp-template（DocumentSaveOptions → files 写入；凭据已剥离） */
  private exportTemplate(tp: TemplateEntry): void {
    try {
      const doc = new picker.DocumentSaveOptions();
      doc.fileSuffixChoices = ['.erdp-template'];
      const dp = new picker.DocumentViewPicker();
      dp.save(doc).then((uris: Array<string>) => {
        if (uris.length === 0) {
          return;
        }
        const body = JSON.stringify(tp, null, 2);
        const f = fs.openSync(uris[0], fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
        fs.writeSync(f.fd, body);
        fs.closeSync(f.fd);
        promptAction.showToast({ message: t('mob.transfer.exported', [tp.name]), duration: 2000 });
      }).catch(() => {
      });
    } catch (e) {
      promptAction.showToast({ message: `${(e as Error).message}`, duration: 2000 });
    }
  }

  /** 导入模板包（.erdp-template / JSON 多选） */
  private importTemplates(): void {
    try {
      const doc = new picker.DocumentSelectOptions();
      doc.maxSelectNumber = 5;
      const dp = new picker.DocumentViewPicker();
      dp.select(doc).then((uris: Array<string>) => {
        let n = 0;
        for (const uri of uris) {
          try {
            const f = fs.openSync(uri, fs.OpenMode.READ_ONLY);
            const stat = fs.statSync(f.fd);
            const buf = new ArrayBuffer(stat.size);
            fs.readSync(f.fd, buf);
            fs.closeSync(f.fd);
            const obj: object = JSON.parse(new util.TextDecoder('utf-8')
              .decodeToString(new Uint8Array(buf))) as object;
            const src = obj as TemplateEntry;
            if (typeof src.host === 'string' && src.host.length > 0) {
              const tp: TemplateEntry = {
                id: `t_${Date.now().toString(36)}${n}`,
                name: typeof src.name === 'string' && src.name.length > 0 ? src.name : src.host,
                host: src.host,
                port: typeof src.port === 'number' ? src.port : 3389,
                user: typeof src.user === 'string' ? src.user : '',
                resMode: typeof src.resMode === 'string' ? src.resMode : '720p',
                src: 'import', ts: Date.now()
              };
              Store.addTemplate(tp);
              n++;
            }
          } catch (e2) {
            // 单文件损坏跳过
          }
        }
        promptAction.showToast({
          message: n > 0 ? t('mob.tpl.imported') : t('mob.transfer.badjson'),
          duration: 2000
        });
      }).catch(() => {
      });
    } catch (e) {
    }
  }

  build() {
    Column({ space: 10 }) {
      // 顶栏
      Row({ space: 8 }) {
        Text('←')
          .fontSize(20)
          .fontColor(this.tk().txt)
          .width(40)
          .height(40)
          .textAlign(TextAlign.Center)
          .onClick(() => this.navStack.pop())
        Text(t('mob.tpl.title'))
          .fontSize(17)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.tk().txt)
          .layoutWeight(1)
        Text(t('mob.tpl.import'))
          .fontSize(13)
          .fontColor(this.tk().acc)
          .padding({ left: 10, right: 10, top: 8, bottom: 8 })
          .onClick(() => this.importTemplates())
      }
      .width('100%')

      if (Store.templates.length === 0) {
        Column({ space: 8 }) {
          Text('📋').fontSize(40)
          Text(t('mob.tpl.empty'))
            .fontSize(13)
            .fontColor(this.tk().sub)
            .textAlign(TextAlign.Center)
            .width('86%')
        }
        .width('100%')
        .padding({ top: 90 })
      } else {
        List({ space: 10 }) {
          ForEach(Store.templates, (tp: TemplateEntry) => {
            ListItem() {
              Column({ space: 8 }) {
                Row({ space: 8 }) {
                  Text(tp.name)
                    .fontSize(15)
                    .fontWeight(FontWeight.Medium)
                    .fontColor(this.tk().txt)
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                    .layoutWeight(1)
                  Text(this.fmtTs(tp.ts))
                    .fontSize(11)
                    .fontColor(this.tk().sub)
                }
                .width('100%')
                Text(`${tp.host}:${tp.port} · ${tp.user.length > 0 ? tp.user : '—'} · ${tp.resMode}`)
                  .fontSize(12)
                  .fontColor(this.tk().sub)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                Row({ space: 8 }) {
                  Button() {
                    Text(t('mob.tpl.use'))
                      .fontSize(13)
                      .maxFontSize(13)
                      .minFontSize(11)
                      .maxLines(1)
                      .fontColor('#ffffff')
                  }
                  .layoutWeight(1)
                  .height(38)
                  .backgroundColor(this.tk().acc)
                  .onClick(() => this.useTemplate(tp))
                  Button() {
                    Text(t('mob.tpl.export'))
                      .fontSize(13)
                      .maxFontSize(13)
                      .minFontSize(11)
                      .maxLines(1)
                      .fontColor(this.tk().txt)
                  }
                  .layoutWeight(1.4)
                  .height(38)
                  .backgroundColor(this.tk().panel2)
                  .onClick(() => this.exportTemplate(tp))
                  Button() {
                    Text(t('mob.action.delete'))
                      .fontSize(13)
                      .maxFontSize(13)
                      .minFontSize(11)
                      .maxLines(1)
                      .fontColor(SEM_BAD)
                  }
                  .layoutWeight(0.8)
                  .height(38)
                  .backgroundColor(this.tk().panel2)
                  .onClick(() => this.delTemplate(tp))
                }
                .width('100%')
              }
              .width('100%')
              .padding(12)
              .borderRadius(14)
              .backgroundColor(this.tk().panel)
            }
          }, (tp: TemplateEntry) => `${tp.id}:${tp.name}:${Store.templates.length}`)
        }
        .width('100%')
        .layoutWeight(1)
        .padding({ left: SZ_PAGE_PAD, right: SZ_PAGE_PAD })
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.tk().bg)
  }

  private fmtTs(ts: number): string {
    const d = new Date(ts);
    const p = (n: number): string => n < 10 ? `0${n}` : `${n}`;
    return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
}


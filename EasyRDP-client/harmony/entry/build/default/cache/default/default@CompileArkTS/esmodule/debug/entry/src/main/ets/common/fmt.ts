import { t } from "@bundle:cn.easyrdp.client/entry/ets/common/i18n";
/** 命名占位替换：tkv('imp.done', m) 其中 m = {'a':'3','s':'1',...} */
export function tkv(key: string, vars: Map<string, string>): string {
    let s: string = t(key);
    vars.forEach((v: string, k: string) => {
        s = s.split(`{${k}}`).join(v);
    });
    return s;
}
/** 键值对构造（kvs(['a','3','s','1']) → {a:3, s:1}） */
export function kvs(pairs: string[]): Map<string, string> {
    const m: Map<string, string> = new Map();
    for (let i = 0; i + 1 < pairs.length; i += 2) {
        m.set(pairs[i], pairs[i + 1]);
    }
    return m;
}
/** .rdp 批量导入结果行（imp.done：成功{a} 跳过{s} 覆盖{o} 失败{f}） */
export function impDone(added: number, skipped: number, overwritten: number, failed: number): string {
    const m: Map<string, string> = new Map();
    m.set('a', `${added}`);
    m.set('s', `${skipped}`);
    m.set('o', `${overwritten}`);
    m.set('f', `${failed}`);
    return tkv('imp.done', m);
}
/** 勾选计数行（imp.count：已选 {n} / 共 {total} 条） */
export function impCount(sel: number, total: number): string {
    const m: Map<string, string> = new Map();
    m.set('n', `${sel}`);
    m.set('total', `${total}`);
    return tkv('imp.count', m);
}
/** 字数校验行（fb.count.ok：当前 {c} 个字符 …） */
export function fbCountOk(n: number): string {
    const m: Map<string, string> = new Map();
    m.set('c', `${n}`);
    return tkv('fb.count.ok', m);
}
/** 字节数 → 人类可读流量（B/KB/MB/GB；语言无关） */
export function bytesText(b: number): string {
    if (b < 1024) {
        return `${Math.round(b)} B`;
    }
    const kb = b / 1024;
    if (kb < 1024) {
        return `${kb.toFixed(1)} KB`;
    }
    const mb = kb / 1024;
    if (mb < 1024) {
        return `${mb.toFixed(1)} MB`;
    }
    return `${(mb / 1024).toFixed(2)} GB`;
}

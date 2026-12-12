const fs=require("fs"),path=require("path");
const dir="resources/rawfile/i18n";
const langs=["zh-CN","zh-TW","en","ko"];
const maps={};
for(const l of langs){
  const p=path.join(dir,l+".json");
  try{ maps[l]=JSON.parse(fs.readFileSync(p,"utf8")); }
  catch(e){ console.log("JSON PARSE FAIL",l,e.message); process.exit(1); }
  console.log(l,"keys=",Object.keys(maps[l]).length);
}
// key 集一致性
const base=Object.keys(maps["zh-CN"]).sort();
for(const l of langs.slice(1)){
  const k=Object.keys(maps[l]).sort();
  const miss=base.filter(x=>!k.includes(x)), extra=k.filter(x=>!base.includes(x));
  console.log(l,"missing=",miss.length,miss.slice(0,8),"extra=",extra.length,extra.slice(0,8));
}
// 收集 ets 中的 t('...') / t("...") 字面量
const refs=new Set();
function walk(d){ for(const f of fs.readdirSync(d)){ const p=path.join(d,f); const st=fs.statSync(p);
  if(st.isDirectory()) walk(p); else if(p.endsWith(".ets")){
    const src=fs.readFileSync(p,"utf8");
    for(const m of src.matchAll(/\bt\(\s*['"]([a-zA-Z][\w.]*)['"]/g)) refs.add(m[1]);
  }}}
walk("ets");
const missing=[...refs].filter(k=>!(k in maps["zh-CN"]));
console.log("referenced keys:",refs.size,"missing in zh-CN:",missing.length);
if(missing.length) console.log(missing.sort().join("\n"));

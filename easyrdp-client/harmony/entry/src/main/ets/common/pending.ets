/* 待并入桌面词典的新词条（本轮新增 UI 文案的"自带四语兜底表"）。
 *
 * 纪律：harmony 侧禁止直接改四语字典（rawfile/i18n/*.json 与 common/i18n.ets 的
 * FALLBACK 由桌面字典脚本统一生成，改动会被下次生成覆盖）。新增文案处理分两层：
 *   ① 能复用桌面既有 key 的一律复用（imp.* / form.* / mob.* 等，见各页面）；
 *   ② 确实没有对应 key 的，登记在本文件并给出四语建议值——查询时**词典优先**：
 *      I18n.lookup 命中就用词典值（lead 把 key 并入字典后自动生效、无需改本文件），
 *      未命中才用本表兜底（保证零裸 key、四语即时可用）。
 * 交付报告中同步列出这些 key + 四语值，供 lead 一次性并入桌面字典。
 */

import { I18n } from './i18n';

/** 四语建议值 */
export interface Quad {
  zhCN: string;
  zhTW: string;
  en: string;
  ko: string;
}

function quad(zhCN: string, zhTW: string, en: string, ko: string): Quad {
  const q: Quad = { zhCN: zhCN, zhTW: zhTW, en: en, ko: ko };
  return q;
}

let cache: Map<string, Quad> | null = null;

function table(): Map<string, Quad> {
  const m: Map<string, Quad> = new Map();
  // ── 生物识别锁（§7-4）──
  m.set('mob.bio.denied', quad(
    '身份校验未通过，已取消本次操作', '身分驗證未通過，已取消本次操作',
    'Identity verification failed; the action was cancelled',
    '신원 확인에 실패하여 작업을 취소했습니다'));
  m.set('mob.bio.confirmReason', quad(
    '验证身份以继续', '驗證身分以繼續', 'Verify your identity to continue', '계속하려면 신원을 확인하세요'));
  m.set('mob.bio.unavailable', quad(
    '本机未录入指纹/面容，将使用锁屏密码校验', '本機未錄入指紋/面容，將使用鎖屏密碼驗證',
    'No fingerprint or face enrolled; screen-lock password will be used',
    '지문/얼굴이 등록되어 있지 않아 화면 잠금 비밀번호로 확인합니다'));
  // ── 剪贴板/复制凭据 ──
  m.set('mob.toast.copied', quad(
    '已复制到剪贴板', '已複製到剪貼簿', 'Copied to clipboard', '클립보드에 복사했습니다'));
  m.set('mob.toast.copyFail', quad(
    '复制失败：剪贴板不可用', '複製失敗：剪貼簿不可用',
    'Copy failed: clipboard unavailable', '복사 실패: 클립보드를 사용할 수 없습니다'));
  // ── 分组重命名/排序（§5 M1）──
  m.set('mob.group.rename', quad(
    '重命名分组', '重新命名群組', 'Rename group', '그룹 이름 변경'));
  m.set('mob.group.renamePh', quad(
    '分组名称', '群組名稱', 'Group name', '그룹 이름'));
  m.set('mob.group.moveUp', quad('上移', '上移', 'Move up', '위로 이동'));
  m.set('mob.group.moveDown', quad('下移', '下移', 'Move down', '아래로 이동'));
  // ── M2 网关/敲门/高级（§5 M2）──
  m.set('mob.gw.pasteParsed', quad(
    '已解析网关地址：{n}', '已解析閘道位址：{n}',
    'Gateway address parsed: {n}', '게이트웨이 주소 확인: {n}'));
  m.set('mob.gw.healthOk', quad(
    '网关可达（{n}）', '閘道可達（{n}）', 'Gateway reachable ({n})', '게이트웨이 연결 가능 ({n})'));
  m.set('mob.gw.fpPin', quad(
    '手动固定指纹', '手動固定指紋', 'Pin fingerprint manually', '지문 값 직접 고정'));
  m.set('mob.gw.fpPinned', quad(
    '指纹已固定', '指紋已固定', 'Fingerprint pinned', '지문 값이 고정되었습니다'));
  m.set('mob.gw.fpPh', quad(
    '粘贴或输入 SHA-256 指纹（AA:BB:…）', '貼上或輸入 SHA-256 指紋（AA:BB:…）',
    'Paste or type the SHA-256 fingerprint (AA:BB:…)', 'SHA-256 지문을 붙여넣거나 입력하세요 (AA:BB:…)'));
  m.set('mob.knock.importKnockd', quad(
    '导入 knockd.conf', '匯入 knockd.conf', 'Import knockd.conf', 'knockd.conf 가져오기'));
  m.set('mob.knock.imported', quad(
    '已导入敲门序列：{n}', '已匯入敲門序列：{n}',
    'Knock sequence imported: {n}', '노크 시퀀스를 가져왔습니다: {n}'));
  m.set('mob.knock.genSpa', quad(
    '随机生成 SPA 密钥', '隨機產生 SPA 金鑰', 'Generate SPA key', 'SPA 키 무작위 생성'));
  m.set('mob.form.adv.comboPreset', quad(
    '组合键预置（点击加入「我的组合键」）', '組合鍵預設（點擊加入「我的組合鍵」）',
    'Shortcut presets (tap to add to My shortcuts)', '단축키 프리셋(눌러서 내 단축키에 추가)'));
  m.set('mob.form.adv.resCustomW', quad('宽', '寬', 'Width', '너비'));
  m.set('mob.form.adv.resCustomH', quad('高', '高', 'Height', '높이'));
  // ── 组合键管理（§5 M7 / §6.5）──
  m.set('mob.combo.edit', quad('编辑', '編輯', 'Edit', '편집'));
  m.set('mob.combo.newTitle', quad(
    '新建组合键', '新增組合鍵', 'New shortcut', '새 단축키'));
  m.set('mob.combo.keyLabel', quad('主键', '主鍵', 'Main key', '주 키'));
  m.set('mob.combo.deleteConfirm', quad(
    '确定删除该组合键？', '確定刪除此組合鍵？', 'Delete this shortcut?', '이 단축키를 삭제할까요?'));
  // ── 导入导出中心（§5 M6）──
  m.set('mob.transfer.previewTitle', quad(
    '预览并选择要导入的连接', '預覽並選擇要匯入的連線',
    'Preview and select connections to import', '가져올 연결을 미리 보고 선택'));
  m.set('mob.transfer.resultTitle', quad(
    '导入结果', '匯入結果', 'Import result', '가져오기 결과'));
  m.set('mob.transfer.targetGroup', quad(
    '目标分组', '目標群組', 'Target group', '대상 그룹'));
  m.set('mob.transfer.selectAll', quad('全选', '全選', 'Select all', '전체 선택'));
  m.set('mob.transfer.exportRdp', quad(
    '导出 .rdp', '匯出 .rdp', 'Export .rdp', '.rdp 내보내기'));
  m.set('mob.transfer.share', quad('分享', '分享', 'Share', '공유'));
  m.set('mob.transfer.schemaErr', quad(
    'schema 校验失败（共 {n} 处问题）', 'schema 驗證失敗（共 {n} 處問題）',
    'Schema validation failed ({n} issues)', '스키마 검증 실패 ({n}건)'));
  m.set('mob.transfer.lineErr', quad(
    '第 {0} 项：{1}', '第 {0} 項：{1}', 'Item {0}: {1}', '{0}번 항목: {1}'));
  m.set('mob.transfer.pathErr', quad(
    '字段 {0}：{1}', '欄位 {0}：{1}', 'Field {0}: {1}', '필드 {0}: {1}'));
  m.set('mob.transfer.ok', quad('成功', '成功', 'OK', '성공'));
  m.set('mob.transfer.fail', quad('失败', '失敗', 'Failed', '실패'));
  m.set('mob.transfer.nothing', quad(
    '没有可导入的有效条目', '沒有可匯入的有效項目',
    'No valid entries to import', '가져올 수 있는 항목이 없습니다'));
  // ── 灾备包互通（§5 M6-4）──
  m.set('mob.backup.exported', quad(
    '灾备包已导出：{n}', '災備包已匯出：{n}',
    'Backup package exported: {n}', '백업 패키지를 내보냈습니다: {n}'));
  m.set('mob.backup.drSchema', quad(
    '（桌面可识别结构 easyrdpDrPackage）', '（桌面可辨識結構 easyrdpDrPackage）',
    '(desktop-recognizable easyrdpDrPackage structure)', '(데스크톱 인식 구조 easyrdpDrPackage)'));
  // ── 蜂窝提醒 / 流量估计（§7-6）──
  m.set('mob.cell.traffic', quad(
    '累计流量约 {n}', '累計流量約 {n}', 'Data used about {n}', '누적 데이터 약 {n}'));
  // ── 更新检查（§5 M7 更新）──
  m.set('mob.upgrade.checkFail', quad(
    '检查更新失败：{n}', '檢查更新失敗：{n}',
    'Update check failed: {n}', '업데이트 확인 실패: {n}'));
  m.set('mob.upgrade.checkingNow', quad(
    '正在检查更新…', '正在檢查更新…', 'Checking for updates…', '업데이트 확인 중…'));
  // ── 系统分享接入（§7-5）──
  m.set('mob.share.ready', quad(
    '已接收分享文件：{n}', '已接收分享檔案：{n}',
    'Shared file received: {n}', '공유 파일을 받았습니다: {n}'));
  cache = m;
  return m;
}

function tbl(): Map<string, Quad> {
  if (cache === null) {
    cache = table();
  }
  return cache;
}

/** 查词：词典优先（lead 并入后自动切换），未收录时用本模块四语兜底 */
export function tp(key: string, args?: string[]): string {
  const fromDict: string = I18n.lookup(key);
  let s: string = fromDict;
  if (fromDict === key) {
    const q: Quad | undefined = tbl().get(key);
    if (q !== undefined) {
      const lang: string = I18n.lang;
      s = lang === 'zh-TW' ? q.zhTW : (lang === 'en' ? q.en : (lang === 'ko' ? q.ko : q.zhCN));
    }
  }
  if (args !== undefined && args.length > 0) {
    for (let i = 0; i < args.length; i++) {
      s = s.split(`{${i}}`).join(args[i]);
      s = s.split('{n}').join(args[0]);
      s = s.split('{x}').join(args[0]);
      s = s.split('{v}').join(args[0]);
    }
  }
  return s;
}

/** 本模块登记的全部 key（交付报告/自检用） */
export function pendingKeys(): string[] {
  const out: string[] = [];
  tbl().forEach((_v: Quad, k: string) => {
    out.push(k);
  });
  return out;
}

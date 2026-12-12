param(
  [string]$Src  = 'B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\easyrdp-client\src\ui',
  [string]$SrcIndex = 'B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\easyrdp-client\src\index.html',
  [string]$Dst  = 'B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\easyrdp-client\src-tauri\gen\android\app\src\main\assets\ui',
  [string]$DstIndex = 'B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\easyrdp-client\src-tauri\gen\android\app\src\main\assets\index.html'
)
# Round-9 assets sync: copy src\ui\** + src\index.html -> android assets (build input only; src untouched).
$ErrorActionPreference = 'Stop'
$copied = 0; $diffs = @()
Get-ChildItem $Src -Recurse -File | ForEach-Object {
  $rel = $_.FullName.Substring($Src.Length).TrimStart('\')
  $tgt = Join-Path $Dst $rel
  $td  = Split-Path $tgt -Parent
  if (-not (Test-Path $td)) { New-Item -ItemType Directory -Path $td -Force | Out-Null }
  Copy-Item $_.FullName $tgt -Force
  $copied++
}
Copy-Item $SrcIndex $DstIndex -Force
$copied++
# verify: per-file SHA equality
$checked = 0
Get-ChildItem $Src -Recurse -File | ForEach-Object {
  $rel = $_.FullName.Substring($Src.Length).TrimStart('\')
  $tgt = Join-Path $Dst $rel
  $h1 = (Get-FileHash $_.FullName -Algorithm SHA256).Hash
  $h2 = (Get-FileHash $tgt -Algorithm SHA256).Hash
  $checked++
  if ($h1 -ne $h2) { $diffs += $rel }
}
$hi1 = (Get-FileHash $SrcIndex -Algorithm SHA256).Hash
$hi2 = (Get-FileHash $DstIndex -Algorithm SHA256).Hash
$checked++
if ($hi1 -ne $hi2) { $diffs += 'index.html' }
"COPIED=$copied"
"CHECKED=$checked"
"DIFFS=$($diffs.Count)"
if ($diffs.Count -gt 0) { "DIFF_FILES=" + ($diffs -join ','); exit 1 }
# newest mtime on both sides (proof of freshness)
$sMax = (Get-ChildItem $Src -Recurse -File | Sort-Object LastWriteTime -Descending)[0]
$dMax = (Get-ChildItem $Dst -Recurse -File | Sort-Object LastWriteTime -Descending)[0]
"SRC_NEWEST=$($sMax.Name) $($sMax.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss'))"
"DST_NEWEST=$($dMax.Name) $($dMax.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss'))"
'RESULT=SYNC_OK'
exit 0

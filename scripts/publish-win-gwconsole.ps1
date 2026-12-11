# publish-win-gwconsole.ps1 —— EasyRDP site publish via Windows OpenSSH (GW-CONSOLE-20261203)
# Same contract as deploy-token-list.sh / publish-gw-console-label-20261203.sh:
# webroot backup -> scp -> chown www:www + 644 -> smoke. ASCII-only source on purpose
# (PS5.1 reads BOM-less scripts as ANSI; the Chinese dir names are built from char codes).
$ErrorActionPreference = 'Stop'
$key  = Join-Path $env:TEMP 'k_ezssh_win'
# dir names: U+7F51 U+7AD9 U+7AEF = wang-zhan-duan(3 chars), U+4EA7 U+7269 = chan-wu(2 chars)
$wzdl = -join [char[]](0x7F51, 0x7AD9, 0x7AEF)
$cpw  = -join [char[]](0x4EA7, 0x7269)
$site = "B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\$wzdl\current\$cpw"
$h    = 'root@198.2.231.95'
$port = '22'
$web  = '/www/wwwroot/easyrdp.cn'
$stamp = Get-Date -Format 'yyyyMMddHHmm'
$sshArgs = @('-i', $key, '-p', $port, '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=10')
$files = @('admin.html', 'gw-admin-console.html', 'api/gateway/console.php', 'assets/data/site-updates.json')

foreach ($f in $files) {
  $src = Join-Path $site ($f -replace '/', '\')
  if (-not (Test-Path -LiteralPath $src)) { throw "missing source: $src" }
  $remote = "$web/$f"
  Write-Host "== $f =="
  & ssh @sshArgs $h "[ -f $remote ] && cp -a $remote $remote.bak-$stamp || true"
  if ($LASTEXITCODE -ne 0) { throw "backup ssh failed for $f" }
  & scp -q -i $key -P $port -o StrictHostKeyChecking=accept-new $src "${h}:$remote"
  if ($LASTEXITCODE -ne 0) { throw "scp failed for $f" }
  & ssh @sshArgs $h "chown www:www $remote && chmod 644 $remote && echo published: $f"
  if ($LASTEXITCODE -ne 0) { throw "perm ssh failed for $f" }
}
Write-Host "== server-side smoke =="
$py = 'import json;d=json.load(open("{0}"));print("current",d["current"]);t=open("{1}",encoding="utf-8").read();a=open("{2}",encoding="utf-8").read();s="\u7f51\u5173\u4ee3\u4e0b\u7ba1\u7406\u53f0";print("console_title_ok",s in t);print("admin_link_ok",s in a)'
$py = $py -f "$web/assets/data/site-updates.json", "$web/gw-admin-console.html", "$web/admin.html"
& ssh @sshArgs $h ("php -l $web/api/gateway/console.php | tail -1; python3 -c '" + $py + "'")
Write-Host "DONE EasyRDP publish-win"

param(
  [string]$Apk = 'B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\easyrdp-client\src-tauri\gen\android\app\build\outputs\apk\universal\release\app-universal-release.apk',
  [string]$So  = 'B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\easyrdp-client\src-tauri\gen\android\app\src\main\jniLibs\arm64-v8a\libeasyrdp_app_lib.so',
  [string]$Apksigner = 'B:\dev\android-sdk\build-tools\35.0.1\apksigner.bat'
)
# Round-7 verifier: READ-ONLY. Checks APK identity, signature CN, in-APK so equality, and 4 frontend markers.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Get-EntryBytes([System.IO.Compression.ZipArchive]$zip, [string]$name) {
  $e = $zip.GetEntry($name)
  if (-not $e) { return $null }
  $s = $e.Open(); $ms = New-Object System.IO.MemoryStream
  $s.CopyTo($ms); $s.Close(); $b = $ms.ToArray(); $ms.Close()
  return $b
}
function Count-Lit([string]$text, [string]$lit) {
  if ($null -eq $text) { return -1 }
  return ([regex]::Matches($text, [regex]::Escape($lit))).Count
}

$fail = New-Object System.Collections.ArrayList

# ---- 1. artifact identity ----
$af = Get-Item $Apk
$ah = (Get-FileHash $Apk -Algorithm SHA256).Hash
$si = Get-Item $So
$sh = (Get-FileHash $So -Algorithm SHA256).Hash
"APK_PATH=$Apk"
"APK_SHA256=$ah"
"APK_SHA16=$($ah.Substring(0,16))"
"APK_SIZE=$($af.Length)"
"APK_MTIME=$($af.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss'))"
"SO_SHA256=$sh"
"SO_SHA16=$($sh.Substring(0,16))"
"SO_SIZE=$($si.Length)"
"SO_MTIME=$($si.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss'))"

# ---- 2. signature ----
$sigOut = & $Apksigner verify --print-certs --verbose $Apk 2>&1 | Out-String
$cnLine = ($sigOut -split "`r?`n" | Where-Object { $_ -match 'certificate DN' } | Select-Object -First 1)
"APKSIGNER_DN=$($cnLine -replace 'Signer #1 certificate DN:\s*','' )"
$cnOk = $sigOut -match 'CN=Trae Apps'
"SIG_CN_TRAE=$cnOk"
if (-not $cnOk) { [void]$fail.Add('sig_cn') }
$v2 = $sigOut -match 'Verified using v2 scheme \(APK Signature Scheme v2\): true'
"SIG_V2_OK=$v2"

# ---- 3. in-APK so vs source so ----
$zip = [System.IO.Compression.ZipFile]::OpenRead($Apk)
$ab = Get-EntryBytes $zip 'lib/arm64-v8a/libeasyrdp_app_lib.so'
$same = $false
if ($ab) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  $ih = ([BitConverter]::ToString($sha.ComputeHash($ab)) -replace '-','')
  $same = ($ih -eq $sh)
  "APK_SO_SHA16=$($ih.Substring(0,16))"
  "APK_SO_SIZE=$($ab.Length)"
} else { "APK_SO_SHA16=NOT_FOUND" }
"SAME_SHA=$same"
if (-not $same) { [void]$fail.Add('same_sha') }

# ---- 4. four content hits ----
$appTxt   = [System.Text.Encoding]::UTF8.GetString((Get-EntryBytes $zip 'assets/ui/mobile/app.js'))
$canTxt   = [System.Text.Encoding]::UTF8.GetString((Get-EntryBytes $zip 'assets/ui/mobile/canvas.js'))
$cssTxt   = [System.Text.Encoding]::UTF8.GetString((Get-EntryBytes $zip 'assets/ui/mobile/mobile.css'))
$hits = [ordered]@{}
$hits['appjs_b1212d'] = Count-Lit $appTxt 'b1212d'
$hits['canvas_toSessionSafe'] = Count-Lit $canTxt 'toSessionSafe'
$hits['css_keep_all'] = Count-Lit $cssTxt 'keep-all'
$dictTotal = 0
foreach ($lg in @('en','ko','zh-CN','zh-TW')) {
  $dt = Get-EntryBytes $zip ("assets/ui/i18n-dict-{0}.js" -f $lg)
  $n = if ($dt) { Count-Lit ([System.Text.Encoding]::UTF8.GetString($dt)) 'mob.fg.needPerm' } else { -1 }
  $hits["dict_$($lg)_needPerm"] = $n
  if ($n -gt 0) { $dictTotal++ }
}
$zip.Dispose()
foreach ($k in $hits.Keys) { "HIT_$k=$($hits[$k])" }
"DICT_WITH_NEEDPERM=$dictTotal/4"
if ($hits['appjs_b1212d'] -lt 1) { [void]$fail.Add('appjs_b1212d') }
if ($hits['canvas_toSessionSafe'] -lt 1) { [void]$fail.Add('canvas_toSessionSafe') }
if ($hits['css_keep_all'] -lt 1) { [void]$fail.Add('css_keep_all') }
if ($dictTotal -lt 4) { [void]$fail.Add('dict_needPerm') }

"---"
if ($fail.Count -eq 0) { "VERDICT=PASS" ; exit 0 } else { "VERDICT=FAIL failed=" + ($fail -join ','); exit 1 }

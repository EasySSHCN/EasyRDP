param(
  [string]$Apk = 'B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\easyrdp-client\src-tauri\gen\android\app\build\outputs\apk\universal\release\app-universal-release.apk',
  [string]$So  = 'B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\easyrdp-client\src-tauri\gen\android\app\src\main\jniLibs\arm64-v8a\libeasyrdp_app_lib.so',
  [string]$Apksigner = 'B:\dev\android-sdk\build-tools\35.0.1\apksigner.bat',
  [string]$TmpDir = 'B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\tmp\apk8-dex'
)
# Round-8 verifier: READ-ONLY. APK identity, signature CN, in-APK so equality,
# assets markers (b1212e / m-card-addr / mob.notif.deniedHint) and DEX-side
# confirmation of Kotlin requestNotificationPermissionAtStartup.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Get-EntryBytes([System.IO.Compression.ZipArchive]$zip, [string]$name) {
  $e = $zip.GetEntry($name); if (-not $e) { return $null }
  $s = $e.Open(); $ms = New-Object System.IO.MemoryStream
  $s.CopyTo($ms); $s.Close(); $b = $ms.ToArray(); $ms.Close(); return $b
}
function Count-Lit([string]$text, [string]$lit) {
  if ($null -eq $text) { return -1 }
  return ([regex]::Matches($text, [regex]::Escape($lit))).Count
}
# byte-level literal count (dex strings are MUTF-8; ASCII literals appear verbatim)
function Count-Bytes([byte[]]$bytes, [string]$lit) {
  if (-not $bytes) { return -1 }
  $needle = [System.Text.Encoding]::UTF8.GetBytes($lit)
  $hits = 0; $limit = $bytes.Length - $needle.Length
  for ($i = 0; $i -le $limit; $i++) {
    if ($bytes[$i] -ne $needle[0]) { continue }
    $ok = $true
    for ($j = 1; $j -lt $needle.Length; $j++) { if ($bytes[$i+$j] -ne $needle[$j]) { $ok = $false; break } }
    if ($ok) { $hits++ }
  }
  return $hits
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
"APKSIGNER_DN=$($cnLine -replace 'Signer #1 certificate DN:\s*','')"
$cnOk = $sigOut -match 'CN=Trae Apps'
"SIG_CN_TRAE=$cnOk"
if (-not $cnOk) { [void]$fail.Add('sig_cn') }
"SIG_V2_OK=$($sigOut -match 'Verified using v2 scheme.*: true')"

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

# ---- 4. assets markers ----
$appTxt = [System.Text.Encoding]::UTF8.GetString((Get-EntryBytes $zip 'assets/ui/mobile/app.js'))
$cssTxt = [System.Text.Encoding]::UTF8.GetString((Get-EntryBytes $zip 'assets/ui/mobile/mobile.css'))
$hits = [ordered]@{}
$hits['appjs_b1212e'] = Count-Lit $appTxt 'b1212e'
$hits['appjs_b1212d'] = Count-Lit $appTxt 'b1212d'
$hits['css_m_card_addr'] = Count-Lit $cssTxt 'm-card-addr'
$dictTotal = 0
foreach ($lg in @('en','ko','zh-CN','zh-TW')) {
  $dt = Get-EntryBytes $zip ("assets/ui/i18n-dict-{0}.js" -f $lg)
  $n = if ($dt) { Count-Lit ([System.Text.Encoding]::UTF8.GetString($dt)) 'mob.notif.deniedHint' } else { -1 }
  $hits["dict_$($lg)_deniedHint"] = $n
  if ($n -gt 0) { $dictTotal++ }
}

# manifest: POST_NOTIFICATIONS declared
$mfb = Get-EntryBytes $zip 'AndroidManifest.xml'
$manifestNotif = Count-Bytes $mfb 'POST_NOTIFICATIONS'
"MANIFEST_POST_NOTIFICATIONS_HITS=$manifestNotif"

# ---- 5. DEX side: Kotlin method present ----
if (Test-Path $TmpDir) { Remove-Item $TmpDir -Recurse -Force }
New-Item -ItemType Directory -Path $TmpDir -Force | Out-Null
$dexNames = @()
foreach ($e in $zip.Entries) {
  if ($e.FullName -match '^classes[0-9]*\.dex$') { $dexNames += $e.FullName }
}
$dexTotal = 0
$dexNotifPerm = 0
$dexBridgeMethod = 0
foreach ($dn in $dexNames) {
  $out = Join-Path $TmpDir $dn
  [System.IO.File]::WriteAllBytes($out, (Get-EntryBytes $zip $dn))
  $bytes = [System.IO.File]::ReadAllBytes($out)
  $c1 = Count-Bytes $bytes 'requestNotificationPermissionAtStartup'
  $c2 = Count-Bytes $bytes 'ensureNotificationPermission'
  $c3 = Count-Bytes $bytes 'easyrdp:notifPerm'
  $dexTotal += $c1; $dexBridgeMethod += $c2; $dexNotifPerm += $c3
  "DEX_$($dn): requestNotificationPermissionAtStartup=$c1 ensureNotificationPermission=$c2 notifPermEvent=$c3 size=$($bytes.Length)"
}
$zip.Dispose()

foreach ($k in $hits.Keys) { "HIT_$k=$($hits[$k])" }
"DICT_WITH_DENIEDHINT=$dictTotal/4"
"DEX_METHOD_REQUEST_AT_STARTUP_TOTAL=$dexTotal"
"DEX_ENSURE_NOTIFICATION_TOTAL=$dexBridgeMethod"
"DEX_EVENT_NOTIFPERM_TOTAL=$dexNotifPerm"

if ($hits['appjs_b1212e'] -lt 1) { [void]$fail.Add('appjs_b1212e') }
if ($hits['css_m_card_addr'] -lt 1) { [void]$fail.Add('css_m_card_addr') }
if ($dictTotal -lt 4) { [void]$fail.Add('dict_deniedHint') }
if ($dexTotal -lt 1) { [void]$fail.Add('dex_requestNotificationPermissionAtStartup') }

"---"
if ($fail.Count -eq 0) { "VERDICT=PASS"; exit 0 } else { "VERDICT=FAIL failed=" + ($fail -join ','); exit 1 }

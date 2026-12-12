param(
  [string]$Apk = 'B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\easyrdp-client\src-tauri\gen\android\app\build\outputs\apk\universal\release\app-universal-release.apk',
  [string]$So  = 'B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\easyrdp-client\src-tauri\gen\android\app\src\main\jniLibs\arm64-v8a\libeasyrdp_app_lib.so',
  [string]$Apksigner = 'B:\dev\android-sdk\build-tools\35.0.1\apksigner.bat'
)
# Round-9 verifier (READ-ONLY): APK sha/size/mtime, signature CN, in-APK so == source so,
# assets markers: app.js 'b1212f' / mobile.css 'min-height:56px' (+equivalents) / 'm-card-addr'.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Get-EntryBytes($zip, [string]$name) {
  $e = $zip.GetEntry($name); if (-not $e) { return $null }
  $s = $e.Open(); $ms = New-Object System.IO.MemoryStream
  $s.CopyTo($ms); $s.Close(); $b = $ms.ToArray(); $ms.Close(); return $b
}
function Count-Lit($text, [string]$lit) {
  if ($null -eq $text) { return -1 }
  return ([regex]::Matches($text, [regex]::Escape($lit))).Count
}
function Get-EntryText($zip, [string]$name) {
  $b = Get-EntryBytes $zip $name
  if (-not $b) { return $null }
  return [System.Text.Encoding]::UTF8.GetString($b)
}

$fail = New-Object System.Collections.ArrayList

$af = Get-Item $Apk
$ah = (Get-FileHash $Apk -Algorithm SHA256).Hash
$si = Get-Item $So
$sh = (Get-FileHash $So -Algorithm SHA256).Hash
"APK_PATH=$($af.FullName)"
"APK_SHA256=$ah"
"APK_SHA16=$($ah.Substring(0,16))"
"APK_SIZE=$($af.Length)"
"APK_MTIME=$($af.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss'))"
"SO_PATH=$($si.FullName)"
"SO_SHA256=$sh"
"SO_SHA16=$($sh.Substring(0,16))"
"SO_SIZE=$($si.Length)"
"SO_MTIME=$($si.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss'))"

# 1) signature
$sigOut = & $Apksigner verify --print-certs --verbose $Apk 2>&1 | Out-String
$dnLine = ($sigOut -split "`r?`n" | Where-Object { $_ -match 'Signer #1 certificate DN' } | Select-Object -First 1)
"APKSIGNER_DN=$($dnLine -replace '.*certificate DN:\s*','')"
$cnOk = $sigOut -match 'CN=Trae Apps'
"SIG_CN_TRAE=$cnOk"
if (-not $cnOk) { [void]$fail.Add('sig_cn') }
"SIG_V2_TRUE=$($sigOut -match 'Verified using v2 scheme \(APK Signature Scheme v2\): true')"

# 2) in-APK so vs source so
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

# 3) assets markers
$appTxt = Get-EntryText $zip 'assets/ui/mobile/app.js'
$cssTxt = Get-EntryText $zip 'assets/ui/mobile/mobile.css'
$h = [ordered]@{}
$h['appjs_b1212f']       = Count-Lit $appTxt 'b1212f'
$h['appjs_b1212e']       = Count-Lit $appTxt 'b1212e'
$h['css_minheight56']    = Count-Lit $cssTxt 'min-height: 56px'
$h['css_m_card_addr']    = Count-Lit $cssTxt 'm-card-addr'
$h['css_flex_0_0_auto']  = Count-Lit $cssTxt 'flex: 0 0 auto'
$h['css_box_sizing_bb']  = Count-Lit $cssTxt 'box-sizing: border-box'
$h['css_content_minh0']  = Count-Lit $cssTxt 'min-height: 0'
# form-actions block context (proof of the actual rule, not just a token)
$idx = $cssTxt.IndexOf('#mob-root .form-actions {')
if ($idx -ge 0) {
  $blk = $cssTxt.Substring($idx, [Math]::Min(320, $cssTxt.Length - $idx))
  "FORM_ACTIONS_BLOCK=" + (($blk -split "`r?`n" | ForEach-Object { $_.Trim() }) -join ' ~ ')
} else { "FORM_ACTIONS_BLOCK=NOT_FOUND"; [void]$fail.Add('form_actions_block') }

foreach ($k in $h.Keys) { "HIT_$k=$($h[$k])" }
$zip.Dispose()

$markerOk = ($h['appjs_b1212f'] -ge 1)
$cssOk    = ($h['css_minheight56'] -ge 1) -and ($h['css_m_card_addr'] -ge 1)
"M01_appjs_b1212f=$markerOk"
"M02_css_minheight56_and_mcardaddr=$cssOk"
if (-not $markerOk) { [void]$fail.Add('appjs_b1212f') }
if (-not $cssOk)    { [void]$fail.Add('css_minheight56/m_card_addr') }

"---"
if ($fail.Count -eq 0) { "VERDICT=PASS"; exit 0 } else { "VERDICT=FAIL failed=" + ($fail -join ',') ; exit 1 }

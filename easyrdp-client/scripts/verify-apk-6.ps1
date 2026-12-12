param()
$ErrorActionPreference = "Stop"
$c = "B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\easyrdp-client"
$apk = "$c\src-tauri\gen\android\app\build\outputs\apk\universal\release\app-universal-release.apk"
$so  = "$c\src-tauri\gen\android\app\src\main\jniLibs\arm64-v8a\libeasyrdp_app_lib.so"

Add-Type -AssemblyName System.IO.Compression.FileSystem

function Get-EntryBytes([System.IO.Compression.ZipArchive]$zip, [string]$name) {
    $e = $zip.GetEntry($name)
    if (-not $e) { return $null }
    $s = $e.Open()
    $ms = New-Object System.IO.MemoryStream
    $s.CopyTo($ms)
    $s.Close()
    $b = $ms.ToArray()
    $ms.Close()
    return $b
}

$af = Get-Item $apk
$ah = (Get-FileHash $apk -Algorithm SHA256).Hash
$sh = (Get-FileHash $so -Algorithm SHA256).Hash
"APK_PATH=$apk"
"APK_SHA256=$ah"
"APK_SHA16=$($ah.Substring(0,16))"
"APK_SIZE=$($af.Length)"
"APK_MTIME=$($af.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss'))"
"SO_SHA256=$sh"
"SO_SHA16=$($sh.Substring(0,16))"
"SO_SIZE=$((Get-Item $so).Length)"

$zip = [System.IO.Compression.ZipFile]::OpenRead($apk)
$ab = Get-EntryBytes $zip "lib/arm64-v8a/libeasyrdp_app_lib.so"
if ($ab) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    $ih = ([BitConverter]::ToString($sha.ComputeHash($ab)) -replace '-', '')
    "APK_SO_SHA256=$ih"
    "APK_SO_SIZE=$($ab.Length)"
    "SAME_SHA=$(($ih -eq $sh))"
} else { "APK_SO_SHA256=NOT_FOUND" }

$appj = Get-EntryBytes $zip "assets/ui/mobile/app.js"
$canj = Get-EntryBytes $zip "assets/ui/mobile/canvas.js"
$txt = [System.Text.Encoding]::UTF8.GetString($appj)
$ctx = [System.Text.Encoding]::UTF8.GetString($canj)
"APPJS_LEN=$($txt.Length)"
"CANVASJS_LEN=$($ctx.Length)"
"HIT_appjs_b1212c=$(([regex]::Matches($txt,'b1212c')).Count)"
"HIT_appjs_b1212b=$(([regex]::Matches($txt,'b1212b')).Count)"
"HIT_canvasjs_age=$(([regex]::Matches($ctx,'age=')).Count)"
"HIT_canvasjs_noframe=$(([regex]::Matches($ctx,'noframe')).Count)"
"HIT_canvasjs_b1212c=$(([regex]::Matches($ctx,'b1212c')).Count)"
"HIT_appjs_frames=$(([regex]::Matches($txt,'frames')).Count)"
$zip.Dispose()

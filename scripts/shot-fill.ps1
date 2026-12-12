# shot-fill.ps1 —— 真机截图「非黑占比」复核脚本（LEAD 判据：5s≥50%、10s≥90%）
# 为什么需要它：手机端「首进画布铺满慢」必须量化才能判定。判据统一为
#   r+g+b > 24 视为非黑；默认每 3 像素取 1 点采样，可 -Stride 调整。
# 编码约定（血泪教训）：PowerShell 5.1 用 GBK 解码无 BOM 文件——中文注释里的
#   多字节序列会吞掉行尾换行、把下一行代码并入注释，实测导致判据恒真。
#   故本文件必须存为 **UTF-8 带 BOM**，脚本启动时自检前三字节。
# 用法：powershell -ExecutionPolicy Bypass -File scripts\shot-fill.ps1 -Path shot.png [-CropTopPx 96] [-CropBottomPx 120] [-Stride 3]
# 输出：fill=45.7% pixels=171072 nonblack=78123 size=1152x2376
<#
.SYNOPSIS
  Count the non-black pixel ratio (fill%) of a device screenshot (PNG / JPEG).

.DESCRIPTION
  WHY THIS METRIC (Chinese rationale: verification/mobile-ui-20261211/FILL-REPORT.md):
  LEAD judges "did the canvas actually light up" by pixels -- non-black ratio >= 50%
  at 5s and >= 90% at 10s after connect (that is how the D1 all-black screen was
  called). The phone side paints fill% into the in-canvas diagnostic overlay
  (easyrdp-client/src/ui/mobile/canvas.js, computeFillPercent). Recomputing the same
  number on the PC from the screenshot is what makes the reading reproducible
  evidence, so this script applies the identical rule to a saved screenshot.

  RULE (identical to canvas.js): a sampled point is non-black when r + g + b > 24.
  Rows/columns are sampled with -Stride (default 4; a 1152x2376 shot = 171,072
  points, finishes in about a second). -CropTopPx / -CropBottomPx drop the system
  status bar / navigation bar so the clock and signal icons are not counted as
  "picture is up". Pixels come through one GDI+ LockBits copy into a byte[],
  not per-point GetPixel (270k GetPixel calls take tens of seconds).

  OUTPUT CONTRACT (always one line, 4 fields, easy to grep):
    fill=<pct>% pixels=<sampled> nonblack=<nonblack> size=<WxH>
  Failures exit 1 with an explicit message; this script never reports a silent 0%.

  ENCODING NOTE -- DO NOT "FIX" BY ADDING CHINESE HERE:
  this file is UTF-8 WITHOUT BOM by convention. Windows PowerShell 5.1 decodes
  BOM-less scripts with the ANSI codepage (GBK on zh-CN). Chinese *string literals*
  then break the parse, and Chinese *comments* are worse: a dangling multi-byte
  sequence swallows the following newline, so the next code line is silently
  absorbed into the comment (measured 2026-12-11: output became "fill=%" with
  nonblack == pixels). Keep every byte in this file ASCII; put prose in the report.

.PARAMETER Path
  Screenshot path (.png / .jpg / .jpeg / .bmp -- anything System.Drawing decodes).

.PARAMETER CropTopPx
  Rows to drop from the top (status bar). Default 0.

.PARAMETER CropBottomPx
  Rows to drop from the bottom (navigation bar / gesture bar). Default 0.

.PARAMETER Stride
  Sampling stride: take 1 point every N pixels. Default 4, must be >= 1.

.EXAMPLE
  .\shot-fill.ps1 -Path .\A14-canvas.png
  fill=42.7% pixels=171072 nonblack=73051 size=1152x2376

.EXAMPLE
  .\shot-fill.ps1 -Path .\A12-blank.png -CropTopPx 120 -CropBottomPx 96 -Stride 8
  fill=0.0% pixels=26064 nonblack=0 size=1152x2376

.NOTES
  PowerShell 5.1 / 7+ compatible, UTF-8 without BOM, ASCII-only source.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true, Position = 0)]
  [string]$Path,

  [int]$CropTopPx = 0,

  [int]$CropBottomPx = 0,
    [int]$CropLeftPx = 0,
    [int]$CropRightPx = 0,
    [int]$IgnoreTopPx = 0,

  [int]$Stride = 4
)

try {
    $self = $PSCommandPath
    if ($self -and (Test-Path $self)) {
        $head = [IO.File]::ReadAllBytes($self)[0..2]
        if (-not ($head[0] -eq 0xEF -and $head[1] -eq 0xBB -and $head[2] -eq 0xBF)) {
            Write-Warning "shot-fill.ps1 缺少 UTF-8 BOM（当前前3字节 $($head -join ',')）；请在 5.1 下改用带 BOM 版本，否则中文注释可能吞行。"
        }
    }
} catch { }

$ErrorActionPreference = 'Stop'

# Non-black threshold r+g+b > 24. Same value as FILL_NONBLACK_SUM in canvas.js.
$NONBLACK_SUM = 24

$bmp = $null
$img = $null
try {
  # --- validate arguments first: an explicit error beats a misleading 0% ---
  if ([string]::IsNullOrWhiteSpace($Path)) { throw "missing -Path" }
  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { throw "input file not found: $Path" }
  if ($Stride -lt 1) { throw "Stride must be >= 1 (got $Stride)" }
  if ($CropTopPx -lt 0) { throw "CropTopPx must not be negative (got $CropTopPx)" }
  if ($CropBottomPx -lt 0) { throw "CropBottomPx must not be negative (got $CropBottomPx)" }
if ($IgnoreTopPx -lt 0) { throw "IgnoreTopPx must not be negative (got $IgnoreTopPx)" }

  $fullPath = (Resolve-Path -LiteralPath $Path).ProviderPath

  Add-Type -AssemblyName System.Drawing
  $img = [System.Drawing.Image]::FromFile($fullPath)
  # Copy into a Bitmap: requesting Format32bppArgb on LockBits lets GDI+ convert
  # palette / grayscale / 24bpp sources for us.
  $bmp = New-Object System.Drawing.Bitmap($img)

  $w = $bmp.Width - $CropLeftPx - $CropRightPx
  $h = $bmp.Height
  if ($w -lt 1 -or $h -lt 1) { throw "invalid image size: $($w)x$($h)" }

  $yStart = $CropTopPx + $IgnoreTopPx   # 再忽略裁切区顶部 N 像素（剔除浮层遮挡）
  $yEnd = $h - $CropBottomPx            # exclusive
  if ($yEnd -le $yStart) {
    throw "nothing left after crop: height=$h CropTopPx=$CropTopPx CropBottomPx=$CropBottomPx"
  }

  # --- one bulk copy of the pixels into a byte[] (32bppArgb is B,G,R,A little-endian) ---
  $rect = New-Object System.Drawing.Rectangle 0, 0, $w, $h
  $lock = $bmp.LockBits($rect,
    [System.Drawing.Imaging.ImageLockMode]::ReadOnly,
    [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  try {
    $rowStride = [int]$lock.Stride
    if ($rowStride -le 0) { throw "unsupported bottom-up bitmap layout (Stride=$rowStride)" }
    $bufLen = $rowStride * $h
    $buf = New-Object byte[] $bufLen
    [System.Runtime.InteropServices.Marshal]::Copy($lock.Scan0, $buf, 0, $bufLen)
  } finally {
    $bmp.UnlockBits($lock)
  }

  # --- row-by-row sampling; channel order is irrelevant because we add 3 bytes ---
  $pixels = 0
  $nonblack = 0
  for ($y = $yStart; $y -lt $yEnd; $y += $Stride) {
    $rowBase = $y * $rowStride
    for ($x = 0; $x -lt $w; $x += $Stride) {
      $i = $rowBase + ($x * 4)
      $sum = [int]$buf[$i] + [int]$buf[$i + 1] + [int]$buf[$i + 2]
      $pixels++
      if ($sum -gt $NONBLACK_SUM) { $nonblack++ }
    }
  }
  if ($pixels -lt 1) { throw "zero sampled pixels (Stride=$Stride outside image?)" }

  $pct = ($nonblack * 100.0) / $pixels
  # One decimal + InvariantCulture so a comma-decoded locale cannot break parsing.
  $pctStr = $pct.ToString('0.0', [System.Globalization.CultureInfo]::InvariantCulture)
  "fill=$pctStr% pixels=$pixels nonblack=$nonblack size=$($w)x$($h)"
}
catch {
  [Console]::Error.WriteLine("shot-fill: " + $_.Exception.Message)
  exit 1
}
finally {
  if ($null -ne $bmp) { $bmp.Dispose() }
  if ($null -ne $img) { $img.Dispose() }
}
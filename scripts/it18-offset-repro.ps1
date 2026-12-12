# it18-offset-repro.ps1 —— 中部坐标偏移最小复现（第 18 窗 B 步）
# 目的：证明"点 dump 给的密码框中心，实际聚焦的是用户名框"
# 只做：dump -> 解析 EditText -> 点用户名框中心 -> 点密码框中心 -> dump 看 focused -> 截图
# 不做 install / 不碰网络 / 不改权限
param(
  [string]$Adb = 'C:\Users\ZhenAn\AppData\Local\Android\Sdk\platform-tools\adb.exe',
  [string]$Serial = '192.168.200.161:5555',
  [string]$Package = 'cn.easyrdp.client',
  [string]$OutDir = 'B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\verification\cha-run-it18-offset'
)
$ErrorActionPreference = 'Continue'
$log = Join-Path $OutDir 'offset.log'
New-Item -ItemType Directory -Force -Path (Join-Path $OutDir 'dumps') | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $OutDir 'shots') | Out-Null

function L($m){ $s = '[{0}] {1}' -f (Get-Date -Format 'HH:mm:ss.fff'), $m; $s | Tee-Object -FilePath $log -Append }

function AdbEx([string[]]$Args){
  # 断包名 + Broken pipe 重试 2 次
  for($i=0; $i -le 2; $i++){
    $o = & $Adb -s $Serial @Args 2>&1
    $txt = ($o | Out-String)
    if($txt -match 'Broken pipe|error: closed|protocol fault'){
      L "ADB-RETRY($i) args=$($Args -join ' ')"
      Start-Sleep -Milliseconds 800; continue
    }
    return $txt
  }
  return "ADB-FAIL args=$($Args -join ' ')"
}

function Dump([string]$tag){
  # 断包名（每次 input 前必做）
  $fg = AdbEx @('shell','dumpsys','window','|','grep','mCurrentFocus')
  $cur = (($fg -split "`n") | Where-Object { $_ -match 'mCurrentFocus' } | Select-Object -First 1)
  L "FOCUS-PKG $tag :: $($cur.Trim())"
  AdbEx @('shell','rm','-f','/sdcard/it18.xml') | Out-Null
  $r = AdbEx @('shell','uiautomator','dump','/sdcard/it18.xml')
  if($r -notmatch 'dumped'){ L "DUMP-WARN $tag :: $($r.Trim())"; Start-Sleep -Milliseconds 700 }
  $n = (Get-ChildItem (Join-Path $OutDir 'dumps') -Filter '*.xml' | Measure-Object).Count
  $local = Join-Path $OutDir ("dumps\{0:D3}-{1}.xml" -f $n, $tag)
  AdbEx @('pull','/sdcard/it18.xml',$local) | Out-Null
  if(-not (Test-Path $local)){ L "DUMP-FAIL $tag :: pull 未落盘"; return $null }
  $len = (Get-Item $local).Length
  L "DUMP $tag -> $([System.IO.Path]::GetFileName($local)) ($len B)"
  return $local
}

function Get-Edits([string]$xmlPath){
  [xml]$x = Get-Content $xmlPath -Raw
  $out = @()
  $i = 0
  foreach($n in $x.SelectNodes('//node')){
    $cls = $n.GetAttribute('class')
    if($cls -eq 'android.widget.EditText'){
      $b = $n.GetAttribute('bounds')
      if($b -match '\[(\d+),(\d+)\]\[(\d+),(\d+)\]'){
        $x1=[int]$Matches[1]; $y1=[int]$Matches[2]; $x2=[int]$Matches[3]; $y2=[int]$Matches[4]
        $out += [pscustomobject]@{
          idx=$i; cls=$cls
          x1=$x1; y1=$y1; x2=$x2; y2=$y2
          cx=[int](($x1+$x2)/2); cy=[int](($y1+$y2)/2)
          focused=$n.GetAttribute('focused')
          password=$n.GetAttribute('password')
          hint=$n.GetAttribute('hint'); text=$n.GetAttribute('text')
          desc=$n.GetAttribute('content-desc')
        }
        $i++
      }
    }
  }
  return $out
}

function Show-Edits($edits,$tag){
  foreach($e in $edits){
    L ("  EDIT[{0}] bounds=[{1},{2}][{3},{4}] center=({5},{6}) focused={7} pwd={8} text='{9}' hint='{10}'" -f `
      $e.idx,$e.x1,$e.y1,$e.x2,$e.y2,$e.cx,$e.cy,$e.focused,$e.password,$e.text,$e.hint)
  }
}

L "START it18 offset repro pkg=$Package"
$d0 = Dump 'form-0'
if(-not $d0){ L 'RESULT=OFFSET_FAIL:NO_DUMP'; exit 1 }
$e0 = Get-Edits $d0
L "EDIT-COUNT = $($e0.Count)"
Show-Edits $e0 'form-0'
if($e0.Count -lt 3){ L 'RESULT=OFFSET_FAIL:EDIT_LT3 (不在表单页？)'; exit 1 }

# 1) 先点用户名框（第 2 个 EditText；第 1 个通常是「计算机」）
$u = $e0[1]
L "TAP username center=($($u.cx),$($u.cy))"
AdbEx @('shell','input','tap',"$($u.cx)","$($u.cy)") | Out-Null
Start-Sleep -Milliseconds 900
$d1 = Dump 'after-user-tap'
$e1 = Get-Edits $d1
Show-Edits $e1 'after-user-tap'
$f1 = ($e1 | Where-Object { $_.focused -eq 'true' } | Select-Object -First 1)
L "FOCUS-AFTER-USER-TAP idx=$($f1.idx) center=($($f1.cx),$($f1.cy)) bounds=[$($f1.x1),$($f1.y1)][$($f1.x2),$($f1.y2)]"

# 2) 再点 dump 给的密码框中心（password=true 的节点；没有就取最后一个 EditText）
$p = ($e0 | Where-Object { $_.password -eq 'true' } | Select-Object -First 1)
if(-not $p){ $p = $e0[-1]; L 'PWD-ATTR absent -> fallback last EditText' }
L "TAP password center=($($p.cx),$($p.cy)) [from form-0 dump, pwd=$($p.password)]"
AdbEx @('shell','input','tap',"$($p.cx)","$($p.cy)") | Out-Null
Start-Sleep -Milliseconds 900
$d2 = Dump 'after-pwd-tap'
$e2 = Get-Edits $d2
Show-Edits $e2 'after-pwd-tap'
$f2 = ($e2 | Where-Object { $_.focused -eq 'true' } | Select-Object -First 1)
L "FOCUS-AFTER-PWD-TAP idx=$($f2.idx) center=($($f2.cx),$($f2.cy)) bounds=[$($f2.x1),$($f2.y1)][$($f2.x2),$($f2.y2)]"

# 3) 截图（PC 侧后续分析；本脚本只负责存图）
$png = Join-Path $OutDir 'shots\offset-form.png'
# 二进制安全：先落设备盘再 pull（PS 5.1 的 > 重定向会按文本编码写坏 PNG）
AdbEx @('shell','screencap','-p','/sdcard/it18-offset.png') | Out-Null
AdbEx @('pull','/sdcard/it18-offset.png',$png) | Out-Null
if((Test-Path $png)){ L "SHOT $png $((Get-Item $png).Length) B" } else { L 'SHOT-FAIL pull' }

# 4) 结论
$pwdIdx = $p.idx
$hitIdx = if($f2){ $f2.idx } else { -1 }
if($hitIdx -eq $pwdIdx){ L "RESULT=OFFSET_NO_REPRO (点密码框 idx=$pwdIdx 聚焦自身)" }
elseif($hitIdx -eq 1){ L "RESULT=OFFSET_REPRO (点密码框 idx=$pwdIdx 却聚焦 idx=$hitIdx 用户名框，dump y差=$($p.cy - $u.cy)px)" }
else { L "RESULT=OFFSET_OTHER (点密码框 idx=$pwdIdx 聚焦 idx=$hitIdx)" }
L "DONE"

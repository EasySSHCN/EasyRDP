@echo off
rem EasyRDP 取证启动器 v2（环境净化 + 输出落盘）
set ELECTRON_RUN_AS_NODE=
set EASYRDP_PRESENT_AUDIT=1
if "%1"=="" (set AUDITDIR=%APPDATA%\EasyRDP\present-audit-run1) else (set AUDITDIR=%1)
set EASYRDP_PRESENT_AUDIT_DIR=%AUDITDIR%
set LOGFILE=%TEMP%\easyrdp-launch.log
echo ==== %date% %time% ==== > "%LOGFILE%"
"B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\easyrdp-client\target\release\easyrdp-app.exe" >> "%LOGFILE%" 2>&1
echo exit=%errorlevel% >> "%LOGFILE%"
exit /b 0

@echo off
rem R-20261203-003: cargo [target.'cfg(windows)'] runner wrapper.
rem cargo invokes this as: test-runner.cmd <test-or-bin-exe> <args...>
rem %~dp0 = this script's directory (= .cargo/), so the PowerShell helper
rem is located next to this file regardless of the caller's cwd.
rem powershell.exe (Windows PowerShell 5.1) ships with the OS and is on PATH
rem everywhere; pwsh 7 is NOT guaranteed (absent on PATH for this dev box).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0test-runner.ps1" %*
exit /b %ERRORLEVEL%

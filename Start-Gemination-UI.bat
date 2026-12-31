@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
for /f "tokens=2 delims=:" %%p in ('chcp') do set "INITIAL_CP=%%p"
for /f %%p in ('powershell.exe -NoProfile -Command "[Text.Encoding]::UTF8.CodePage"') do chcp %%p >nul
set "PATH=%USERPROFILE%\.bun\bin;%ProgramFiles%\Tailscale;%ProgramFiles%\cloudflared;%LOCALAPPDATA%\Microsoft\WinGet\Links;%PATH%"

where bun.exe >nul 2>&1
if errorlevel 1 (
  setlocal EnableDelayedExpansion
  set "INSTALL_BUN=Y"
  set /p "INSTALL_BUN=Bun 런타임이 설치되어 있지 않습니다. 지금 자동으로 설치할까요? [Y/n]: "
  if /i "!INSTALL_BUN!"=="Y" powershell -NoProfile -ExecutionPolicy Bypass -Command "irm bun.sh/install.ps1 | iex"
  endlocal
  if defined BUN_INSTALL set "PATH=%BUN_INSTALL%\bin;%PATH%"
)

where bun.exe >nul 2>&1
if errorlevel 1 (
  echo [오류] Bun 런타임이 필요합니다.
  echo 설치 명령 ^(PowerShell^): powershell -c "irm bun.sh/install.ps1 | iex"
  pause
  goto failed
)

if not exist "node_modules" (
  echo [1/2] 의존성 설치 중 ^(bun install^)...
  if exist "bun.lock" (
    bun.exe install --frozen-lockfile
  ) else (
    bun.exe install
  )
  if errorlevel 1 (
    pause
    goto failed
  )
)

bun.exe run src/cli.ts gui %*
set "EXIT_CODE=%ERRORLEVEL%"
if not "%EXIT_CODE%"=="0" (
  echo.
  echo 오류가 발생해 종료되었습니다 ^(코드 %EXIT_CODE%^).
  pause
)
goto done

:failed
set "EXIT_CODE=1"
:done
if defined INITIAL_CP chcp %INITIAL_CP% >nul
exit /b %EXIT_CODE%

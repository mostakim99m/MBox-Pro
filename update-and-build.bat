@echo off
rem ==================================================================
rem  MBox Pro - update Electron, test, and build (Windows)
rem
rem  Put this file in the MBox Pro source folder (next to package.json)
rem  and double-click it. It will:
rem    1. update Electron + electron-builder to the latest version
rem    2. run the self-test (rolls back the update if the test fails)
rem    3. raise the app version  (0.5.4 -> 0.5.5)
rem    4. build  dist\MBoxPro-Portable-x.y.z.zip
rem              dist\MBoxPro-Setup-x.y.z.exe   (needs NSIS)
rem
rem  Developed by Md Mostakim Alam
rem ==================================================================
setlocal EnableExtensions EnableDelayedExpansion
title MBox Pro - update and build
cd /d "%~dp0"
set "PF86=%ProgramFiles(x86)%"
set "PF64=%ProgramFiles%"

echo.
echo  ==============================================
echo    MBox Pro - update Electron and build
echo  ==============================================
echo.

if not exist "package.json" (
  echo [X] package.json not found. Put this file in the MBox Pro source folder.
  goto :fail
)

rem ---------------------------------------------------------------
rem  1. Node.js
rem ---------------------------------------------------------------
where node >nul 2>nul
if errorlevel 1 (
  echo [X] Node.js is not installed.
  echo     Install the LTS version from https://nodejs.org , then run this file again.
  goto :fail
)
for /f "delims=" %%v in ('node -v') do set "NODEVER=%%v"
echo [OK] Node.js !NODEVER!

rem ---------------------------------------------------------------
rem  2. NSIS (makensis) for the Setup .exe
rem     Uses an installed NSIS if there is one; otherwise step 8 gets
rem     the NSIS that electron-builder uses (downloaded once, no install).
rem ---------------------------------------------------------------
set "MAKENSIS="
for /f "delims=" %%m in ('where makensis 2^>nul') do if not defined MAKENSIS set "MAKENSIS=%%m"
if not defined MAKENSIS if exist "!PF86!\NSIS\makensis.exe" set "MAKENSIS=!PF86!\NSIS\makensis.exe"
if not defined MAKENSIS if exist "!PF64!\NSIS\makensis.exe" set "MAKENSIS=!PF64!\NSIS\makensis.exe"
if not defined MAKENSIS call :find_eb_nsis
echo.

rem ---------------------------------------------------------------
rem  3. Update Electron (keep a backup so we can roll back)
rem ---------------------------------------------------------------
if not exist "node_modules\electron\package.json" (
  echo Installing packages for the first time...
  call npm install
  if errorlevel 1 goto :fail
)
for /f "delims=" %%v in ('node -p "require('./node_modules/electron/package.json').version"') do set "OLDEL=%%v"

copy /y package.json package.json.bak >nul
if exist package-lock.json copy /y package-lock.json package-lock.json.bak >nul

echo Updating Electron (current: !OLDEL!)...
call npm install --save-dev electron@latest electron-builder@latest
if errorlevel 1 (
  echo [X] Update failed - check your internet connection.
  call :rollback
  goto :fail
)
for /f "delims=" %%v in ('node -p "require('./node_modules/electron/package.json').version"') do set "NEWEL=%%v"
if "!OLDEL!"=="!NEWEL!" (
  echo [OK] Electron !NEWEL! is already the latest.
) else (
  echo [OK] Electron updated: !OLDEL! to !NEWEL!
)
echo.

rem ---------------------------------------------------------------
rem  4. Self-test  (a test window opens for about 30 seconds)
rem ---------------------------------------------------------------
echo Running the self-test - a test window will open, please do not touch it...
set "TESTDIR=%TEMP%\mboxpro-selftest"
if exist "!TESTDIR!" rmdir /s /q "!TESTDIR!"
set "CHATHUB_TEST=1"
set "CHATHUB_USERDATA=!TESTDIR!\data"
set "CHATHUB_SHOTS=!TESTDIR!\screenshots"
call "node_modules\.bin\electron.cmd" . > "%TEMP%\mboxpro-selftest.log" 2>&1
set "TESTRC=!errorlevel!"
set "CHATHUB_TEST="
set "CHATHUB_USERDATA="
set "CHATHUB_SHOTS="
findstr /c:"SELFTEST" "%TEMP%\mboxpro-selftest.log" >nul
if errorlevel 1 set "TESTRC=1"
if not "!TESTRC!"=="0" (
  echo [X] Self-test FAILED with Electron !NEWEL!. Details: %TEMP%\mboxpro-selftest.log
  echo     Rolling back to Electron !OLDEL!...
  call :rollback
  goto :fail
)
echo [OK] Self-test passed
del /q package.json.bak 2>nul
del /q package-lock.json.bak 2>nul
echo.

rem ---------------------------------------------------------------
rem  5. New app version
rem ---------------------------------------------------------------
call npm version patch --no-git-tag-version >nul
if errorlevel 1 goto :fail
for /f "delims=" %%v in ('node -p "require('./package.json').version"') do set "APPVER=%%v"
echo [OK] MBox Pro version !APPVER!
echo.

rem ---------------------------------------------------------------
rem  6. Build the app
rem ---------------------------------------------------------------
echo Building...
if exist "dist" rmdir /s /q "dist"
call npx electron-builder --win dir --x64
if errorlevel 1 goto :fail
if not exist "dist\win-unpacked\MBoxPro.exe" (
  echo [X] Build did not produce MBoxPro.exe
  goto :fail
)

rem ---------------------------------------------------------------
rem  7. Portable zip  (unzip to e.g. E:\  ->  E:\MBoxPro\MBoxPro.exe)
rem ---------------------------------------------------------------
echo Making the portable zip...
set "STAGE=dist\portable\MBoxPro"
xcopy "dist\win-unpacked" "!STAGE!\" /e /i /q /y >nul
copy /y "installer\portable.txt" "!STAGE!\" >nul
powershell -NoProfile -ExecutionPolicy Bypass -Command "Compress-Archive -Path 'dist\portable\MBoxPro' -DestinationPath 'dist\MBoxPro-Portable-!APPVER!.zip' -CompressionLevel Optimal -Force"
if errorlevel 1 goto :fail
rmdir /s /q "dist\portable"
echo [OK] dist\MBoxPro-Portable-!APPVER!.zip

rem ---------------------------------------------------------------
rem  8. Installer
rem ---------------------------------------------------------------
if not defined MAKENSIS (
  echo Getting NSIS for the installer - only needed the first time, about 1-2 minutes...
  call npx electron-builder --win nsis --x64 --prepackaged "dist\win-unpacked" -c.directories.output=dist/nsis-tmp >"%TEMP%\mboxpro-nsis-fetch.log" 2>&1
  if exist "dist\nsis-tmp" rmdir /s /q "dist\nsis-tmp"
  call :find_eb_nsis
)
if not defined MAKENSIS (
  echo [X] Could not get NSIS, so the Setup .exe was not made. The portable zip is ready.
  echo     Details: %TEMP%\mboxpro-nsis-fetch.log
  goto :done
)
echo Making the installer...
"!MAKENSIS!" /V2 /DVERSION=!APPVER! "installer\mboxpro.nsi"
if errorlevel 1 goto :fail
echo [OK] dist\MBoxPro-Setup-!APPVER!.exe

:done

echo.
echo  ==============================================
echo    Done.  MBox Pro !APPVER!  with Electron !NEWEL!
echo  ==============================================
echo.
start "" explorer "dist"
pause
exit /b 0

rem ---------------------------------------------------------------
rem  Find makensis.exe in electron-builder's download cache
:find_eb_nsis
set "EBCACHE=%LOCALAPPDATA%\electron-builder\Cache"
if defined ELECTRON_BUILDER_CACHE set "EBCACHE=%ELECTRON_BUILDER_CACHE%"
if not exist "!EBCACHE!" exit /b 0
for /f "delims=" %%m in ('dir /s /b "!EBCACHE!\makensis.exe" 2^>nul') do (
  if not defined MAKENSIS (
    for %%d in ("%%~dpm.") do if /i not "%%~nxd"=="Bin" set "MAKENSIS=%%m"
  )
)
exit /b 0

:rollback
if exist package.json.bak move /y package.json.bak package.json >nul
if exist package-lock.json.bak move /y package-lock.json.bak package-lock.json >nul
call npm install >nul 2>nul
echo     Rolled back to the previous versions.
exit /b 0

:fail
echo.
echo  Something went wrong - nothing was published. See the messages above.
echo.
pause
exit /b 1

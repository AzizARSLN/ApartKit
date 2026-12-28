@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Doruk Park - Android derleme

rem  derle-android.bat          telefona kurulan APK
rem  derle-android.bat magaza   Google Play icin AAB

where node >nul 2>nul
if errorlevel 1 (
  echo HATA: Node.js bulunamadi. nodejs.org adresinden LTS surumunu kurun.
  if not defined CI pause
  exit /b 1
)

node scripts\derle-android.mjs %*
set SONUC=%ERRORLEVEL%
if "%SONUC%"=="0" if not defined CI start "" "%~dp0cikti"
if not defined CI pause
exit /b %SONUC%

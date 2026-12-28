@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Doruk Park - iOS derleme

rem  derle-ios.bat          App Store / TestFlight icin derler
rem  derle-ios.bat gonder   son derlemeyi TestFlight'a yollar
rem
rem  iOS uygulamasi Windows'ta derlenemez; derleme Expo'nun Mac sunucularinda yapilir.
rem  Gerekenler: Expo hesabi (expo.dev) ve ucretli Apple Developer hesabi.
rem  Girisleri bu pencerede siz yaparsiniz.

where node >nul 2>nul
if errorlevel 1 (
  echo HATA: Node.js bulunamadi. nodejs.org adresinden LTS surumunu kurun.
  goto hata
)

rem  Yalnizca mobile klasoru gonderilir, projenin kalani degil
set EAS_NO_VCS=1
set "EAS_PROJECT_ROOT=%CD%"

if not exist node_modules\expo (
  echo Paketler kuruluyor...
  call npm ci
  if errorlevel 1 goto hata
)

call npx --yes eas-cli@latest whoami >nul 2>nul
if errorlevel 1 (
  echo Expo hesabinizla giris yapin:
  call npx --yes eas-cli@latest login
  if errorlevel 1 goto hata
)

findstr /c:"projectId" app.json >nul
if errorlevel 1 (
  call npx --yes eas-cli@latest init
  if errorlevel 1 goto hata
)

if /i "%~1"=="gonder" (
  call npx --yes eas-cli@latest submit -p ios --latest
) else (
  call npx --yes eas-cli@latest build -p ios --profile production
)
if errorlevel 1 goto hata

echo.
echo Tamam. Derlemeyi expo.dev hesabinizdan izleyebilirsiniz.
if /i not "%~1"=="gonder" echo TestFlight'a yollamak icin: derle-ios.bat gonder
pause
exit /b 0

:hata
echo.
echo Islem tamamlanamadi. Yukaridaki son satirlara bakin.
pause
exit /b 1

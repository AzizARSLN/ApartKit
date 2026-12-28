@echo off
setlocal EnableExtensions
title ApartKit Deploy - 187.124.7.247:8087
cd /d "%~dp0"

set "SERVER_HOST=187.124.7.247"
set "SERVER_USER=root"
set "REMOTE_DIR=/opt/apartkit"
set "APP_PORT=8087"
set "ARCHIVE=%TEMP%\apartkit-deploy.tar.gz"

echo ========================================
echo   ApartKit Deploy
echo   Sunucu : %SERVER_USER%@%SERVER_HOST%
echo   Dizin  : %REMOTE_DIR%
echo   Port   : %APP_PORT%
echo ========================================
echo.

echo [1/4] Proje paketi hazirlaniyor...
if exist "%ARCHIVE%" del /f /q "%ARCHIVE%"
tar --exclude="./mobile" --exclude=".git" --exclude="node_modules" --exclude="dist" --exclude=".env" --exclude="backend/.env" --exclude="data" --exclude="uploads" --exclude="deploy.bat" --exclude="start.bat" --exclude="start-backend.bat" -czf "%ARCHIVE%" .
if errorlevel 1 (
    echo [HATA] Arsiv olusturulamadi.
    pause
    exit /b 1
)

echo [2/4] Sunucu dizini hazirlaniyor ve paket yukleniyor...
ssh -o StrictHostKeyChecking=accept-new %SERVER_USER%@%SERVER_HOST% "mkdir -p %REMOTE_DIR%"
if errorlevel 1 (
    echo [HATA] SSH baglantisi kurulamadi. SSH anahtariniz sunucuya tanimli mi?
    pause
    exit /b 1
)
scp -o StrictHostKeyChecking=accept-new "%ARCHIVE%" %SERVER_USER%@%SERVER_HOST%:%REMOTE_DIR%/deploy.tar.gz
if errorlevel 1 (
    echo [HATA] Paket yuklenemedi.
    pause
    exit /b 1
)

echo [3/4] Sunucuda aciliyor ve Docker Compose yeniden derleniyor...
ssh -o StrictHostKeyChecking=accept-new %SERVER_USER%@%SERVER_HOST% "trap 'rm -f %REMOTE_DIR%/deploy.tar.gz' EXIT; cd %REMOTE_DIR% && tar -xzf deploy.tar.gz && rm -f deploy.tar.gz deploy.bat start.bat start-backend.bat && if [ ! -f .env ]; then echo '[HATA] Sunucuda .env dosyasi bulunamadi!'; exit 1; fi && printf 'services:\n  postgres:\n    ports: !override\n      - \"127.0.0.1:5434:5432\"\n  api:\n    ports: !override\n      - \"127.0.0.1:3000:3000\"\n  nginx:\n    ports: !override\n      - \"%APP_PORT%:80\"\n' > docker-compose.override.yml && docker compose up -d --build && docker compose ps && rm -rf backend frontend deploy docs .github README.md LICENSE .env.example .gitignore .dockerignore && chmod 600 .env && echo '[TEMIZLIK] Kaynak dosyalar sunucudan silindi.'"
if errorlevel 1 (
    if exist "%ARCHIVE%" del /f /q "%ARCHIVE%"
    echo [HATA] Sunucuda deploy basarisiz oldu.
    pause
    exit /b 1
)

if exist "%ARCHIVE%" del /f /q "%ARCHIVE%"

echo.
echo [4/4] Saglik kontrolu yapiliyor...
curl -fsS http://%SERVER_HOST%:%APP_PORT%/api/v1/health
echo.
echo.
echo ========================================
echo   Deploy tamamlandi!
echo   Adres: http://%SERVER_HOST%:%APP_PORT%
echo ========================================
pause

@echo off
setlocal EnableExtensions
title ApartKit Backend Launcher
cd /d "%~dp0"

echo ========================================
echo   ApartKit - Backend Baslatiliyor
echo ========================================
echo.

if not exist ".env" (
    echo [HATA] Kok dizinde .env dosyasi bulunamadi.
    echo .env.example dosyasini .env olarak kopyalayip ayarlari duzenleyin.
    pause
    exit /b 1
)

if not exist "backend\.env" (
    echo [BILGI] backend\.env bulunamadi, .env.example kopyalaniyor...
    copy /Y "backend\.env.example" "backend\.env" >nul
)

echo [1/4] PostgreSQL (Docker) baslatiliyor...
docker compose up -d postgres
if errorlevel 1 (
    echo [HATA] Docker Compose postgres baslatilamadi. Docker Desktop calisiyor mu?
    pause
    exit /b 1
)

echo [2/4] PostgreSQL hazir olana kadar bekleniyor...
set "READY=0"
for /L %%i in (1,1,30) do (
    docker exec siteyonetim-postgres pg_isready -U siteyonetim -d siteyonetim >nul 2>&1
    if not errorlevel 1 (
        set "READY=1"
        goto :pg_ready
    )
    timeout /t 1 /nobreak >nul
)
:pg_ready
if "%READY%"=="0" (
    echo [HATA] PostgreSQL zamaninda hazir olmadi.
    pause
    exit /b 1
)
echo       PostgreSQL hazir.

cd /d "%~dp0backend"

if not exist "node_modules" (
    echo [3/4] Backend bagimliliklari yukleniyor ^(npm install^)...
    call npm install
    if errorlevel 1 (
        echo [HATA] npm install basarisiz oldu.
        pause
        exit /b 1
    )
) else (
    echo [3/4] Backend bagimliliklari mevcut.
)

echo [4/4] Veritabani migration ve seed uygulaniyor...
call npm run db:migrate
if errorlevel 1 (
    echo [HATA] Migration basarisiz oldu.
    pause
    exit /b 1
)

call npm run db:seed
if errorlevel 1 (
    echo [HATA] Seed basarisiz oldu.
    pause
    exit /b 1
)

echo.
echo ========================================
echo   Backend calisiyor: http://localhost:3000
echo   Durdurmak icin Ctrl+C
echo ========================================
echo.
call npm run dev
pause

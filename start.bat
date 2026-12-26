@echo off
setlocal EnableExtensions
title ApartKit Launcher
cd /d "%~dp0"

echo ========================================
echo   ApartKit - Tum Servisler Baslatiliyor
echo ========================================
echo.

if not exist ".env" (
    echo [HATA] Kok dizinde .env dosyasi bulunamadi.
    pause
    exit /b 1
)

if not exist "backend\.env" (
    copy /Y "backend\.env.example" "backend\.env" >nul
)

echo [1/3] PostgreSQL (Docker) baslatiliyor...
docker compose up -d postgres
if errorlevel 1 (
    echo [HATA] Docker Compose postgres baslatilamadi. Docker Desktop calisiyor mu?
    pause
    exit /b 1
)

echo [2/3] Backend ayri pencerede baslatiliyor...
start "ApartKit Backend" cmd /k "cd /d ""%~dp0"" && call start-backend.bat"

echo [3/3] Frontend ayri pencerede baslatiliyor...
start "ApartKit Frontend" cmd /k "cd /d ""%~dp0frontend"" && (if not exist node_modules npm install) && npm run dev"

echo.
echo ========================================
echo   Backend  : http://localhost:3000
echo   Frontend : http://localhost:5173
echo ========================================
echo.
timeout /t 3 >nul

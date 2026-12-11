@echo off
echo ========================================
echo MLauncher - Быстрая сборка EXE
echo ========================================
echo.

cd /d "%~dp0"

echo [1/2] Сборка frontend...
call npm run build
if errorlevel 1 (
    echo ОШИБКА: Не удалось собрать frontend
    pause
    exit /b 1
)

echo.
echo [2/2] Сборка Tauri приложения...
cd src-tauri
cargo build --release
if errorlevel 1 (
    echo ОШИБКА: Не удалось собрать приложение
    cd ..
    pause
    exit /b 1
)
cd ..

echo.
echo ========================================
echo Сборка завершена!
echo ========================================
echo.
echo EXE файл: src-tauri\target\release\mlauncher.exe
echo.
pause

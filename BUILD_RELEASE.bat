@echo off
echo ========================================
echo MLauncher - Сборка Release версии
echo ========================================
echo.

cd /d "%~dp0"

echo [1/3] Установка зависимостей...
call npm install
if errorlevel 1 (
    echo ОШИБКА: Не удалось установить зависимости
    pause
    exit /b 1
)

echo.
echo [2/3] Сборка frontend...
call npm run build
if errorlevel 1 (
    echo ОШИБКА: Не удалось собрать frontend
    pause
    exit /b 1
)

echo.
echo [3/3] Сборка Tauri приложения (exe + установщик)...
call npm run tauri build
if errorlevel 1 (
    echo ОШИБКА: Не удалось собрать Tauri приложение
    pause
    exit /b 1
)

echo.
echo ========================================
echo Сборка завершена успешно!
echo ========================================
echo.
echo Файлы находятся в:
echo   src-tauri\target\release\
echo.
echo Созданные файлы:
echo   - mlauncher.exe (портативная версия)
echo   - bundle\nsis\MLauncher_1.0.0_x64-setup.exe (установщик)
echo   - bundle\msi\MLauncher_1.0.0_x64_en-US.msi (MSI установщик)
echo.
pause

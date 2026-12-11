@echo off
echo ========================================
echo Сборка setup.exe (GUI установщик)
echo ========================================
echo.

set "SETUP_DIR=%~dp0..\setup-builder"

echo Компиляция...
cargo build --release --manifest-path "%SETUP_DIR%\Cargo.toml"
if errorlevel 1 (
    echo.
    echo ОШИБКА: Не удалось скомпилировать setup.exe
    pause
    exit /b 1
)

echo.
echo Копирование setup.exe...
copy /Y "%SETUP_DIR%\target\release\setup.exe" "%~dp0setup.exe"

echo.
echo ========================================
echo setup.exe готов!
echo ========================================
echo.
pause

@echo off
echo ========================================
echo Building MLauncher with Auto-Java
echo ========================================
echo.

cd src-tauri
cargo build --release

if %ERRORLEVEL% EQU 0 (
    echo.
    echo ========================================
    echo SUCCESS! Build complete!
    echo ========================================
    echo.
    echo Auto-Java feature is now active!
    echo Close and restart the launcher.
) else (
    echo.
    echo ========================================
    echo BUILD FAILED!
    echo ========================================
    echo.
    echo Check errors above.
)

pause

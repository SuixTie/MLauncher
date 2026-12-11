@echo off
echo ========================================
echo Rebuilding MLauncher with Auto-Java
echo ========================================
echo.
echo This will add:
echo 1. Automatic Java download and installation
echo 2. Java version detection based on Minecraft version
echo 3. Fabric API fallback support
echo 4. Improved HTTPS support
echo.
echo Java versions will be stored in:
echo %APPDATA%\com.mlauncher.dev\minecraft_files\java\
echo.

cd src-tauri

echo Cleaning previous build...
cargo clean

echo.
echo Building release version...
echo This may take 10-15 minutes (first build)...
cargo build --release

if %ERRORLEVEL% EQU 0 (
    echo.
    echo ========================================
    echo Build complete!
    echo ========================================
    echo.
    echo Features added:
    echo  ✓ Auto-download Java 8, 17, 21
    echo  ✓ Automatic version detection
    echo  ✓ Fabric API fallback
    echo.
    echo You can now close this window and restart the launcher.
    echo Java will be downloaded automatically on first launch.
) else (
    echo.
    echo ========================================
    echo Build FAILED!
    echo ========================================
    echo.
    echo Please check the error messages above.
)

echo.
pause

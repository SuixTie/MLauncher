@echo off
echo ========================================
echo Checking Fabric Fix Changes
echo ========================================
echo.

echo [1] Checking Cargo.toml...
findstr /C:"rustls-tls" src-tauri\Cargo.toml >nul
if %ERRORLEVEL% EQU 0 (
    echo     ✓ rustls-tls feature found
) else (
    echo     ✗ rustls-tls feature NOT found
)

echo.
echo [2] Checking lib.rs for fallback...
findstr /C:"fallback Fabric Loader version" src-tauri\src\lib.rs >nul
if %ERRORLEVEL% EQU 0 (
    echo     ✓ Fallback mechanism found
) else (
    echo     ✗ Fallback mechanism NOT found
)

echo.
echo [3] Checking lib.rs for increased timeout...
findstr /C:"from_secs(30)" src-tauri\src\lib.rs >nul
if %ERRORLEVEL% EQU 0 (
    echo     ✓ 30 second timeout found
) else (
    echo     ✗ 30 second timeout NOT found
)

echo.
echo ========================================
echo.
echo If all checks passed (✓), run REBUILD_FABRIC_FIX.bat
echo.
pause

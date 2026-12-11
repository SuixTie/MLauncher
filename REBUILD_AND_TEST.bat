@echo off
echo ╔═══════════════════════════════════════════╗
echo ║   Rebuild MLauncher with Forge Fix        ║
echo ╚═══════════════════════════════════════════╝
echo.
echo Step 1: Building with the Forge client JARs fix...
echo This will take 2-5 minutes.
echo.

call npm run tauri build

if errorlevel 1 (
  echo.
  echo ❌ BUILD FAILED. See errors above.
  pause
  exit /b 1
)

echo.
echo ✅ BUILD COMPLETE!
echo.
echo Step 2: Clearing Forge cache to force re-download...
echo.

set FORGE_CACHE="%APPDATA%\com.mlauncher.dev\minecraft_files\forge\1.20.1-47.0.0"

if exist %FORGE_CACHE% (
  echo Deleting: %FORGE_CACHE%
  rmdir /s /q %FORGE_CACHE%
  echo ✅ Forge cache cleared
) else (
  echo ℹ️  Forge cache not found (already clean)
)

echo.
echo ╔═══════════════════════════════════════════╗
echo ║   Ready to Test                           ║
echo ╚═══════════════════════════════════════════╝
echo.
echo The fix has been applied and cache cleared.
echo.
echo Next steps:
echo 1. Run the new build: src-tauri\target\release\mlauncher.exe
echo 2. Try launching Minecraft 1.20.1 with Forge
echo 3. The three missing client JARs should now download
echo.
pause

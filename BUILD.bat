@echo off
echo ╔═══════════════════════════════════════════╗
echo ║   MLauncher — Build Release EXE           ║
echo ╚═══════════════════════════════════════════╝
echo.
echo Building optimised release...
echo This takes 2-5 minutes on first build.
echo.
npm run tauri build
echo.
if errorlevel 1 (
  echo BUILD FAILED. See errors above.
) else (
  echo BUILD COMPLETE!
  echo Output: src-tauri\target\release\mlauncher.exe
  echo Installer: src-tauri\target\release\bundle\
)

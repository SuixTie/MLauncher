@echo off
echo ╔═══════════════════════════════════════════╗
echo ║  MLauncher — Tauri + React Setup Script   ║
echo ╚═══════════════════════════════════════════╝
echo.

echo [1/3] Checking prerequisites...
node --version >nul 2>&1 || (echo ERROR: Node.js not found. Install from nodejs.org & exit /b 1)
npm --version >nul 2>&1 || (echo ERROR: npm not found & exit /b 1)
cargo --version >nul 2>&1 || (echo ERROR: Rust not found. Install from rustup.rs & exit /b 1)
echo    Node.js and Rust found.

echo.
echo [2/3] Installing Node dependencies...
npm install
if errorlevel 1 (echo ERROR: npm install failed & exit /b 1)

echo.
echo [3/3] Starting dev server...
echo    App will open automatically in a native window.
echo    Hot reload is enabled — changes refresh instantly.
echo.
npm run tauri dev

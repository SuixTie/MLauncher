@echo off
echo ╔═══════════════════════════════════════════════════════════╗
echo ║  Test Forge Fix in Dev Mode (Faster)                      ║
echo ╚═══════════════════════════════════════════════════════════╝
echo.

echo [Step 1] Cleaning Forge cache to force re-download...
echo.
set FORGE_DIR=C:\Users\User\AppData\Roaming\com.mlauncher.dev\minecraft_files\forge\1.20.1-47.0.0
if exist "%FORGE_DIR%" (
    echo Deleting cached Forge files...
    del /Q "%FORGE_DIR%\*.*" 2>nul
    echo ✓ Forge cache cleared
)

echo.
echo [Step 2] Deleting old client JARs...
echo.
set CLIENT_DIR=C:\Users\User\AppData\Roaming\com.mlauncher.dev\minecraft_files\libraries\net\minecraft\client\1.20.1-20230612.114412
set FORGE_CLIENT_DIR=C:\Users\User\AppData\Roaming\com.mlauncher.dev\minecraft_files\libraries\net\minecraftforge\forge\1.20.1-47.0.0

if exist "%CLIENT_DIR%" (
    del /Q "%CLIENT_DIR%\*.jar" 2>nul
    echo ✓ Deleted old client JARs
)

if exist "%FORGE_CLIENT_DIR%\forge-*-client.jar" (
    del /Q "%FORGE_CLIENT_DIR%\forge-*-client.jar" 2>nul
    echo ✓ Deleted old Forge client JAR
)

echo.
echo [Step 3] Starting in DEV mode...
echo This compiles Rust code and starts the app with hot reload.
echo Watch the console for download messages when you launch Forge!
echo.
echo Look for:
echo   📥 Downloading net.minecraft:client:...
echo   📥 Downloading net.minecraftforge:forge:...:client
echo.
pause
echo.

npm run tauri dev

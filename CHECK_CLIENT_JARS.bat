@echo off
echo ╔═══════════════════════════════════════════════════════════╗
echo ║  Check if Forge Client JARs Exist                         ║
echo ╚═══════════════════════════════════════════════════════════╝
echo.

set BASE_DIR=C:\Users\User\AppData\Roaming\com.mlauncher.dev\minecraft_files\libraries

echo Checking for required Forge client JARs...
echo.

set JAR1=%BASE_DIR%\net\minecraft\client\1.20.1-20230612.114412\client-1.20.1-20230612.114412-srg.jar
set JAR2=%BASE_DIR%\net\minecraft\client\1.20.1-20230612.114412\client-1.20.1-20230612.114412-extra.jar
set JAR3=%BASE_DIR%\net\minecraftforge\forge\1.20.1-47.0.0\forge-1.20.1-47.0.0-client.jar

echo [1/3] client-*-srg.jar
if exist "%JAR1%" (
    echo   ✅ EXISTS
    for %%A in ("%JAR1%") do echo   Size: %%~zA bytes
    echo   Path: %JAR1%
) else (
    echo   ❌ MISSING
    echo   Expected: %JAR1%
)

echo.
echo [2/3] client-*-extra.jar
if exist "%JAR2%" (
    echo   ✅ EXISTS
    for %%A in ("%JAR2%") do echo   Size: %%~zA bytes
    echo   Path: %JAR2%
) else (
    echo   ❌ MISSING
    echo   Expected: %JAR2%
)

echo.
echo [3/3] forge-*-client.jar
if exist "%JAR3%" (
    echo   ✅ EXISTS
    for %%A in ("%JAR3%") do echo   Size: %%~zA bytes
    echo   Path: %JAR3%
) else (
    echo   ❌ MISSING
    echo   Expected: %JAR3%
)

echo.
echo ═══════════════════════════════════════════════════════════
if exist "%JAR1%" if exist "%JAR2%" if exist "%JAR3%" (
    echo ✅ ALL FILES PRESENT - Forge should launch successfully!
) else (
    echo ❌ SOME FILES MISSING - Forge will fail to launch
    echo.
    echo To fix:
    echo   1. Run REBUILD_AND_TEST.bat to rebuild with the fix
    echo   2. Launch a Forge 1.20.1 instance
    echo   3. The files should download automatically
)
echo ═══════════════════════════════════════════════════════════
echo.
pause

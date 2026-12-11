# How to Test the Forge Client JARs Fix

## Current Situation

You're seeing the error because you're running the **old compiled version** of the launcher. The code fix is in `src-tauri/src/lib.rs`, but it hasn't been compiled yet.

## Quick Test (Recommended)

### Option 1: Dev Mode (Fastest - ~30 seconds)

1. **Run the test script:**
   ```batch
   TEST_DEV_MODE.bat
   ```

2. **What it does:**
   - Clears Forge cache
   - Deletes old client JARs
   - Starts the app in dev mode (compiles Rust code automatically)

3. **In the app:**
   - Launch your Forge 1.20.1 instance
   - Watch the console for these messages:
     ```
     📥 Downloading net.minecraft:client:1.20.1-20230612.114412:srg
     📥 Downloading net.minecraft:client:1.20.1-20230612.114412:extra
     📥 Downloading net.minecraftforge:forge:1.20.1-47.0.0:client
     ```

4. **Expected result:**
   - ✅ Three client JARs download
   - ✅ Forge launches successfully
   - ✅ Game reaches main menu

### Option 2: Full Build (Slower - 2-5 minutes)

1. **Run the rebuild script:**
   ```batch
   REBUILD_AND_TEST.bat
   ```

2. **What it does:**
   - Clears Forge cache
   - Deletes old client JARs
   - Builds release executable
   - Shows you where the new .exe is

3. **Then:**
   - Run the new `mlauncher.exe` from `src-tauri\target\release\`
   - Launch Forge 1.20.1 instance
   - Watch for download messages

## Verify Files Were Downloaded

After launching Forge, run:
```batch
CHECK_CLIENT_JARS.bat
```

This will check if all three required JARs exist and show their file sizes.

## What to Look For

### ✅ Success Indicators

**In console output:**
```
🔨 Installing Forge Loader for Minecraft 1.20.1
📚 Downloading Forge libraries...
  📥 Downloading net.minecraft:client:1.20.1-20230612.114412:srg
  📥 Downloading net.minecraft:client:1.20.1-20230612.114412:extra
  📥 Downloading net.minecraftforge:forge:1.20.1-47.0.0:client
✅ Forge Loader installed
✅ Game process started
[00:XX:XX] [main/INFO] [cp.mo.mo.Launcher/MODLAUNCHER]: ModLauncher running...
[00:XX:XX] [main/INFO] [mixin/]: SpongePowered MIXIN Subsystem...
```

**Game behavior:**
- Mojang loading screen appears
- Game reaches main menu
- No "Invalid paths argument" error

### ❌ Failure Indicators

**Old error still appears:**
```
Exception in thread "main" java.io.UncheckedIOException: java.io.IOException: 
Invalid paths argument, contained no existing paths: [...]
```

**Missing download messages:**
- No `📥 Downloading` messages for client JARs
- This means you're still running old code

**Warnings in console:**
```
⚠️  WARNING: 3 critical Forge libraries are missing:
   - net.minecraft:client:1.20.1-20230612.114412:srg
   - net.minecraft:client:1.20.1-20230612.114412:extra
   - net.minecraftforge:forge:1.20.1-47.0.0:client
```

## Troubleshooting

### Problem: Still seeing old error

**Cause:** Running old compiled version

**Solution:**
1. Close the launcher completely
2. Run `TEST_DEV_MODE.bat` or `REBUILD_AND_TEST.bat`
3. Make sure you're running the newly compiled version

### Problem: Files not downloading

**Cause:** Network issue or Forge Maven is down

**Solution:**
1. Test manual download:
   ```
   https://maven.minecraftforge.net/net/minecraft/client/1.20.1-20230612.114412/client-1.20.1-20230612.114412-srg.jar
   ```
2. Check firewall settings
3. Check console for `⚠️ Failed to download` messages

### Problem: Build fails

**Cause:** Missing dependencies or syntax error

**Solution:**
1. Check that Rust is installed: `cargo --version`
2. Check that Node is installed: `node --version`
3. Run `npm install` in mlauncher-tauri directory
4. Check console for specific error messages

## Step-by-Step Testing Guide

### Complete Test Procedure

1. **Check current state:**
   ```batch
   CHECK_CLIENT_JARS.bat
   ```
   - Should show ❌ MISSING for all three files

2. **Clean and rebuild:**
   ```batch
   TEST_DEV_MODE.bat
   ```
   - Wait for "Compiled successfully" message

3. **Launch Forge:**
   - In the app, select Forge 1.20.1 instance
   - Click "Launch"
   - **Watch the console carefully**

4. **Verify downloads:**
   - Look for `📥 Downloading` messages
   - Should see three client JAR downloads

5. **Check files again:**
   ```batch
   CHECK_CLIENT_JARS.bat
   ```
   - Should show ✅ EXISTS for all three files

6. **Verify game launches:**
   - Game window should open
   - Mojang logo appears
   - Main menu loads
   - No errors in console

## Expected Timeline

- **Dev mode test:** 30 seconds compile + 30 seconds launch = **1 minute total**
- **Full build test:** 2-5 minutes build + 30 seconds launch = **3-6 minutes total**
- **File downloads:** ~10-20 seconds (depends on internet speed)

## Files Created for Testing

- `REBUILD_AND_TEST.bat` - Full rebuild with cache clearing
- `TEST_DEV_MODE.bat` - Quick dev mode test
- `CHECK_CLIENT_JARS.bat` - Verify files exist
- `HOW_TO_TEST_THE_FIX.md` - This guide

## What Changed in the Code

**File:** `src-tauri/src/lib.rs`

**Function:** `install_forge_loader()`

**Change:** Added detection for Forge client JARs with empty URLs and downloads them from Forge Maven instead of skipping them.

**Lines changed:** ~1467-1530

## Next Steps After Success

1. ✅ Verify fix works with Forge 1.20.1
2. Test with other Forge versions (1.19.2, 1.18.2, etc.)
3. Test with mods installed
4. Test multiplayer connectivity
5. Update user documentation
6. Create release notes

## Need Help?

If the fix doesn't work after following these steps:

1. Check console output for error messages
2. Run `CHECK_CLIENT_JARS.bat` to see which files are missing
3. Try manual download of one JAR to test network connectivity
4. Check that you're running the newly compiled version (not cached)
5. Look for `📥 Downloading` messages - if missing, old code is running

## Summary

**The fix is in the code, but you need to compile it first!**

**Fastest way to test:**
```batch
TEST_DEV_MODE.bat
```

Then launch Forge and watch for `📥 Downloading` messages.

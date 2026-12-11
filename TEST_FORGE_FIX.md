# Testing the Forge Client JARs Fix

## Quick Test Checklist

### 1. Clean Test Environment

Delete cached Forge files to force fresh download:

```batch
:: Delete Forge configuration
del /Q "C:\Users\User\AppData\Roaming\com.mlauncher.dev\minecraft_files\forge\1.20.1-47.0.0\*.*"

:: Delete client JARs (if they exist)
del /Q "C:\Users\User\AppData\Roaming\com.mlauncher.dev\minecraft_files\libraries\net\minecraft\client\1.20.1-20230612.114412\*.jar"
del /Q "C:\Users\User\AppData\Roaming\com.mlauncher.dev\minecraft_files\libraries\net\minecraftforge\forge\1.20.1-47.0.0\forge-*-client.jar"
```

### 2. Build the Launcher

```batch
cd mlauncher-tauri
npm run tauri build
```

Or use the batch file:
```batch
BUILD.bat
```

### 3. Launch Forge Instance

1. Open the launcher
2. Select a Forge 1.20.1 instance
3. Click "Launch"
4. Watch the console output

### 4. Verify Console Output

Look for these messages:

✅ **Expected Success Messages:**
```
🔨 Installing Forge Loader for Minecraft 1.20.1
📚 Downloading Forge libraries...
  📥 Downloading net.minecraft:client:1.20.1-20230612.114412:srg
  📥 Downloading net.minecraft:client:1.20.1-20230612.114412:extra
  📥 Downloading net.minecraftforge:forge:1.20.1-47.0.0:client
  Deduplicating classpath (93 entries)...
  After deduplication: 93 entries
✅ Forge Loader installed (main class: cpw.mods.bootstraplauncher.BootstrapLauncher, 10 game args)
✅ Game process started
[00:46:56] [main/INFO] [cp.mo.mo.Launcher/MODLAUNCHER]: ModLauncher running...
[00:46:56] [main/INFO] [mixin/]: SpongePowered MIXIN Subsystem Version=0.8.5...
```

❌ **Old Error (Should NOT Appear):**
```
Exception in thread "main" java.io.UncheckedIOException: java.io.IOException: 
Invalid paths argument, contained no existing paths: [...]
```

### 5. Verify Files Were Downloaded

Check that these files exist:

```batch
:: Check SRG JAR
dir "C:\Users\User\AppData\Roaming\com.mlauncher.dev\minecraft_files\libraries\net\minecraft\client\1.20.1-20230612.114412\client-1.20.1-20230612.114412-srg.jar"

:: Check Extra JAR
dir "C:\Users\User\AppData\Roaming\com.mlauncher.dev\minecraft_files\libraries\net\minecraft\client\1.20.1-20230612.114412\client-1.20.1-20230612.114412-extra.jar"

:: Check Forge Client JAR
dir "C:\Users\User\AppData\Roaming\com.mlauncher.dev\minecraft_files\libraries\net\minecraftforge\forge\1.20.1-47.0.0\forge-1.20.1-47.0.0-client.jar"
```

All three should exist and have reasonable file sizes (several MB each).

### 6. Verify Game Launches

The game should:
- ✅ Start without errors
- ✅ Show Mojang loading screen
- ✅ Reach the main menu
- ✅ Load mods (if any are installed)

## Troubleshooting

### Issue: Files Not Downloading

**Symptoms:**
```
⚠️  WARNING: 3 critical Forge libraries are missing:
   - net.minecraft:client:1.20.1-20230612.114412:srg
   - net.minecraft:client:1.20.1-20230612.114412:extra
   - net.minecraftforge:forge:1.20.1-47.0.0:client
```

**Possible Causes:**
1. Network connectivity issues
2. Forge Maven repository is down
3. Firewall blocking downloads

**Solution:**
Try downloading one file manually to test:
```
https://maven.minecraftforge.net/net/minecraft/client/1.20.1-20230612.114412/client-1.20.1-20230612.114412-srg.jar
```

If manual download works, check launcher's network code.

### Issue: Wrong File Paths

**Symptoms:**
Files download but game still can't find them.

**Solution:**
Check that file paths match exactly:
- Group: `net/minecraft` or `net/minecraftforge`
- Artifact: `client` or `forge`
- Version: `1.20.1-20230612.114412` or `1.20.1-47.0.0`
- Classifier: `-srg`, `-extra`, or `-client`

### Issue: Build Fails

**Symptoms:**
```
error: could not compile `mlauncher-tauri`
```

**Solution:**
1. Check Rust syntax in `src-tauri/src/lib.rs`
2. Run `cargo check` to see detailed errors
3. Verify all dependencies are installed

## Success Criteria

The fix is successful if:

1. ✅ All three client JARs download automatically
2. ✅ No "Invalid paths argument" error appears
3. ✅ Forge ModLauncher starts successfully
4. ✅ Game reaches main menu
5. ✅ Mods load without errors

## Performance Notes

- First launch: ~30 seconds (downloads files)
- Subsequent launches: ~10 seconds (uses cached files)
- File sizes: ~15-20 MB total for the three JARs

## Regression Testing

Test these scenarios to ensure nothing broke:

1. **Vanilla Minecraft** - Should still launch normally
2. **Fabric Loader** - Should still work (if supported)
3. **Different Forge Versions** - Try 1.19.2, 1.18.2, etc.
4. **Offline Mode** - Should use cached files

## Logging

Enable detailed logging by checking console output for:
- `📥 Downloading` messages (shows what's being downloaded)
- `⚠️ Failed to download` messages (shows failures)
- `✅ Forge Loader installed` (shows success)

## Next Steps After Success

1. Test with mods installed
2. Test multiplayer connectivity
3. Test different Forge versions
4. Update user documentation
5. Create release notes

## Quick Commands

```batch
:: Clean test
del /Q "C:\Users\User\AppData\Roaming\com.mlauncher.dev\minecraft_files\forge\1.20.1-47.0.0\*.*"

:: Build
cd mlauncher-tauri && npm run tauri build

:: Check files
dir "C:\Users\User\AppData\Roaming\com.mlauncher.dev\minecraft_files\libraries\net\minecraft\client\1.20.1-20230612.114412\"
dir "C:\Users\User\AppData\Roaming\com.mlauncher.dev\minecraft_files\libraries\net\minecraftforge\forge\1.20.1-47.0.0\"
```

## Expected Timeline

- Clean environment: 1 minute
- Build launcher: 2-5 minutes (first time), 30 seconds (incremental)
- Launch test: 30 seconds
- Verification: 1 minute

**Total: ~5-10 minutes for complete test**

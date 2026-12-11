# Forge Module Path Fix - Summary

## Issue
Forge 1.20.1 failed to launch with Java 17+ with error:
```
Exception in thread "main" java.lang.module.FindException: 
Module cpw.mods.securejarhandler not found, required by cpw.mods.modlauncher
```

## Root Cause
The bootstrap jars (bootstraplauncher and securejarhandler) were on the regular classpath (`-cp`) but not on the module path (`--module-path`). Java's module system (JPMS) requires modular JARs to be on the module path to be discoverable as modules.

## Solution Applied

### Changed Launch Arguments Structure

**Before:**
```bash
-cp "bootstraplauncher.jar;securejarhandler.jar;asm-*.jar"
-DlegacyClassPath="<all jars>"
cpw.mods.bootstraplauncher.BootstrapLauncher
```

**After:**
```bash
--module-path "bootstraplauncher.jar;securejarhandler.jar;asm-*.jar"
--add-modules cpw.mods.bootstraplauncher,cpw.mods.securejarhandler
-cp "."
-DlegacyClassPath="<all jars>"
cpw.mods.bootstraplauncher.BootstrapLauncher
```

### Code Changes in `src-tauri/src/lib.rs`

1. **Put ALL boot jars on module path** (not split between module path and classpath):
   ```rust
   if !boot_jars.is_empty() {
       let module_path = boot_jars.join(cp_sep);
       args.push("--module-path".into());
       args.push(module_path);
       args.push("--add-modules".into());
       args.push("cpw.mods.bootstraplauncher,cpw.mods.securejarhandler".into());
   }
   ```

2. **Use empty classpath:**
   ```rust
   args.push("-cp".into());
   args.push(".".to_string());
   ```

## Why This Works

1. **`--module-path`**: All bootstrap jars (bootstraplauncher, securejarhandler, AND ASM) are on module path
2. **`--add-modules`**: Explicitly loads bootstraplauncher and securejarhandler modules
3. **ASM as automatic modules**: ASM jars have `Automatic-Module-Name` in MANIFEST.MF, so JPMS resolves them as dependencies of securejarhandler
4. **`-DlegacyClassPath`**: BootstrapLauncher loads all game/mod jars from this property
5. **`-DignoreList`**: Prevents BootstrapLauncher from reloading bootstrap jars

**Key insight:** When securejarhandler is on the module path, it requires `org.objectweb.asm` as a module dependency. Therefore, ASM must also be on the module path, not the regular classpath.

## Expected Output

When launching Forge, you should now see:
```
Module path (7 jars): ["...\\bootstraplauncher-1.1.2.jar", "...\\securejarhandler-2.1.6.jar", "...\\asm-9.5.jar"]
```

And the game should start without module errors.

## Testing Steps

1. Rebuild the launcher:
   ```bash
   cd mlauncher-tauri
   npm run tauri build
   ```

2. Launch a Forge 1.20.1 instance

3. Verify in logs:
   - "Module path (2 jars)" message appears
   - No "Module cpw.mods.securejarhandler not found" error
   - Game launches successfully

## Related Documentation

- **MODULE_PATH_FIX.md**: Detailed technical explanation
- **ASM_CLASSPATH_FIX.md**: Previous fix for ASM libraries
- **BUILD_PATH_SETUP.md**: Build environment setup

## Compatibility

- ✅ Forge 1.17+ (uses BootstrapLauncher)
- ✅ Java 17+
- ✅ Windows, Linux, macOS
- ✅ Fabric (uses different loader, not affected)
- ✅ Vanilla (doesn't use BootstrapLauncher)

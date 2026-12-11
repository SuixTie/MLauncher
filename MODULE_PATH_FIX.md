# Module Path Fix for Forge BootstrapLauncher

## Problem

When launching Forge 1.20.1 with Java 17+, the game crashes with:
```
Exception in thread "main" java.lang.module.FindException: Module cpw.mods.securejarhandler not found, required by cpw.mods.modlauncher
```

## Root Cause

The Java Platform Module System (JPMS) introduced in Java 9+ requires modular JARs to be on the `--module-path`, not just the regular classpath (`-cp`).

The previous implementation put all bootstrap jars (bootstraplauncher, securejarhandler, and ASM) on the `-cp`:
```
-cp bootstraplauncher.jar;securejarhandler.jar;asm-*.jar
```

This works for regular class loading, but **doesn't expose the jars as modules** to JPMS. When `cpw.mods.modlauncher` tries to require the `cpw.mods.securejarhandler` module, Java can't find it because it's not on the module path.

## Solution

Put **all** bootstrap jars (bootstraplauncher, securejarhandler, AND ASM) on the `--module-path`:

### New Launch Command Structure

```bash
java \
  --module-path "bootstraplauncher.jar;securejarhandler.jar;asm-9.5.jar;asm-commons-9.5.jar;..." \
  --add-modules cpw.mods.bootstraplauncher,cpw.mods.securejarhandler \
  -cp "." \
  -DlegacyClassPath="<all other jars>" \
  -DignoreList="bootstraplauncher-1.1.2.jar,securejarhandler-2.1.6.jar,..." \
  cpw.mods.bootstraplauncher.BootstrapLauncher
```

### Why ALL Bootstrap Jars Need Module Path

Initially, I tried putting only bootstraplauncher and securejarhandler on `--module-path`, with ASM on `-cp`. This failed with:

```
Module org.objectweb.asm not found, required by cpw.mods.securejarhandler
```

**Why?** When a jar is on the module path, JPMS treats it as a module and enforces module dependencies. The `securejarhandler` module declares a dependency on `org.objectweb.asm`, so ASM **must also be on the module path** for JPMS to resolve it.

ASM jars contain `Automatic-Module-Name` in their MANIFEST.MF, so they work as automatic modules when on the module path.

## Code Changes

In `src-tauri/src/lib.rs`, the `launch_game` function now:

1. Puts **all** boot jars (bootstraplauncher, securejarhandler, AND ASM) on module path:
   ```rust
   if !boot_jars.is_empty() {
       let module_path = boot_jars.join(cp_sep);
       args.push("--module-path".into());
       args.push(module_path);
       args.push("--add-modules".into());
       // Явно загружаем bootstrap модули, ASM загрузится автоматически как зависимость
       args.push("cpw.mods.bootstraplauncher,cpw.mods.securejarhandler".into());
   }
   ```

2. Uses empty classpath (Java still requires `-cp` flag):
   ```rust
   args.push("-cp".into());
   args.push(".".to_string());
   ```

### Why This Works

1. **`--module-path`**: All bootstrap jars (including ASM) are available as modules
2. **`--add-modules`**: Explicitly loads bootstraplauncher and securejarhandler
3. **ASM as automatic modules**: ASM jars have `Automatic-Module-Name` in MANIFEST.MF, so JPMS can resolve them as dependencies
4. **`-DlegacyClassPath`**: BootstrapLauncher loads all game/mod jars from this property
5. **`-DignoreList`**: Prevents BootstrapLauncher from reloading bootstrap jars

## Testing

1. Delete existing Forge installation to force fresh download:
   ```bash
   rm -rf "C:\Users\User\AppData\Roaming\com.mlauncher.dev\minecraft_files\libraries\cpw"
   ```

2. Launch Forge 1.20.1 instance

3. Check logs for:
   ```
   Module path (7 jars): ["...\\bootstraplauncher-1.1.2.jar", "...\\securejarhandler-2.1.6.jar", "...\\asm-9.5.jar"]
   ```

4. Game should start without `Module org.objectweb.asm not found` error

## Related Issues

- **ASM_CLASSPATH_FIX.md**: Previous fix for ASM libraries on classpath
- **FABRIC_SUPPORT.md**: Fabric uses a different loader (doesn't need module path)

## References

- [Java Module System (JPMS)](https://www.oracle.com/corporate/features/understanding-java-9-modules.html)
- [Forge BootstrapLauncher](https://github.com/MinecraftForge/bootstraplauncher)
- [Module Path vs Classpath](https://docs.oracle.com/javase/9/migrate/toc.htm#JSMIG-GUID-2F61F3A9-0979-46A4-8B49-325BA0EE8B66)

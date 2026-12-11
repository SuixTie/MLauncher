# Forge ASM Classpath Fix

## Problem

When launching Minecraft 1.20.1 with Forge, the game crashed with:

```
Exception in thread "main" java.lang.NoClassDefFoundError: org/objectweb/asm/ClassVisitor
    at cpw.mods.jarhandling.JarMetadata.from(JarMetadata.java:41)
    ...
Caused by: java.lang.ClassNotFoundException: org.objectweb.asm.ClassVisitor
```

And after initial fix:

```
Exception in thread "main" java.lang.module.FindException: Module org.objectweb.asm.tree.analysis not found, required by org.spongepowered.mixin
```

## Root Cause

For Forge 1.17+ using `cpw.mods.bootstraplauncher.BootstrapLauncher`, the launcher splits the classpath into two parts:

1. **Bootstrap classpath** (`-cp`): Contains only the jars needed to start the bootstrap launcher
2. **Legacy classpath** (`-DlegacyClassPath`): Contains all other libraries

The original implementation only included `bootstraplauncher.jar` and `securejarhandler.jar` in the bootstrap classpath. However, `securejarhandler` has a **critical dependency on ALL ASM libraries** (ObjectWeb ASM - a bytecode manipulation framework).

Without the complete ASM library family in the bootstrap classpath, the module system cannot resolve dependencies, causing `NoClassDefFoundError` and `FindException`.

## Solution

Updated the bootstrap classpath filter to include **all ASM libraries** by detecting the `org.ow2.asm` or `org.objectweb.asm` package path:

```rust
// В -cp: bootstraplauncher + securejarhandler + ASM (нужны до построения модульного слоя)
// ASM библиотеки (asm, asm-commons, asm-tree, asm-analysis, asm-util) требуются securejarhandler
let boot_jars: Vec<&str> = all_jars.iter().copied().filter(|p| {
    let lower = p.to_lowercase();
    let is_asm = lower.contains("/ow2/asm/") || lower.contains("\\ow2\\asm\\")
        || lower.contains("/objectweb/asm") || lower.contains("\\objectweb\\asm");
    lower.contains("bootstraplauncher") 
        || lower.contains("securejarhandler")
        || is_asm
}).collect();
```

This filter now includes:
- `bootstraplauncher-*.jar`
- `securejarhandler-*.jar`
- **All ASM libraries** from `org.ow2.asm` or `org.objectweb.asm` packages:
  - `asm-9.5.jar` (core)
  - `asm-commons-9.5.jar`
  - `asm-tree-9.5.jar`
  - `asm-analysis-9.5.jar`
  - `asm-util-9.5.jar`

## Why This Approach Works

The filter detects ASM libraries by their Maven group ID path (`org/ow2/asm/` or `org\ow2\asm\` on Windows), which catches:
- `libraries/org/ow2/asm/asm/9.5/asm-9.5.jar`
- `libraries/org/ow2/asm/asm-commons/9.5/asm-commons-9.5.jar`
- `libraries/org/ow2/asm/asm-tree/9.5/asm-tree-9.5.jar`
- `libraries/org/ow2/asm/asm-analysis/9.5/asm-analysis-9.5.jar`
- `libraries/org/ow2/asm/asm-util/9.5/asm-util-9.5.jar`

This is more reliable than matching jar filenames because it works regardless of version numbers or naming variations.

## ASM Libraries

The ASM library family includes:
- **asm**: Core ASM library for bytecode manipulation
- **asm-commons**: Common transformations and adapters
- **asm-tree**: Tree API for bytecode manipulation
- **asm-analysis**: Static analysis framework (provides `org.objectweb.asm.tree.analysis` module)
- **asm-util**: Utilities for debugging and tracing

All of these are required by `securejarhandler` and `mixin` for jar file inspection and module system setup.

## Testing

After this fix:
1. Rebuild the launcher: `cargo build`
2. Launch Minecraft 1.20.1 with Forge
3. Verify the bootstrap classpath includes all ASM libraries in the console output:
   ```
   Bootstrap CP (7+ jars): ["bootstraplauncher-1.1.2.jar", "securejarhandler-2.1.6.jar", "asm-analysis-9.5.jar", "asm-commons-9.5.jar", "asm-tree-9.5.jar", ...]
   ```
4. Game should launch successfully without `NoClassDefFoundError` or `FindException`

## Related Files

- `src-tauri/src/lib.rs`: Lines ~1973-2005 (bootstrap classpath construction)

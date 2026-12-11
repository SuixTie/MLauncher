# Quick Fix: Forge Module Path Issue

## The Problem
```
Module org.objectweb.asm not found, required by cpw.mods.securejarhandler
```

## The Solution
Put **ALL** bootstrap jars (bootstraplauncher + securejarhandler + ASM) on `--module-path`.

## Why?
When `securejarhandler` is on the module path, JPMS enforces its module dependencies. Since it requires `org.objectweb.asm`, ASM must also be on the module path (not just `-cp`).

## What Changed
```rust
// OLD: Split bootstrap jars between module-path and -cp
--module-path "bootstraplauncher.jar;securejarhandler.jar"
-cp "asm-*.jar"

// NEW: All bootstrap jars on module-path
--module-path "bootstraplauncher.jar;securejarhandler.jar;asm-*.jar"
-cp "."
```

## Expected Log Output
```
Module path (7 jars): ["...\\bootstraplauncher-1.1.2.jar", "...\\securejarhandler-2.1.6.jar", "...\\asm-9.5.jar"]
```

## Rebuild & Test
```bash
cd mlauncher-tauri
npm run tauri build
```

Then launch Forge 1.20.1 - should work without module errors.

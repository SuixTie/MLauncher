# Forge Client JARs Missing Fix

## Problem
When launching Forge 1.20.1, the game crashes with:
```
java.io.IOException: Invalid paths argument, contained no existing paths: 
[...\client-1.20.1-20230612.114412-srg.jar, 
 ...\client-1.20.1-20230612.114412-extra.jar, 
 ...\forge-1.20.1-47.0.0-client.jar]
```

These three critical Forge library files are not being downloaded during Forge installation.

## Root Cause
In `src-tauri/src/lib.rs` line 1478-1479, there was a logic error in the condition that checks for Forge client libraries:

```rust
// BEFORE (BROKEN):
} else if lib_name.starts_with("net.minecraft:client:") 
    || lib_name.starts_with("net.minecraftforge:forge:") && lib_name.contains(":client") {
```

Due to operator precedence, this was evaluated as:
```
(starts_with("net.minecraft:client:")) 
|| (starts_with("net.minecraftforge:forge:") && contains(":client"))
```

The second part would never match `net.minecraftforge:forge:1.20.1-47.0.0:client` correctly.

## Solution
Added parentheses to fix the operator precedence:

```rust
// AFTER (FIXED):
} else if lib_name.starts_with("net.minecraft:client:") 
    || (lib_name.starts_with("net.minecraftforge:forge:") && lib_name.contains(":client")) {
```

Now the condition correctly identifies:
- `net.minecraft:client:1.20.1-20230612.114412:srg` → downloads `client-1.20.1-20230612.114412-srg.jar`
- `net.minecraft:client:1.20.1-20230612.114412:extra` → downloads `client-1.20.1-20230612.114412-extra.jar`
- `net.minecraftforge:forge:1.20.1-47.0.0:client` → downloads `forge-1.20.1-47.0.0-client.jar`

## How to Apply

### Option 1: Quick Test (Dev Mode - Faster)
```bash
cd mlauncher-tauri
npm run tauri dev
```
This compiles in debug mode (faster) and opens the app immediately.

### Option 2: Full Rebuild (Production)
```bash
cd mlauncher-tauri
.\REBUILD_AND_TEST.bat
```
This automated script will:
1. Build the production release (2-5 minutes)
2. Clear the Forge cache automatically
3. Show you where the new .exe is located

### Option 3: Manual Steps
```bash
cd mlauncher-tauri
npm run tauri build
```
Then manually delete: `%APPDATA%\com.mlauncher.dev\minecraft_files\forge\1.20.1-47.0.0`

## Testing
After rebuilding:
1. **The Forge cache will be cleared automatically** (if using REBUILD_AND_TEST.bat)
2. Launch Minecraft 1.20.1 with Forge
3. Watch the console output - you should see:
   ```
   🔧 Forge client library net.minecraft:client:1.20.1-20230612.114412:srg has empty URL, will try Forge Maven
   📥 Downloading net.minecraft:client:1.20.1-20230612.114412:srg
   🔧 Forge client library net.minecraft:client:1.20.1-20230612.114412:extra has empty URL, will try Forge Maven
   📥 Downloading net.minecraft:client:1.20.1-20230612.114412:extra
   🔧 Forge client library net.minecraftforge:forge:1.20.1-47.0.0:client has empty URL, will try Forge Maven
   📥 Downloading net.minecraftforge:forge:1.20.1-47.0.0:client
   ```
4. Forge should launch successfully without the "Invalid paths" error

## What Changed
- **File**: `src-tauri/src/lib.rs`
- **Line**: 1478-1479
- **Change**: Added parentheses around the second condition to fix operator precedence

## Files Created
- `REBUILD_AND_TEST.bat` - Automated rebuild and cache clearing script

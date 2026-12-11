# Forge Client JARs Download Flow

## Visual Flow Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│  Forge Installation Process                                      │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│  1. Download Forge Installer JAR                                 │
│     https://maven.minecraftforge.net/.../forge-*-installer.jar  │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│  2. Extract version.json from Installer                          │
│     Contains: mainClass, libraries[], arguments                  │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│  3. Parse Libraries from version.json                            │
│     Example library entry:                                       │
│     {                                                            │
│       "name": "net.minecraft:client:1.20.1-...:srg",            │
│       "downloads": {                                             │
│         "artifact": { "url": "" }  ← EMPTY!                     │
│       }                                                          │
│     }                                                            │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│  4. Download Each Library                                        │
│                                                                  │
│     FOR EACH library in libraries[]:                            │
│                                                                  │
│       ┌─────────────────────────────────────────┐              │
│       │  Check: Does library have URL?          │              │
│       └─────────────────────────────────────────┘              │
│                     │                                           │
│         ┌───────────┴───────────┐                              │
│         │                       │                              │
│         ▼                       ▼                              │
│    ┌─────────┐           ┌──────────┐                         │
│    │ Has URL │           │ Empty URL│                         │
│    └─────────┘           └──────────┘                         │
│         │                       │                              │
│         │                       ▼                              │
│         │              ┌─────────────────────┐                │
│         │              │ Is it ASM library?  │                │
│         │              └─────────────────────┘                │
│         │                 │              │                     │
│         │                 ▼              ▼                     │
│         │            ┌──────┐      ┌─────────┐               │
│         │            │ YES  │      │   NO    │               │
│         │            └──────┘      └─────────┘               │
│         │                 │              │                     │
│         │                 │              ▼                     │
│         │                 │    ┌──────────────────────────┐  │
│         │                 │    │ Is it Forge client JAR?  │  │
│         │                 │    │ (net.minecraft:client:*  │  │
│         │                 │    │  or forge:*:client)      │  │
│         │                 │    └──────────────────────────┘  │
│         │                 │         │              │          │
│         │                 │         ▼              ▼          │
│         │                 │    ┌──────┐      ┌─────────┐    │
│         │                 │    │ YES  │      │   NO    │    │
│         │                 │    └──────┘      └─────────┘    │
│         │                 │         │              │          │
│         │                 │         │              ▼          │
│         │                 │         │         ┌────────┐     │
│         │                 │         │         │ SKIP   │     │
│         │                 │         │         │(embedded)│   │
│         │                 │         │         └────────┘     │
│         │                 │         │                         │
│         ▼                 ▼         ▼                         │
│    ┌─────────────────────────────────────┐                   │
│    │  Download from appropriate source:  │                   │
│    │  • Has URL → Use that URL           │                   │
│    │  • ASM → Maven Central              │                   │
│    │  • Forge client → Forge Maven       │  ← THE FIX!      │
│    └─────────────────────────────────────┘                   │
│                     │                                          │
│                     ▼                                          │
│            ┌─────────────────┐                                │
│            │ Save to:        │                                │
│            │ libraries/      │                                │
│            │   {group}/      │                                │
│            │     {artifact}/ │                                │
│            │       {version}/│                                │
│            │         {jar}   │                                │
│            └─────────────────┘                                │
│                                                                │
└────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│  5. Validate Critical Files                                      │
│     Check if these exist:                                        │
│     ✓ client-*-srg.jar                                          │
│     ✓ client-*-extra.jar                                        │
│     ✓ forge-*-client.jar                                        │
│                                                                  │
│     If missing → Print warning                                   │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│  6. Build Classpath & Launch                                     │
│     All libraries → Classpath → Java launch                      │
└─────────────────────────────────────────────────────────────────┘
```

## Key Decision Points

### Decision 1: Library Has Empty URL

**Location:** Line ~1467 in `lib.rs`

```rust
if let Some(url) = lib["downloads"]["artifact"]["url"].as_str() {
    if url.is_empty() {
        // Decision tree starts here
    }
}
```

### Decision 2: Is it ASM?

**Check:**
```rust
if lib_name.contains("ow2.asm") || lib_name.starts_with("org.ow2.asm")
```

**Action:** Download from Maven Central
```
https://repo1.maven.org/maven2/{group}/{artifact}/{version}/{jar}
```

### Decision 3: Is it Forge Client JAR? ⭐ NEW

**Check:**
```rust
if lib_name.starts_with("net.minecraft:client:") 
    || lib_name.starts_with("net.minecraftforge:forge:") && lib_name.contains(":client")
```

**Action:** Download from Forge Maven
```
https://maven.minecraftforge.net/{group}/{artifact}/{version}/{jar}
```

**Examples:**
- `net.minecraft:client:1.20.1-20230612.114412:srg`
  → `https://maven.minecraftforge.net/net/minecraft/client/1.20.1-20230612.114412/client-1.20.1-20230612.114412-srg.jar`

- `net.minecraft:client:1.20.1-20230612.114412:extra`
  → `https://maven.minecraftforge.net/net/minecraft/client/1.20.1-20230612.114412/client-1.20.1-20230612.114412-extra.jar`

- `net.minecraftforge:forge:1.20.1-47.0.0:client`
  → `https://maven.minecraftforge.net/net/minecraftforge/forge/1.20.1-47.0.0/forge-1.20.1-47.0.0-client.jar`

### Decision 4: Otherwise

**Action:** Skip (assume embedded in installer)

## Before vs After

### Before (Broken) ❌

```
Empty URL → Skip → File missing → Launch fails
```

**Result:**
```
Exception: Invalid paths argument, contained no existing paths: [
  client-1.20.1-20230612.114412-srg.jar,
  client-1.20.1-20230612.114412-extra.jar,
  forge-1.20.1-47.0.0-client.jar
]
```

### After (Fixed) ✅

```
Empty URL → Detect Forge client JAR → Download from Forge Maven → Launch succeeds
```

**Result:**
```
📥 Downloading net.minecraft:client:1.20.1-20230612.114412:srg
📥 Downloading net.minecraft:client:1.20.1-20230612.114412:extra
📥 Downloading net.minecraftforge:forge:1.20.1-47.0.0:client
✅ Forge Loader installed
✅ Game launches successfully
```

## File Locations

### Downloaded Files

```
C:\Users\User\AppData\Roaming\com.mlauncher.dev\minecraft_files\
└── libraries\
    ├── net\
    │   └── minecraft\
    │       └── client\
    │           └── 1.20.1-20230612.114412\
    │               ├── client-1.20.1-20230612.114412-srg.jar     ← Downloaded
    │               └── client-1.20.1-20230612.114412-extra.jar   ← Downloaded
    └── net\
        └── minecraftforge\
            └── forge\
                └── 1.20.1-47.0.0\
                    └── forge-1.20.1-47.0.0-client.jar            ← Downloaded
```

### Forge Configuration

```
C:\Users\User\AppData\Roaming\com.mlauncher.dev\minecraft_files\
└── forge\
    └── 1.20.1-47.0.0\
        ├── version.json      ← Extracted from installer
        └── win_args.txt      ← Extracted from installer
```

## Summary

The fix adds a new branch to the library download decision tree that:
1. Detects Forge client JARs by their Maven coordinates
2. Downloads them from Forge Maven instead of skipping
3. Validates they were downloaded successfully
4. Enables Forge to launch without missing file errors

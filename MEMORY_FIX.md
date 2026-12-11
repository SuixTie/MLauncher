# Memory Issue Fix

## Problem
The application was crashing with "Out of Memory" error when launched in dev mode. The error occurred in the WebView/browser engine, not in the Rust backend.

## Root Cause
The React App component was keeping **ALL pages mounted simultaneously** using `display: none` to toggle visibility. This meant:
- HomePage, InstancesPage, ModsPage, ResourcePacksPage, ShadersPage, ModpacksPage, and ModDetailPage were ALL in memory at the same time
- Each page maintained its own state, event listeners, and data
- Multiple heavy components running background operations (mod sync, searches, etc.)
- WebView ran out of memory trying to maintain all this

## Solution
Changed from hiding pages with `display: none` to **conditional rendering**:

### Before:
```tsx
<div style={{ display: currentPage === "home" ? "flex" : "none" }}>
  <HomePage />
</div>
<div style={{ display: currentPage === "mods" ? "flex" : "none" }}>
  <ModsPage />
</div>
// All pages always mounted...
```

### After:
```tsx
{currentPage === "home" && <div style={{ display: "flex" }}><HomePage /></div>}
{currentPage === "mods" && <div style={{ display: "flex" }}><ModsPage /></div>}
// Only active page is mounted
```

## Benefits
- **Significantly reduced memory footprint** - only the active page is in memory
- **Faster page switching** - no need to hide/show heavy DOM trees
- **Better performance** - fewer active event listeners and background operations
- **Cleaner unmount** - pages properly cleanup when navigating away

## Additional Fixes
Also fixed Rust compilation warnings:
- Removed `mut` from unused mutable variable `child` (line 3181)
- Prefixed unused variable `boot_cp` with `_` (line 3040)

## Testing
After these changes:
1. Dev server should launch without memory errors
2. Navigation between pages should be smoother
3. Memory usage should remain stable during extended use

# Fixing Modrinth API Connection Errors

## Problems Identified

1. **500 Internal Server Error** - Port 1421 is already in use by another dev server instance
2. **ERR_CONNECTION_CLOSED** - Modrinth API requests are being blocked (likely CORS or rate limiting)

## Solutions Implemented

### 1. Fix Port 1421 Conflict

**Problem:** The Vite dev server can't start because port 1421 is already in use by PID 24244

**Solution:**
```cmd
taskkill /PID 24244 /F
```

Then restart your dev server:
```cmd
run-tauri-dev.bat
```

Or from the mlauncher-tauri directory:
```cmd
npm run tauri dev
```

### 2. Modrinth API Proxy (CORS Fix)

I've added a Tauri backend command that proxies Modrinth API requests to avoid CORS issues.

**Changes made:**

#### Backend (Rust)
- Added `fetch_modrinth_api` command in `src-tauri/src/lib.rs`
- This command makes HTTP requests from the Rust backend (bypasses CORS)
- Registered in the invoke_handler

#### Frontend (TypeScript)
- Created `src/utils/modrinthProxy.ts` with helper functions
- Updated `src/store.ts` to use fallback proxy when direct requests fail
- Modified functions:
  - `mrSearch()` - Now tries direct fetch first, falls back to proxy
  - `mrProject()` - Same fallback logic
  - `resolveOrganizationName()` - Same fallback logic

**How it works:**
1. First tries direct `fetch()` to Modrinth API
2. If that fails (CORS/network error), automatically falls back to Tauri proxy
3. Proxy makes request from Rust backend (no CORS restrictions)

### 3. Testing the Fix

After killing the old process and restarting:

1. The dev server should start successfully on port 1421
2. Modrinth API requests should work via the proxy fallback
3. Check the browser console - you should see log messages like:
   - `Direct Modrinth API failed, trying Tauri proxy:` (if direct fails)
   - `🌐 Proxying Modrinth API request:` (in the Rust console/terminal)

### 4. Additional Improvements

The proxy implementation includes:
- User-Agent header for better API compliance
- 30-second timeout
- Proper error handling
- Caching still works (same as before)

## Quick Start

```cmd
# 1. Kill the old process
taskkill /PID 24244 /F

# 2. Navigate to project
cd "d:\MLauncher design\mlauncher-tauri"

# 3. Start the dev server
npm run tauri dev
```

## If Issues Persist

### Check for other processes on port 1421:
```cmd
netstat -ano | findstr :1421
```

### Kill any process using the port:
```cmd
taskkill /PID <PID_NUMBER> /F
```

### Check Rust compilation:
If you see Rust errors, make sure `reqwest` is in Cargo.toml:
```toml
[dependencies]
reqwest = { version = "0.11", features = ["json"] }
```

### Clear browser cache:
Sometimes cached API responses can cause issues. Try:
- Hard refresh: `Ctrl + Shift + R`
- Clear browser cache
- Restart browser

## Monitoring

Watch for these log messages:

**Success:**
- `✅ Found: "Mod Name" (score=XXX) for filename`
- API requests completing without errors

**Warnings (but still working):**
- `Direct Modrinth API failed, trying Tauri proxy:` - This is fine, proxy will handle it

**Errors (need investigation):**
- `Both direct and proxy Modrinth requests failed:` - Network might be down
- `Modrinth API unavailable:` - Check internet connection

# MLauncher

Cross-platform desktop Minecraft launcher for **Windows and Linux**, built with Tauri 2, React, TypeScript, and Rust.

MLauncher manages separate Minecraft instances, downloads the required game files and Java runtime, and provides a built-in Modrinth catalogue for mods, resource packs, shaders, and modpacks.

## Features

- **Instance management** — create, edit, back up, export, and delete isolated Minecraft installations.
- **Mod loaders** — launch Vanilla, Fabric, Forge, and NeoForge instances.
- **Automatic Java setup** — downloads a compatible Eclipse Temurin JDK for the selected Minecraft version; system and custom Java installations are also supported.
- **Modrinth integration** — search, filter, install, update, enable, disable, and remove content without leaving the launcher.
- **Modpack support** — browse Modrinth modpacks and import `.mrpack` files.
- **Custom game directories** — keep instances in the application data directory or choose another location.
- **Backups** — create and manage instance backups.
- **Desktop integration** — native windows, file dialogs, folder opening, and cross-platform process handling.
- **Windows and Linux builds** — NSIS/MSI installers on Windows; AppImage, DEB, and RPM packages on Linux.

## Technology

| Layer | Tools |
| --- | --- |
| Desktop runtime | Tauri 2 |
| Backend | Rust, Tokio, Reqwest |
| Frontend | React 18, TypeScript, Zustand |
| Build tooling | Vite, npm, Cargo |
| Tests | Vitest, Testing Library, fast-check |

## Requirements

All platforms:

- Node.js 20 or newer
- npm
- Rust and Cargo
- Tauri 2 system dependencies

### Fedora Linux

Tested on **Fedora 44 KDE**. Install the compiler, Rust, Node.js, and native Tauri dependencies:

```bash
sudo dnf install \
  nodejs npm rust cargo gcc gcc-c++ make pkgconf-pkg-config \
  webkit2gtk4.1-devel gtk3-devel libsoup3-devel openssl-devel \
  libappindicator-gtk3-devel librsvg2-devel patchelf xdg-utils
```

### Windows

Install:

- Node.js 20+
- Rust via `rustup`
- Microsoft C++ Build Tools
- WebView2 Runtime, included with current Windows 10 and Windows 11 installations

## Run from source

Clone the repository and install the JavaScript dependencies:

```bash
git clone https://github.com/SuixTie/MLauncher.git
cd MLauncher
npm ci
```

Start the native application with hot reload:

```bash
npm run dev:app
```

On Linux, the equivalent helper script is:

```bash
./dev.sh
```

## Build

### Linux: AppImage, DEB, and RPM

```bash
npm ci
npm run build:linux
```

Or use the helper script, which installs dependencies before building:

```bash
./build-linux.sh
```

Build outputs are written to:

```text
src-tauri/target/release/bundle/appimage/
src-tauri/target/release/bundle/deb/
src-tauri/target/release/bundle/rpm/
```

Run an AppImage directly:

```bash
chmod +x src-tauri/target/release/bundle/appimage/*.AppImage
src-tauri/target/release/bundle/appimage/*.AppImage
```

Install the Fedora package instead:

```bash
sudo dnf install ./src-tauri/target/release/bundle/rpm/*.rpm
```

### Windows: NSIS and MSI

```bash
npm ci
npm run build:app
```

Build outputs are written to:

```text
src-tauri/target/release/bundle/nsis/
src-tauri/target/release/bundle/msi/
```

## Validation

```bash
# Frontend unit tests
npm test

# TypeScript and production frontend build
npm run build

# Rust backend checks
cargo check --manifest-path src-tauri/Cargo.toml
```

## Application data

By default, MLauncher stores settings, instances, downloaded Java runtimes, and game files in the operating system's application data directory:

- Linux: `~/.local/share/com.mlauncher.dev/`
- Windows: `%APPDATA%\com.mlauncher.dev\`

A custom instance location can be selected in **Settings → Minecraft Directory**.

## Project structure

```text
MLauncher/
├── src/                         React frontend and tests
│   ├── components/              Application pages and UI components
│   ├── hooks/                   Search, installation, and synchronization hooks
│   ├── store.ts                 Zustand state and persistence
│   └── utils/                   Frontend utilities
├── public/                      Static frontend assets
├── src-tauri/                   Native Rust application
│   ├── src/                     Game, Java, Modrinth, and filesystem commands
│   ├── capabilities/            Tauri permissions
│   ├── icons/                   Application icons
│   └── tauri.conf.json          Window and cross-platform bundle configuration
├── .github/workflows/           Continuous integration
├── build-linux.sh               Linux dependency check and package build
├── dev.sh                       Linux development launcher
└── package.json                 npm scripts and frontend dependencies
```

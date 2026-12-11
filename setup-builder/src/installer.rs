use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc::Sender;

#[derive(Debug, Clone)]
pub enum InstallMessage {
    Progress(u32, String),  // percent, message
    Done(PathBuf),
    Error(String),
}

pub fn check_tool(tool: &str) -> bool {
    Command::new("cmd")
        .args(["/C", tool, "--version"])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

pub fn get_tool_version(tool: &str) -> Option<String> {
    Command::new("cmd")
        .args(["/C", tool, "--version"])
        .output()
        .ok()
        .and_then(|o| {
            let out = String::from_utf8_lossy(&o.stdout).trim().to_string();
            let err = String::from_utf8_lossy(&o.stderr).trim().to_string();
            let v = if !out.is_empty() { out } else { err };
            if v.is_empty() { None } else { Some(v.lines().next().unwrap_or("").to_string()) }
        })
}

pub fn install_nodejs(tx: &Sender<InstallMessage>) {
    tx.send(InstallMessage::Progress(5, "Скачивание Node.js...".into())).ok();

    let url = "https://nodejs.org/dist/v20.18.0/node-v20.18.0-x64.msi";
    let tmp = std::env::temp_dir().join("node_installer.msi");

    match download_file(url, &tmp) {
        Ok(_) => {
            tx.send(InstallMessage::Progress(15, "Установка Node.js...".into())).ok();
            let status = Command::new("msiexec")
                .args(["/i", tmp.to_str().unwrap(), "/quiet", "/norestart"])
                .status();
            match status {
                Ok(s) if s.success() => {
                    tx.send(InstallMessage::Progress(25, "Node.js установлен".into())).ok();
                }
                _ => {
                    tx.send(InstallMessage::Error("Не удалось установить Node.js".into())).ok();
                }
            }
        }
        Err(e) => {
            tx.send(InstallMessage::Error(format!("Ошибка скачивания Node.js: {}", e))).ok();
        }
    }
}

pub fn install_rust(tx: &Sender<InstallMessage>) {
    tx.send(InstallMessage::Progress(5, "Скачивание Rust...".into())).ok();

    let url = "https://static.rust-lang.org/rustup/dist/x86_64-pc-windows-msvc/rustup-init.exe";
    let tmp = std::env::temp_dir().join("rustup-init.exe");

    match download_file(url, &tmp) {
        Ok(_) => {
            tx.send(InstallMessage::Progress(15, "Установка Rust...".into())).ok();
            let status = Command::new(&tmp)
                .args(["-y", "--default-toolchain", "stable"])
                .status();
            match status {
                Ok(s) if s.success() => {
                    tx.send(InstallMessage::Progress(25, "Rust установлен".into())).ok();
                }
                _ => {
                    tx.send(InstallMessage::Error("Не удалось установить Rust".into())).ok();
                }
            }
        }
        Err(e) => {
            tx.send(InstallMessage::Error(format!("Ошибка скачивания Rust: {}", e))).ok();
        }
    }
}

fn download_file(url: &str, dest: &Path) -> Result<(), String> {
    let client = reqwest::blocking::Client::builder()
        .danger_accept_invalid_certs(false)
        .build()
        .map_err(|e| e.to_string())?;

    let mut response = client.get(url).send().map_err(|e| e.to_string())?;
    let mut file = std::fs::File::create(dest).map_err(|e| e.to_string())?;
    std::io::copy(&mut response, &mut file).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn run_build(install_dir: PathBuf, tx: Sender<InstallMessage>) {
    std::thread::spawn(move || {
        // Определяем директорию с исходниками (рядом с setup.exe)
        let exe_path = std::env::current_exe().unwrap();
        let exe_dir = exe_path.parent().unwrap().to_path_buf();
        let src_dir = find_source_dir(&exe_dir);

        // Шаг 1: Проверка/установка Node.js
        tx.send(InstallMessage::Progress(2, "Проверка Node.js...".into())).ok();
        if !check_tool("node") {
            install_nodejs(&tx);
            if !check_tool("node") {
                tx.send(InstallMessage::Error(
                    "Node.js не установлен. Установите вручную: https://nodejs.org".into()
                )).ok();
                return;
            }
        }

        // Шаг 2: Проверка/установка Rust
        tx.send(InstallMessage::Progress(10, "Проверка Rust...".into())).ok();
        if !check_tool("rustc") {
            install_rust(&tx);
            if !check_tool("rustc") {
                tx.send(InstallMessage::Error(
                    "Rust не установлен. Установите вручную: https://rustup.rs".into()
                )).ok();
                return;
            }
        }

        // Шаг 3: npm install
        tx.send(InstallMessage::Progress(30, "Установка зависимостей npm...".into())).ok();
        let status = Command::new("cmd")
            .args(["/C", "npm", "install"])
            .current_dir(&src_dir)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
        if !status.map(|s| s.success()).unwrap_or(false) {
            tx.send(InstallMessage::Error("Ошибка npm install".into())).ok();
            return;
        }

        // Шаг 4: npm run build (frontend)
        tx.send(InstallMessage::Progress(50, "Сборка интерфейса...".into())).ok();
        let status = Command::new("cmd")
            .args(["/C", "npm", "run", "build"])
            .current_dir(&src_dir)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
        if !status.map(|s| s.success()).unwrap_or(false) {
            tx.send(InstallMessage::Error("Ошибка сборки frontend".into())).ok();
            return;
        }

        // Шаг 5: cargo build --release
        tx.send(InstallMessage::Progress(65, "Компиляция лаунчера (может занять несколько минут)...".into())).ok();
        let tauri_dir = src_dir.join("src-tauri");
        let status = Command::new("cmd")
            .args(["/C", "cargo", "build", "--release"])
            .current_dir(&tauri_dir)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
        if !status.map(|s| s.success()).unwrap_or(false) {
            tx.send(InstallMessage::Error("Ошибка компиляции Rust".into())).ok();
            return;
        }

        // Шаг 6: Копирование exe в выбранную директорию
        tx.send(InstallMessage::Progress(90, "Копирование файлов...".into())).ok();
        let built_exe = tauri_dir.join("target").join("release").join("mlauncher.exe");
        if !built_exe.exists() {
            tx.send(InstallMessage::Error("Собранный exe не найден".into())).ok();
            return;
        }

        let dest_dir = install_dir.join("MLauncher");
        if let Err(e) = std::fs::create_dir_all(&dest_dir) {
            tx.send(InstallMessage::Error(format!("Не удалось создать папку: {}", e))).ok();
            return;
        }

        let dest_exe = dest_dir.join("MLauncher.exe");
        if let Err(e) = std::fs::copy(&built_exe, &dest_exe) {
            tx.send(InstallMessage::Error(format!("Ошибка копирования: {}", e))).ok();
            return;
        }

        // Создаём ярлык на рабочем столе
        create_desktop_shortcut(&dest_exe);

        tx.send(InstallMessage::Progress(100, "Готово!".into())).ok();
        tx.send(InstallMessage::Done(dest_exe)).ok();
    });
}

fn find_source_dir(exe_dir: &Path) -> PathBuf {
    // Ищем package.json рядом с exe или в родительских папках
    let mut dir = exe_dir.to_path_buf();
    for _ in 0..5 {
        if dir.join("package.json").exists() && dir.join("src-tauri").exists() {
            return dir;
        }
        if let Some(parent) = dir.parent() {
            dir = parent.to_path_buf();
        } else {
            break;
        }
    }
    exe_dir.to_path_buf()
}

fn create_desktop_shortcut(target: &Path) {
    // Создаём .bat ярлык на рабочем столе как простой способ без COM
    let desktop = dirs_desktop();
    if let Some(desktop) = desktop {
        let shortcut = desktop.join("MLauncher.bat");
        let content = format!("@echo off\nstart \"\" \"{}\"\n", target.display());
        let _ = std::fs::write(shortcut, content);
    }
}

fn dirs_desktop() -> Option<PathBuf> {
    std::env::var("USERPROFILE").ok().map(|p| PathBuf::from(p).join("Desktop"))
}

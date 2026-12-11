use tauri::{Manager, Emitter};
use serde::{Deserialize, Serialize};
mod mrpack;
use scraper::{Html, Selector};
use std::sync::atomic::{AtomicBool, Ordering};
use reqwest::Client;
use std::sync::OnceLock;

fn get_http_client() -> &'static Client {
    static CLIENT: OnceLock<Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        Client::builder()
            .user_agent("MLauncher/1.0 (client; modrinth; download)")
            .timeout(std::time::Duration::from_secs(120))
            .connect_timeout(std::time::Duration::from_secs(30))
            .pool_max_idle_per_host(32)
            // Keep-Alive for HTTP/1.1
            .tcp_keepalive(std::time::Duration::from_secs(30))
            // Accept invalid certs as fallback (works around corporate proxies/antivirus SSL intercept)
            .danger_accept_invalid_certs(true)
            .build()
            .expect("Failed to build HTTP client")
    })
}

/// Rotating user agents to avoid rate limiting / blocking
const USER_AGENTS: &[&str] = &[
    "MLauncher/1.0 (modrinth; search)",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:126.0) Gecko/20100101 Firefox/126.0",
];

// Глобальный флаг отмены запуска
static LAUNCH_CANCELLED: AtomicBool = AtomicBool::new(false);

#[tauri::command]
fn cancel_launch() {
    LAUNCH_CANCELLED.store(true, Ordering::SeqCst);
    println!("🛑 Launch cancelled by user");
}

#[tauri::command]
fn reset_launch_cancel() {
    LAUNCH_CANCELLED.store(false, Ordering::SeqCst);
}

// Макрос для проверки отмены
macro_rules! check_cancelled {
    () => {
        if LAUNCH_CANCELLED.load(Ordering::SeqCst) {
            return Err("Запуск отменён пользователем".to_string());
        }
    };
}

#[derive(Clone, Serialize)]
struct LaunchProgress {
    stage: String,
    progress: f32,
    message: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct MinecraftArticle {
    pub title: String,
    pub url: String,
    pub image_url: Option<String>,
    pub description: Option<String>,
    pub date: Option<String>,
    pub category: Option<String>,
}

#[tauri::command]
async fn fetch_minecraft_news() -> Result<Vec<MinecraftArticle>, String> {
    let url = "https://www.minecraft.net/en-us/articles";
    let response = get_http_client()
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch page: {}", e))?;
    let html_content = response
        .text()
        .await
        .map_err(|e| format!("Failed to read response: {}", e))?;
    let document = Html::parse_document(&html_content);
    let article_selector = Selector::parse("article, .article-card, [class*='article']").unwrap();
    let title_selector = Selector::parse("h1, h2, h3, .title, [class*='title']").unwrap();
    let link_selector = Selector::parse("a").unwrap();
    let img_selector = Selector::parse("img").unwrap();
    let desc_selector = Selector::parse("p, .description, [class*='description']").unwrap();
    let mut articles = Vec::new();
    for element in document.select(&article_selector) {
        let mut title = String::new();
        let mut url = String::new();
        let mut image_url: Option<String> = None;
        let mut description: Option<String> = None;
        if let Some(title_elem) = element.select(&title_selector).next() {
            title = title_elem.text().collect::<Vec<_>>().join(" ").trim().to_string();
        }
        for link_elem in element.select(&link_selector) {
            if let Some(href) = link_elem.value().attr("href") {
                if href.contains("/article/") {
                    url = if href.starts_with("http") {
                        href.to_string()
                    } else {
                        format!("https://www.minecraft.net{}", href)
                    };
                    break;
                }
            }
        }
        if url.is_empty() {
            if let Some(link_elem) = element.select(&link_selector).next() {
                if let Some(href) = link_elem.value().attr("href") {
                    url = if href.starts_with("http") {
                        href.to_string()
                    } else {
                        format!("https://www.minecraft.net{}", href)
                    };
                }
            }
        }
        if let Some(img_elem) = element.select(&img_selector).next() {
            if let Some(src) = img_elem.value().attr("src") {
                image_url = Some(if src.starts_with("http") {
                    src.to_string()
                } else {
                    format!("https://www.minecraft.net{}", src)
                });
            }
        }
        if let Some(desc_elem) = element.select(&desc_selector).next() {
            let desc_text = desc_elem.text().collect::<Vec<_>>().join(" ").trim().to_string();
            if !desc_text.is_empty() && desc_text != title {
                description = Some(desc_text);
            }
        }
        if !title.is_empty() && !url.is_empty() {
            let category = if title.to_lowercase().contains("snapshot") {
                Some("snapshot".to_string())
            } else if title.to_lowercase().contains("release") {
                Some("release".to_string())
            } else {
                Some("news".to_string())
            };
            articles.push(MinecraftArticle { title, url, image_url, description, date: None, category });
        }
    }
    if articles.is_empty() {
        let link_selector = Selector::parse("a[href*='/article/']").unwrap();
        for link in document.select(&link_selector).take(20) {
            if let Some(href) = link.value().attr("href") {
                let title = link.text().collect::<Vec<_>>().join(" ").trim().to_string();
                if !title.is_empty() && title.len() > 5 {
                    let url = if href.starts_with("http") {
                        href.to_string()
                    } else {
                        format!("https://www.minecraft.net{}", href)
                    };
                    let mut image_url: Option<String> = None;
                    let img_selector = Selector::parse("img").unwrap();
                    if let Some(img_elem) = document.select(&img_selector).next() {
                        if let Some(src) = img_elem.value().attr("src") {
                            image_url = Some(if src.starts_with("http") {
                                src.to_string()
                            } else {
                                format!("https://www.minecraft.net{}", src)
                            });
                        }
                    }
                    let category = if title.to_lowercase().contains("snapshot") {
                        Some("snapshot".to_string())
                    } else if title.to_lowercase().contains("release") {
                        Some("release".to_string())
                    } else {
                        Some("news".to_string())
                    };
                    articles.push(MinecraftArticle {
                        title, url, image_url, description: None, date: None, category,
                    });
                }
            }
        }
    }
    Ok(articles)
}

#[tauri::command]
async fn fetch_modrinth_api(url: String) -> Result<String, String> {
    println!("🌐 Proxying Modrinth API request: {}", url);
    
    let client = get_http_client();
    let mut last_error = String::new();
    
    // Try different user agents across attempts to avoid 429/blocking
    for attempt in 1..=5 {
        if attempt > 1 {
            let delay = std::cmp::min(attempt * 2, 10);
            println!("  ⏳ Waiting {}s before retry attempt {}...", delay, attempt);
            tokio::time::sleep(std::time::Duration::from_secs(delay)).await;
        }
        
        // Rotate user agents
        let idx = ((attempt - 1) as usize) % USER_AGENTS.len();
        let ua = USER_AGENTS[idx];
        let request = client.get(&url).header("User-Agent", ua);
        
        println!("  ➡️ Attempt {} of 5 (ua={})", attempt, ua);
        
        match request.send().await {
            Ok(response) => {
                let status = response.status();
                
                if status == 429 {
                    // Rate limited — always retry with longer delay
                    let retry_after = response
                        .headers()
                        .get("retry-after")
                        .and_then(|v| v.to_str().ok())
                        .and_then(|v| v.parse::<u64>().ok())
                        .unwrap_or(5);
                    last_error = format!("HTTP 429 (rate limited), retry-after: {}s", retry_after);
                    println!("  ❌ {} — waiting {}s", last_error, retry_after);
                    tokio::time::sleep(std::time::Duration::from_secs(retry_after)).await;
                    continue;
                }
                
                if status.as_u16() == 403 {
                    // Forbidden — likely blocked UA, retry with different UA
                    last_error = format!("HTTP 403 (forbidden, UA might be blocked)");
                    println!("  ❌ {} — will try different UA", last_error);
                    continue;
                }
                
                if !status.is_success() {
                    return Err(format!("Modrinth API returned HTTP {}", status));
                }
                
                match response.text().await {
                    Ok(text) => {
                        if text.len() < 2 {
                            last_error = format!("Empty response ({} bytes)", text.len());
                            println!("  ❌ {}", last_error);
                            continue;
                        }
                        println!("  ✅ Proxied {} bytes", text.len());
                        return Ok(text);
                    }
                    Err(e) => {
                        last_error = format!("Failed to read response body: {}", e);
                        println!("  ❌ {}", last_error);
                    }
                }
            }
            Err(e) => {
                // Build diagnostic chain
                let mut chain = format!("{}", e);
                let err_ref: &dyn std::error::Error = &e;
                if let Some(src) = err_ref.source() {
                    let mut source: &dyn std::error::Error = src;
                    chain = format!("{} → {}", chain, source);
                    while let Some(s) = source.source() {
                        chain = format!("{} → {}", chain, s);
                        source = s;
                    }
                }
                last_error = format!("Request failed: {}", chain);
                println!("  ❌ Attempt {}: {}", attempt, last_error);
                
                // If it's a TLS error and we have more attempts, try with different strategy
                if chain.contains("tls") || chain.contains("certificate") || chain.contains("cert") {
                    println!("  🔄 TLS issue detected, will retry with HTTP/1.1 fallback");
                }
            }
        }
    }
    
    Err(format!(
        "Modrinth API unreachable after 5 attempts: {}",
        last_error
    ))
}

#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    // explorer.exe treats the URL as a single literal argument — no shell
    // parsing, so "&" and friends in a URL can't inject extra commands.
    #[cfg(target_os = "windows")]
    { std::process::Command::new("explorer").arg(&url).spawn().map_err(|e| e.to_string())?; }
    #[cfg(target_os = "macos")]
    { std::process::Command::new("open").arg(&url).spawn().map_err(|e| e.to_string())?; }
    #[cfg(target_os = "linux")]
    { std::process::Command::new("xdg-open").arg(&url).spawn().map_err(|e| e.to_string())?; }
    Ok(())
}

// ─── Mojang Piston Meta structures ──────────────────────────────────────────

#[derive(Debug, Deserialize)]
struct FabricLoaderVersion {
    version: String,
}

#[derive(Debug, Deserialize)]
struct FabricProfile {
    #[serde(rename = "mainClass")]
    main_class: String,
    libraries: Vec<FabricLibrary>,
}

#[derive(Debug, Deserialize)]
struct FabricLibrary {
    name: String,
    url: String,
}

// Структуры для Forge
#[derive(Debug, Deserialize)]
#[allow(dead_code)]
struct ForgeVersionManifest {
    versions: Vec<ForgeVersion>,
}

#[derive(Debug, Deserialize)]
#[allow(dead_code)]
struct ForgeVersion {
    version: String,
    #[serde(rename = "mcversion")]
    mc_version: String,
}

#[derive(Debug, Deserialize)]
#[allow(dead_code)]
struct ForgeInstallerProfile {
    #[serde(rename = "versionInfo")]
    version_info: ForgeVersionInfo,
}

#[derive(Debug, Deserialize)]
#[allow(dead_code)]
struct ForgeVersionInfo {
    #[serde(rename = "mainClass")]
    main_class: String,
    libraries: Vec<ForgeLibrary>,
    #[serde(rename = "minecraftArguments", default)]
    minecraft_arguments: Option<String>,
}

#[derive(Debug, Deserialize)]
#[allow(dead_code)]
struct ForgeLibrary {
    name: String,
    #[serde(default)]
    downloads: Option<ForgeLibraryDownloads>,
    #[serde(default)]
    url: Option<String>,
}

#[derive(Debug, Deserialize)]
#[allow(dead_code)]
struct ForgeLibraryDownloads {
    artifact: Option<ForgeArtifact>,
}

#[derive(Debug, Deserialize)]
#[allow(dead_code)]
struct ForgeArtifact {
    url: String,
}

#[derive(Debug, Deserialize)]
struct VersionManifest {
    versions: Vec<VersionEntry>,
}

#[derive(Debug, Deserialize)]
struct VersionEntry {
    id: String,
    url: String,
}

#[derive(Debug, Deserialize)]
#[allow(dead_code)]
struct VersionJson {
    #[serde(rename = "assetIndex")]
    asset_index: AssetIndex,
    assets: String,
    downloads: VersionDownloads,
    libraries: Vec<Library>,
    #[serde(rename = "mainClass")]
    main_class: String,
    #[serde(rename = "minecraftArguments", default)]
    minecraft_arguments: Option<String>,
    arguments: Option<Arguments>,
    #[serde(rename = "javaVersion")]
    java_version: Option<JavaVersion>,
}

#[derive(Debug, Deserialize)]
struct AssetIndex {
    id: String,
    url: String,
}

#[derive(Debug, Deserialize)]
struct VersionDownloads {
    client: Download,
}

#[derive(Debug, Deserialize)]
#[allow(dead_code)]
struct Download {
    url: String,
    sha1: String,
    size: u64,
}

#[derive(Debug, Deserialize)]
#[allow(dead_code)]
struct Library {
    name: String,
    #[serde(default)]
    url: Option<String>,
    downloads: Option<LibraryDownloads>,
    rules: Option<Vec<Rule>>,
    natives: Option<std::collections::HashMap<String, String>>,
    extract: Option<serde_json::Value>,
}

#[derive(Debug, Deserialize)]
struct LibraryDownloads {
    artifact: Option<LibraryArtifact>,
    classifiers: Option<std::collections::HashMap<String, LibraryArtifact>>,
}

#[derive(Debug, Deserialize, Clone)]
#[allow(dead_code)]
struct LibraryArtifact {
    path: String,
    url: String,
    sha1: String,
    size: u64,
}

#[derive(Debug, Deserialize)]
#[allow(dead_code)]
struct Rule {
    action: String,
    os: Option<OsRule>,
    features: Option<serde_json::Value>,
}

#[derive(Debug, Deserialize)]
struct OsRule {
    name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[allow(dead_code)]
struct Arguments {
    game: Option<Vec<serde_json::Value>>,
    jvm: Option<Vec<serde_json::Value>>,
}

#[derive(Debug, Deserialize)]
#[allow(dead_code)]
struct JavaVersion {
    #[serde(rename = "majorVersion")]
    major_version: u32,
}

#[derive(Debug, Deserialize)]
struct AssetObjects {
    objects: std::collections::HashMap<String, AssetObject>,
}

#[derive(Debug, Deserialize, Clone)]
#[allow(dead_code)]
struct AssetObject {
    hash: String,
    size: u64,
}

// ─── Adoptium API structures for Java download ───────────────────────────────

#[derive(Debug, Deserialize)]
#[allow(dead_code)]
struct AdoptiumRelease {
    #[serde(default)]
    binaries: Vec<AdoptiumBinary>,
    #[serde(default)]
    binary: Option<AdoptiumBinary>,
    #[serde(default)]
    version_data: Option<serde_json::Value>,
    #[serde(default)]
    release_name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[allow(dead_code)]
struct AdoptiumBinary {
    package: AdoptiumPackage,
    #[serde(rename = "image_type")]
    image_type: String,
    #[serde(default)]
    os: Option<String>,
    #[serde(default)]
    architecture: Option<String>,
}

#[derive(Debug, Deserialize)]
#[allow(dead_code)]
struct AdoptiumPackage {
    link: String,
    name: String,
    size: u64,
    #[serde(default)]
    checksum: Option<String>,
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/// Rejects filenames that could escape the target mod folder (path traversal)
/// via separators or `..` components.
fn sanitize_filename(filename: &str) -> Result<(), String> {
    if filename.is_empty()
        || filename.contains('/')
        || filename.contains('\\')
        || filename.contains("..")
        || filename.contains(':')
    {
        return Err(format!("Invalid filename: {:?}", filename));
    }
    Ok(())
}

/// Pins the java executable to the high-performance GPU via the standard
/// Windows Graphics preference (HKCU UserGpuPreferences, same mechanism as
/// Settings → Display → Graphics). With multiple display adapters installed
/// (virtual displays, iGPU) the OS default for java.exe can land on a virtual
/// adapter whose OpenGL rejects normal framebuffer sizes, which makes
/// Minecraft report "Recovering from unsupported resolution".
#[cfg(target_os = "windows")]
fn ensure_gpu_preference(java_executable: &str) {
    use std::process::Command;
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const KEY: &str = r"HKCU\Software\Microsoft\DirectX\UserGpuPreferences";
    let _ = Command::new("reg")
        .args(["add", KEY, "/v", java_executable, "/t", "REG_SZ", "/d", "GpuPreference=2;", "/f"])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
}

#[cfg(not(target_os = "windows"))]
fn ensure_gpu_preference(_java_executable: &str) {}

/// Clamps a requested windowed resolution to the primary monitor's working area
/// (screen minus taskbar) on Windows. Other platforms return the input as-is.
fn clamp_to_workarea(res_w: u32, res_h: u32) -> (u32, u32) {
    #[cfg(target_os = "windows")]
    {
        #[repr(C)]
        struct RECT { left: i32, top: i32, right: i32, bottom: i32 }
        #[link(name = "user32")]
        extern "system" {
            fn SystemParametersInfoW(action: u32, param: u32, pvparam: *mut core::ffi::c_void, winini: u32) -> i32;
        }
        const SPI_GETWORKAREA: u32 = 0x0030;
        let mut rect = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        let ok = unsafe {
            SystemParametersInfoW(SPI_GETWORKAREA, 0, &mut rect as *mut RECT as *mut core::ffi::c_void, 0)
        };
        if ok != 0 {
            let max_w = (rect.right - rect.left).max(640) as u32;
            let max_h = (rect.bottom - rect.top).max(480) as u32;
            return (res_w.min(max_w), res_h.min(max_h));
        }
    }
    (res_w, res_h)
}

/// Total physically installed RAM in bytes, or 0 when it cannot be determined.
fn system_total_memory_bytes() -> u64 {
    #[cfg(target_os = "windows")]
    {
        #[link(name = "kernel32")]
        extern "system" {
            fn GetPhysicallyInstalledSystemMemory(lpTotalMemoryInKilobytes: *mut u64) -> i32;
        }
        let mut kb: u64 = 0;
        let ok = unsafe { GetPhysicallyInstalledSystemMemory(&mut kb) };
        if ok != 0 && kb > 0 {
            return kb.saturating_mul(1024);
        }
    }
    #[cfg(target_os = "linux")]
    {
        if let Ok(text) = std::fs::read_to_string("/proc/meminfo") {
            for line in text.lines() {
                if let Some(rest) = line.strip_prefix("MemTotal:") {
                    let kb: u64 = rest
                        .trim()
                        .trim_end_matches("kB")
                        .trim()
                        .parse()
                        .unwrap_or(0);
                    if kb > 0 {
                        return kb.saturating_mul(1024);
                    }
                }
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Ok(output) = std::process::Command::new("sysctl").args(["-n", "hw.memsize"]).output() {
            if let Ok(text) = String::from_utf8(output.stdout) {
                if let Ok(bytes) = text.trim().parse::<u64>() {
                    return bytes;
                }
            }
        }
    }
    0
}

#[tauri::command]
fn get_system_memory() -> Result<u64, String> {
    let bytes = system_total_memory_bytes();
    if bytes == 0 {
        Err("Failed to determine total system memory".to_string())
    } else {
        Ok(bytes)
    }
}

fn current_os() -> &'static str {
    if cfg!(target_os = "windows") { "windows" }
    else if cfg!(target_os = "macos") { "osx" }
    else { "linux" }
}

fn classpath_sep() -> &'static str {
    if cfg!(target_os = "windows") { ";" } else { ":" }
}

fn library_passes_rules(lib: &Library) -> bool {
    let Some(rules) = &lib.rules else { return true; };
    let mut allowed = false;
    for rule in rules {
        let matches_os = match &rule.os {
            None => true,
            Some(os_rule) => {
                let name = os_rule.name.as_deref().unwrap_or("");
                name.is_empty() || name == current_os()
            }
        };
        if matches_os {
            if rule.action == "allow" { allowed = true; }
            else { allowed = false; }
        }
    }
    allowed
}

async fn download_file(client: &reqwest::Client, url: &str, dest: &std::path::Path) -> Result<(), String> {
    if dest.exists() { return Ok(()); }
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("mkdir: {}", e))?;
    }
    let bytes = client.get(url).send().await
        .map_err(|e| format!("GET {}: {}", url, e))?
        .bytes().await
        .map_err(|e| format!("read bytes: {}", e))?;
    std::fs::write(dest, bytes).map_err(|e| format!("write {:?}: {}", dest, e))?;
    Ok(())
}

// ─── Java version detection and download ─────────────────────────────────────

fn get_required_java_version(mc_version: &str) -> u32 {
    // Парсим версию Minecraft
    let parts: Vec<&str> = mc_version.split('.').collect();
    
    if parts.len() >= 2 {
        let major: u32 = parts[0].parse().unwrap_or(1);
        let minor: u32 = parts[1].parse().unwrap_or(0);
        
        // Minecraft 1.20.5+ требует Java 21
        if major == 1 && minor >= 21 {
            return 21;
        }
        if major == 1 && minor == 20 {
            // Проверяем патч версию для 1.20.5+
            if parts.len() >= 3 {
                let patch: u32 = parts[2].parse().unwrap_or(0);
                if patch >= 5 {
                    return 21;
                }
            }
        }
        
        // Minecraft 1.17-1.20.4 требует Java 17
        if major == 1 && minor >= 17 {
            return 17;
        }
    }
    
    // Minecraft 1.16.5 и ниже - Java 8
    8
}

fn parse_java_major_version(version_text: &str) -> Option<u32> {
    let version_pos = version_text.find("version")?;
    let after_version = &version_text[version_pos..];
    let first_quote = after_version.find('"')?;
    let after_first_quote = &after_version[first_quote + 1..];
    let second_quote = after_first_quote.find('"')?;
    let raw_version = &after_first_quote[..second_quote];

    if let Some(stripped) = raw_version.strip_prefix("1.") {
        let major: String = stripped
            .chars()
            .take_while(|c| c.is_ascii_digit())
            .collect();
        return major.parse().ok();
    }

    let major: String = raw_version
        .chars()
        .take_while(|c| c.is_ascii_digit())
        .collect();

    if major.is_empty() { None } else { major.parse().ok() }
}

fn get_java_major_version(java_executable: &str) -> Option<u32> {
    let output = std::process::Command::new(java_executable)
        .arg("-version")
        .output()
        .ok()?;

    let stderr_text = String::from_utf8_lossy(&output.stderr);
    if let Some(version) = parse_java_major_version(&stderr_text) {
        return Some(version);
    }

    let stdout_text = String::from_utf8_lossy(&output.stdout);
    parse_java_major_version(&stdout_text)
}

async fn get_compatible_system_java(required_version: u32) -> Result<String, String> {
    match get_java_major_version("java") {
        Some(system_version) if system_version >= required_version => {
            println!(
                "  ✅ Using system Java {} (required >= {})",
                system_version, required_version
            );
            Ok("java".to_string())
        }
        Some(system_version) => Err(format!(
            "Требуется Java {}+, но системная Java имеет версию {}. \
            Установите Java {} или дождитесь автоматической загрузки в директорию лаунчера.",
            required_version, system_version, required_version
        )),
        None => Err(format!(
            "Не удалось определить системную Java. Требуется Java {}+.",
            required_version
        )),
    }
}

fn parse_java_requirement_number(requirement: &str) -> Option<u32> {
    let mut numbers = Vec::new();
    let mut current = String::new();

    for ch in requirement.chars() {
        if ch.is_ascii_digit() {
            current.push(ch);
        } else if !current.is_empty() {
            if let Ok(value) = current.parse::<u32>() {
                numbers.push(value);
            }
            current.clear();
        }
    }

    if !current.is_empty() {
        if let Ok(value) = current.parse::<u32>() {
            numbers.push(value);
        }
    }

    numbers.into_iter().max()
}

fn extract_mod_java_requirement(depends_java: &serde_json::Value) -> Option<u32> {
    match depends_java {
        serde_json::Value::String(s) => parse_java_requirement_number(s),
        serde_json::Value::Array(arr) => arr
            .iter()
            .filter_map(extract_mod_java_requirement)
            .max(),
        _ => None,
    }
}

fn get_required_java_from_fabric_mods(instance_dir: &std::path::Path) -> Option<u32> {
    let mods_dir = instance_dir.join("mods");
    if !mods_dir.exists() {
        return None;
    }

    let entries = std::fs::read_dir(&mods_dir).ok()?;
    let mut max_required_java: Option<u32> = None;

    for entry in entries.flatten() {
        let mod_path = entry.path();
        if !mod_path.is_file() || mod_path.extension().and_then(|s| s.to_str()) != Some("jar") {
            continue;
        }

        let file = match std::fs::File::open(&mod_path) {
            Ok(f) => f,
            Err(_) => continue,
        };

        let mut archive = match zip::ZipArchive::new(file) {
            Ok(a) => a,
            Err(_) => continue,
        };

        let mut metadata = match archive.by_name("fabric.mod.json") {
            Ok(f) => f,
            Err(_) => continue,
        };

        let mut json_text = String::new();
        if std::io::Read::read_to_string(&mut metadata, &mut json_text).is_err() {
            continue;
        }

        let parsed: serde_json::Value = match serde_json::from_str(&json_text) {
            Ok(v) => v,
            Err(_) => continue,
        };

        let required = parsed
            .get("depends")
            .and_then(|d| d.get("java"))
            .and_then(extract_mod_java_requirement);

        if let Some(req) = required {
            max_required_java = Some(max_required_java.map_or(req, |cur| cur.max(req)));
        }
    }

    max_required_java
}

fn resolve_required_java_version(mc_version: &str, loader: &str, instance_dir: &std::path::Path) -> u32 {
    let mut required_version = get_required_java_version(mc_version);

    if loader == "Fabric" {
        if let Some(mods_required) = get_required_java_from_fabric_mods(instance_dir) {
            required_version = required_version.max(mods_required);
        }
    } else if loader == "Forge" {
        // Forge обычно требует те же версии Java что и Fabric для соответствующих версий MC
        if let Some(mods_required) = get_required_java_from_fabric_mods(instance_dir) {
            required_version = required_version.max(mods_required);
        }
    } else if loader == "NeoForge" {
        // NeoForge требует Java 21 для MC 1.20.5+, Java 17 для более ранних версий
        // get_required_java_version уже возвращает правильное значение по MC версии,
        // но дополнительно проверяем моды
        if let Some(mods_required) = get_required_java_from_fabric_mods(instance_dir) {
            required_version = required_version.max(mods_required);
        }
    }

    required_version
}

fn bundled_java_binary(java_home: &std::path::Path) -> std::path::PathBuf {
    let executable = if cfg!(target_os = "windows") { "java.exe" } else { "java" };
    java_home.join("bin").join(executable)
}

async fn ensure_java_installed(
    required_version: u32,
    java_dir: &std::path::Path,
    app: &tauri::AppHandle,
) -> Result<String, String> {
    let java_home = java_dir.join(format!("java-{}", required_version));
    let java_exe = bundled_java_binary(&java_home);
    
    // Если Java уже установлена, возвращаем путь
    if java_exe.exists() {
        println!("  ✅ Java {} already installed at {:?}", required_version, java_home);
        return Ok(java_exe.to_string_lossy().to_string());
    }
    
    println!("☕ Java {} not found, attempting to download...", required_version);
    
    // Пытаемся загрузить Java автоматически
    match download_java(required_version, java_dir, &java_exe, app).await {
        Ok(path) => {
            println!("  ✅ Java {} successfully installed", required_version);
            return Ok(path);
        }
        Err(e) => {
            println!("  ⚠️ Failed to download Java automatically: {}", e);
            println!("  💡 Falling back to system Java...");
            
            // Fallback: пытаемся использовать системную Java
            return Err(format!(
                "Failed to download Java {} automatically: {}\n\n\
                Please install Java {} manually:\n\
                1. Download from: https://adoptium.net/temurin/releases/?version={}\n\
                2. Install and add to PATH\n\
                3. Or specify Java path in instance settings\n\n\
                Alternatively, the launcher will try to use system 'java' command.",
                required_version, e, required_version, required_version
            ));
        }
    }
}

async fn download_java(
    required_version: u32,
    java_dir: &std::path::Path,
    java_exe: &std::path::Path,
    app: &tauri::AppHandle,
) -> Result<String, String> {
    
    let java_home = java_dir.join(format!("java-{}", required_version));
    
    app.emit("launch-progress", LaunchProgress {
        stage: "java".to_string(),
        progress: 0.0,
        message: format!("Downloading Java {}...", required_version),
    }).ok();
    
    // Use the global pooled client for Java download
    let client = get_http_client();
    
    // Определяем параметры для Adoptium API
    let os = if cfg!(target_os = "windows") { "windows" } 
             else if cfg!(target_os = "macos") { "mac" } 
             else { "linux" };
    
    let arch = if cfg!(target_arch = "x86_64") { "x64" } 
               else if cfg!(target_arch = "aarch64") { "aarch64" }
               else { "x64" };
    
    let image_type = "jdk";
    let _release_type = "ga"; // General Availability (stable)
    
    // Формируем URL для Adoptium API
    let api_url = format!(
        "https://api.adoptium.net/v3/assets/latest/{}/hotspot?architecture={}&image_type={}&os={}&vendor=eclipse",
        required_version, arch, image_type, os
    );
    
    println!("  Fetching Java from Adoptium API: {}", api_url);
    
    // Получаем информацию о релизе
    let response = client
        .get(&api_url)
        .send().await
        .map_err(|e| format!("Failed to fetch Java releases: {}", e))?;
    
    let response_text = response.text().await
        .map_err(|e| format!("Failed to read response: {}", e))?;
    
    println!("  API Response (first 500 chars): {}", &response_text.chars().take(500).collect::<String>());
    
    let releases: Vec<AdoptiumRelease> = serde_json::from_str(&response_text)
        .map_err(|e| format!("Failed to parse Java releases: {} | Response: {}", e, &response_text.chars().take(1000).collect::<String>()))?;
    
    let release = releases.first()
        .ok_or("No Java releases found")?;
    
    let binary = release
        .binary
        .as_ref()
        .or_else(|| release.binaries.iter().find(|b| b.image_type == "jdk"))
        .ok_or("No JDK binary found")?;
    
    let download_url = &binary.package.link;
    let file_name = &binary.package.name;
    let file_size = binary.package.size;
    
    println!("  Downloading: {}", file_name);
    println!("  Size: {} MB", file_size / 1024 / 1024);
    println!("  URL: {}", download_url);
    
    // Скачиваем архив
    let temp_dir = java_dir.join("temp");
    std::fs::create_dir_all(&temp_dir).map_err(|e| format!("Failed to create temp dir: {}", e))?;
    
    let archive_path = temp_dir.join(file_name);
    
    println!("  Downloading to: {:?}", archive_path);
    
    let response = client.get(download_url)
        .send().await
        .map_err(|e| format!("Failed to download Java: {}", e))?;
    
    let total_size = response.content_length().unwrap_or(file_size);
    let mut downloaded: u64 = 0;
    let mut file = std::fs::File::create(&archive_path)
        .map_err(|e| format!("Failed to create file: {}", e))?;
    
    use std::io::Write;
    let mut stream = response.bytes_stream();
    use futures_util::StreamExt;
    
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| format!("Failed to read chunk: {}", e))?;
        file.write_all(&chunk).map_err(|e| format!("Failed to write chunk: {}", e))?;
        downloaded += chunk.len() as u64;
        
        let progress = (downloaded as f32 / total_size as f32) * 0.5; // 0-50% для загрузки
        app.emit("launch-progress", LaunchProgress {
            stage: "java".to_string(),
            progress,
            message: format!("Downloading Java {}... {}/{} MB", 
                required_version, 
                downloaded / 1024 / 1024, 
                total_size / 1024 / 1024),
        }).ok();
    }
    
    drop(file);
    
    println!("  ✅ Downloaded {} MB", downloaded / 1024 / 1024);
    
    app.emit("launch-progress", LaunchProgress {
        stage: "java".to_string(),
        progress: 0.6,
        message: format!("Extracting Java {}...", required_version),
    }).ok();
    
    // Распаковываем архив
    println!("  Extracting archive...");
    
    if file_name.ends_with(".zip") {
        // Распаковка ZIP
        let file = std::fs::File::open(&archive_path)
            .map_err(|e| format!("Failed to open archive: {}", e))?;
        let mut archive = zip::ZipArchive::new(file)
            .map_err(|e| format!("Failed to read ZIP: {}", e))?;
        
        // Находим корневую папку в архиве
        let root_folder = archive.file_names()
            .next()
            .and_then(|name| name.split('/').next())
            .ok_or("Invalid archive structure")?
            .to_string();
        
        let total_files = archive.len(); // Сохраняем длину заранее
        
        for i in 0..total_files {
            let mut file = archive.by_index(i)
                .map_err(|e| format!("Failed to read file from ZIP: {}", e))?;
            
            let file_path = file.name().to_string(); // Копируем имя файла
            let is_dir = file.is_dir();
            
            // Убираем корневую папку из пути
            let relative_path = file_path.strip_prefix(&root_folder)
                .and_then(|p| p.strip_prefix('/'))
                .unwrap_or(&file_path)
                .to_string();
            
            if relative_path.is_empty() {
                continue;
            }
            
            let out_path = java_home.join(&relative_path);
            
            if is_dir {
                std::fs::create_dir_all(&out_path)
                    .map_err(|e| format!("Failed to create dir: {}", e))?;
            } else {
                if let Some(parent) = out_path.parent() {
                    std::fs::create_dir_all(parent)
                        .map_err(|e| format!("Failed to create parent dir: {}", e))?;
                }
                
                let mut out_file = std::fs::File::create(&out_path)
                    .map_err(|e| format!("Failed to create file: {}", e))?;
                std::io::copy(&mut file, &mut out_file)
                    .map_err(|e| format!("Failed to extract file: {}", e))?;
                
                // Устанавливаем права на выполнение для Unix
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    if relative_path.starts_with("bin/") {
                        let mut perms = out_file.metadata()
                            .map_err(|e| format!("Failed to get metadata: {}", e))?
                            .permissions();
                        perms.set_mode(0o755);
                        std::fs::set_permissions(&out_path, perms)
                            .map_err(|e| format!("Failed to set permissions: {}", e))?;
                    }
                }
            }
            
            // Освобождаем file перед использованием archive
            drop(file);
            
            let progress = 0.6 + (i as f32 / total_files as f32) * 0.3; // 60-90%
            if i % 100 == 0 {
                app.emit("launch-progress", LaunchProgress {
                    stage: "java".to_string(),
                    progress,
                    message: format!("Extracting Java {}... {}/{}", 
                        required_version, i, total_files),
                }).ok();
            }
        }
    } else if file_name.ends_with(".tar.gz") || file_name.ends_with(".tgz") {
        // Linux and macOS Adoptium builds are distributed as tar.gz archives.
        let file = std::fs::File::open(&archive_path)
            .map_err(|e| format!("Failed to open archive: {}", e))?;
        let decoder = flate2::read::GzDecoder::new(file);
        let mut archive = tar::Archive::new(decoder);
        let entries = archive
            .entries()
            .map_err(|e| format!("Failed to read tar.gz entries: {}", e))?;

        for (i, entry) in entries.enumerate() {
            let mut entry = entry.map_err(|e| format!("Failed to read tar.gz entry: {}", e))?;
            let original_path = entry
                .path()
                .map_err(|e| format!("Failed to read tar.gz path: {}", e))?
                .into_owned();
            let mut components = original_path.components();
            components.next();
            let relative_path = components.as_path().to_path_buf();

            if relative_path.as_os_str().is_empty() {
                continue;
            }

            if relative_path.components().any(|component| {
                !matches!(
                    component,
                    std::path::Component::Normal(_) | std::path::Component::CurDir
                )
            }) {
                return Err(format!("Refusing to extract unsafe path: {:?}", original_path));
            }

            entry
                .unpack(java_home.join(&relative_path))
                .map_err(|e| format!("Failed to extract tar.gz entry: {}", e))?;

            if i % 100 == 0 {
                app.emit("launch-progress", LaunchProgress {
                    stage: "java".to_string(),
                    progress: 0.6,
                    message: format!("Extracting Java {}... {} files", required_version, i),
                }).ok();
            }
        }
    } else {
        return Err("Unsupported Java archive format (expected ZIP or tar.gz)".to_string());
    }

    if !java_exe.is_file() {
        return Err(format!("Java executable was not found after extraction: {}", java_exe.display()));
    }
    
    // Удаляем временные файлы
    std::fs::remove_dir_all(&temp_dir).ok();
    
    println!("  ✅ Java {} installed at {:?}", required_version, java_home);
    
    app.emit("launch-progress", LaunchProgress {
        stage: "java".to_string(),
        progress: 0.95,
        message: format!("Java {} ready!", required_version),
    }).ok();
    
    Ok(java_exe.to_string_lossy().to_string())
}

/// Устанавливает Fabric Loader и возвращает (обновленный_classpath, main_class)
async fn install_fabric_loader(
    mc_dir: &std::path::Path,
    mc_version: &str,
    vanilla_classpath: &str,
    app: &tauri::AppHandle,
) -> Result<(String, String), String> {
    let client = get_http_client();

    app.emit("launch-progress", LaunchProgress {
        stage: "fabric".to_string(),
        progress: 0.96,
        message: "Installing Fabric Loader...".to_string(),
    }).ok();

    println!("🧵 Installing Fabric Loader for Minecraft {}", mc_version);

    // 1. Получаем список версий Fabric Loader (API возвращает массив напрямую)
    println!("  Fetching Fabric versions from API...");
    
    // Пробуем несколько раз с увеличенным таймаутом
    let mut _last_error = String::new();
    let mut fabric_versions: Option<Vec<FabricLoaderVersion>> = None;
    
    for attempt in 1..=3 {
        println!("  Attempt {} of 3...", attempt);
        
        match client
            .get("https://meta.fabricmc.net/v2/versions/loader")
            .timeout(std::time::Duration::from_secs(30)) // Увеличен таймаут до 30 секунд
            .send().await
        {
            Ok(response) => {
                let status = response.status();
                println!("  API response status: {}", status);
                
                if !status.is_success() {
                    _last_error = format!("HTTP error: {}", status);
                    println!("  ❌ {}", _last_error);
                    continue;
                }
                
                match response.text().await {
                    Ok(response_text) => {
                        println!("  Response length: {} bytes", response_text.len());
                        println!("  First 200 chars: {}", &response_text.chars().take(200).collect::<String>());
                        
                        match serde_json::from_str::<Vec<FabricLoaderVersion>>(&response_text) {
                            Ok(versions) => {
                                fabric_versions = Some(versions);
                                println!("  ✅ Successfully fetched {} Fabric versions", fabric_versions.as_ref().unwrap().len());
                                break;
                            }
                            Err(e) => {
                                _last_error = format!("Failed to parse JSON: {} | Response: {}", e, &response_text.chars().take(500).collect::<String>());
                                println!("  ❌ {}", _last_error);
                            }
                        }
                    }
                    Err(e) => {
                        _last_error = format!("Failed to read response: {}", e);
                        println!("  ❌ {}", _last_error);
                    }
                }
            }
            Err(e) => {
                _last_error = format!("Failed to send request: {}", e);
                println!("  ❌ {}", _last_error);
                
                // Проверяем тип ошибки
                if e.is_timeout() {
                    println!("  ⏱️ Request timed out");
                } else if e.is_connect() {
                    println!("  🔌 Connection error");
                } else if e.is_request() {
                    println!("  📤 Request error");
                }
            }
        }
        
        if attempt < 3 {
            println!("  ⏳ Waiting 2 seconds before retry...");
            std::thread::sleep(std::time::Duration::from_secs(2));
        }
    }
    
    // Fallback: если API недоступен, используем последнюю известную стабильную версию
    let loader_version = if let Some(versions) = fabric_versions {
        versions.first()
            .ok_or("No Fabric loader versions available")?
            .version.clone()
    } else {
        println!("  ⚠️ API unavailable, using fallback Fabric Loader version");
        println!("  💡 Tip: Check your internet connection or firewall settings");
        "0.16.9".to_string() // Последняя стабильная версия на момент написания кода
    };

    println!("  Using Fabric Loader {}", loader_version);

    // 2. Получаем профиль Fabric для этой версии MC
    let profile_url = format!(
        "https://meta.fabricmc.net/v2/versions/loader/{}/{}/profile/json",
        mc_version, loader_version
    );

    println!("  Fetching Fabric profile from: {}", profile_url);
    
    let profile: FabricProfile = client
        .get(&profile_url)
        .timeout(std::time::Duration::from_secs(30)) // Увеличен таймаут до 30 секунд
        .send().await
        .map_err(|e| format!("Failed to fetch Fabric profile: {}", e))?
        .json().await
        .map_err(|e| format!("Failed to parse Fabric profile: {}", e))?;

    println!("  Main class: {}", profile.main_class);
    println!("  Libraries: {}", profile.libraries.len());

    // 3. Скачиваем библиотеки Fabric
    let libraries_dir = mc_dir.join("libraries");
    let mut fabric_classpath_parts: Vec<String> = Vec::new();

    for lib in &profile.libraries {
        // Парсим Maven координаты: "group.id:artifact:version"
        let parts: Vec<&str> = lib.name.split(':').collect();
        if parts.len() != 3 {
            println!("  ⚠️  Invalid library name: {}", lib.name);
            continue;
        }

        let group = parts[0].replace('.', "/");
        let artifact = parts[1];
        let version = parts[2];
        
        let jar_name = format!("{}-{}.jar", artifact, version);
        let lib_path = libraries_dir.join(&group).join(artifact).join(version).join(&jar_name);

        // Скачиваем если не существует
        if !lib_path.exists() {
            let lib_url = format!("{}/{}/{}/{}/{}", 
                lib.url.trim_end_matches('/'),
                group, artifact, version, jar_name
            );
            
            download_file(&client, &lib_url, &lib_path).await
                .unwrap_or_else(|e| println!("  ⚠️  Failed to download {}: {}", lib.name, e));
        }

        if lib_path.exists() {
            fabric_classpath_parts.push(lib_path.to_string_lossy().to_string());
        }
    }

    // 4. Объединяем classpath: Fabric библиотеки + vanilla classpath
    let mut all_classpath_parts = fabric_classpath_parts;
    all_classpath_parts.extend(
        vanilla_classpath.split(classpath_sep()).map(|s| s.to_string())
    );
    
    // Дедуплицируем библиотеки по имени (оставляем более новую версию)
    println!("  Deduplicating classpath ({} entries)...", all_classpath_parts.len());
    let final_classpath = deduplicate_classpath(&all_classpath_parts, classpath_sep());
    let final_count = final_classpath.split(classpath_sep()).count();
    println!("  After deduplication: {} entries", final_count);

    app.emit("launch-progress", LaunchProgress {
        stage: "fabric".to_string(),
        progress: 0.98,
        message: "Fabric Loader installed!".to_string(),
    }).ok();

    println!("✅ Fabric Loader installed");
    Ok((final_classpath, profile.main_class))
}

/// Дедуплицирует classpath, удаляя старые версии библиотек
fn deduplicate_classpath(classpath_parts: &[String], separator: &str) -> String {
    use std::collections::HashMap;
    
    // Карта: имя библиотеки -> (версия, полный путь)
    let mut lib_map: HashMap<String, (String, String)> = HashMap::new();
    let mut duplicates_found = 0;
    
    for path in classpath_parts {
        // Извлекаем имя библиотеки и версию из пути
        // Пример: .../org/ow2/asm/asm/9.9/asm-9.9.jar -> (org.ow2.asm:asm, 9.9)
        if let Some(lib_info) = extract_library_info(path) {
            let (lib_name, version) = lib_info;
            
            // Если библиотека уже есть, сравниваем версии
            if let Some((existing_version, _existing_path)) = lib_map.get(&lib_name) {
                duplicates_found += 1;
                let cmp = compare_versions(&version, existing_version);
                if cmp > 0 {
                    // Новая версия больше - заменяем
                    println!("    Replacing {} v{} with v{}", lib_name, existing_version, version);
                    lib_map.insert(lib_name, (version, path.clone()));
                } else if cmp < 0 {
                    println!("    Keeping {} v{} (skipping v{})", lib_name, existing_version, version);
                } else {
                    println!("    Duplicate {} v{} (same version)", lib_name, version);
                }
            } else {
                // Первая встреча этой библиотеки
                lib_map.insert(lib_name, (version, path.clone()));
            }
        } else {
            // Не библиотека (например client.jar) - добавляем как есть
            lib_map.insert(path.clone(), (String::new(), path.clone()));
        }
    }
    
    if duplicates_found > 0 {
        println!("  Resolved {} duplicate libraries", duplicates_found);
    }
    
    // Собираем deduplicated classpath
    let mut result: Vec<String> = lib_map.values()
        .map(|(_, path)| path.clone())
        .collect();
    
    // Сортируем для стабильности (client.jar должен быть в конце)
    result.sort_by(|a, b| {
        if a.ends_with("client.jar") { std::cmp::Ordering::Greater }
        else if b.ends_with("client.jar") { std::cmp::Ordering::Less }
        else { a.cmp(b) }
    });
    
    result.join(separator)
}

/// Извлекает имя библиотеки и версию из пути
/// Пример: .../org/ow2/asm/asm/9.9/asm-9.9.jar -> Some(("org.ow2.asm:asm", "9.9"))
fn extract_library_info(path: &str) -> Option<(String, String)> {
    let path_normalized = path.replace('\\', "/");
    let parts: Vec<&str> = path_normalized.split('/').collect();
    
    // Ищем паттерн: .../group/artifact/version/artifact-version.jar
    if parts.len() >= 4 {
        let filename = parts.last()?;
        let version = parts[parts.len() - 2];
        let artifact = parts[parts.len() - 3];
        
        // Проверяем что filename соответствует паттерну artifact-version.jar
        let expected_filename = format!("{}-{}.jar", artifact, version);
        if filename == &expected_filename {
            // Собираем group из предыдущих частей
            let group_parts = &parts[..parts.len() - 3];
            
            // Находим начало group (после libraries/)
            if let Some(lib_idx) = group_parts.iter().rposition(|&p| p == "libraries") {
                let group = group_parts[lib_idx + 1..].join(".");
                let lib_name = format!("{}:{}", group, artifact);
                return Some((lib_name, version.to_string()));
            }
        }
    }
    
    None
}

/// Сравнивает версии (простое сравнение по числам)
/// Возвращает: 1 если v1 > v2, -1 если v1 < v2, 0 если равны
fn compare_versions(v1: &str, v2: &str) -> i32 {
    let parts1: Vec<u32> = v1.split('.').filter_map(|s| s.parse().ok()).collect();
    let parts2: Vec<u32> = v2.split('.').filter_map(|s| s.parse().ok()).collect();
    
    let max_len = parts1.len().max(parts2.len());
    
    for i in 0..max_len {
        let p1 = parts1.get(i).copied().unwrap_or(0);
        let p2 = parts2.get(i).copied().unwrap_or(0);
        
        if p1 > p2 { return 1; }
        if p1 < p2 { return -1; }
    }
    
    0
}

/// Устанавливает Forge Loader и возвращает (обновленный_classpath, main_class, extra_jvm_args, game_args)
async fn install_forge_loader(
    mc_dir: &std::path::Path,
    mc_version: &str,
    vanilla_classpath: &str,
    app: &tauri::AppHandle,
) -> Result<(String, String, Vec<String>, Vec<String>, Vec<String>), String> {
    let client = get_http_client();

    app.emit("launch-progress", LaunchProgress {
        stage: "forge".to_string(),
        progress: 0.93,
        message: "Fetching Forge versions...".to_string(),
    }).ok();

    println!("🔨 Installing Forge Loader for Minecraft {}", mc_version);

    // 1. Получаем список версий Forge для данной версии MC
    // Структура JSON: { "1.20.1": ["1.20.1-47.3.0", "1.20.1-47.2.0", ...], ... }
    // Массив отсортирован от новых к старым — первый элемент самый новый
    println!("  Fetching Forge versions from maven-metadata.json...");
    
    let forge_maven_url = "https://files.minecraftforge.net/net/minecraftforge/forge/maven-metadata.json";
    
    let mut forge_versions: Vec<String> = Vec::new();
    let mut last_error = String::new();
    
    for attempt in 1..=3 {
        println!("  Attempt {} of 3...", attempt);
        
        match client
            .get(forge_maven_url)
            .timeout(std::time::Duration::from_secs(30))
            .send().await
        {
            Ok(response) => {
                let status = response.status();
                println!("  API response status: {}", status);
                
                if !status.is_success() {
                    last_error = format!("HTTP error: {}", status);
                    println!("  ❌ {}", last_error);
                    continue;
                }
                
                match response.text().await {
                    Ok(response_text) => {
                        println!("  Response length: {} bytes", response_text.len());
                        
                        if let Ok(json) = serde_json::from_str::<serde_json::Value>(&response_text) {
                            if let Some(versions_obj) = json.as_object() {
                                if let Some(arr) = versions_obj.get(mc_version) {
                                    if let Some(versions_arr) = arr.as_array() {
                                        for v in versions_arr {
                                            if let Some(s) = v.as_str() {
                                                forge_versions.push(s.to_string());
                                            }
                                        }
                                    }
                                }
                                
                                if !forge_versions.is_empty() {
                                    println!("  ✅ Found {} Forge versions for MC {}", forge_versions.len(), mc_version);
                                    break;
                                }
                            }
                        }
                        
                        last_error = format!("No Forge versions found for MC {} in maven-metadata.json", mc_version);
                        println!("  ❌ {}", last_error);
                        break; // Нет смысла ретраить — данных просто нет
                    }
                    Err(e) => {
                        last_error = format!("Failed to read response: {}", e);
                        println!("  ❌ {}", last_error);
                    }
                }
            }
            Err(e) => {
                last_error = format!("Failed to send request: {}", e);
                println!("  ❌ {}", last_error);
            }
        }
        
        if attempt < 3 {
            println!("  ⏳ Waiting 2 seconds before retry...");
            std::thread::sleep(std::time::Duration::from_secs(2));
        }
    }
    
    if forge_versions.is_empty() {
        return Err(format!(
            "No Forge versions available for Minecraft {}: {}",
            mc_version, last_error
        ));
    }
    
    // Массив идёт от старых к новым — берём последний (самый новый)
    let forge_version = forge_versions.last().unwrap().clone();
    println!("  Using Forge version: {}", forge_version);

    // 2. Скачиваем Forge installer JAR и извлекаем version.json из него
    // URL: https://maven.minecraftforge.net/net/minecraftforge/forge/{version}/forge-{version}-installer.jar
    let forge_dir = mc_dir.join("forge").join(&forge_version);
    std::fs::create_dir_all(&forge_dir)
        .map_err(|e| format!("create forge dir: {}", e))?;
    
    let version_json_path = forge_dir.join("version.json");
    let win_args_path = forge_dir.join("win_args.txt");
    
    // Cache is valid only if version.json + win_args.txt exist AND the critical Forge client JARs
    // are already extracted. Those JARs live inside the installer's maven/ directory and must be
    // extracted on first install — they are NOT downloadable separately.
    let need_installer = {
        let forge_client_jar = mc_dir.join("libraries").join("net/minecraftforge/forge")
            .join(&forge_version).join(format!("forge-{}-client.jar", forge_version));
        !version_json_path.exists() || !win_args_path.exists() || !forge_client_jar.exists()
    };

    let (version_json_text, win_args_text) = if !need_installer {
        println!("  Using cached Forge version.json + win_args.txt");
        let vj = std::fs::read_to_string(&version_json_path)
            .map_err(|e| format!("read cached version.json: {}", e))?;
        let wa = std::fs::read_to_string(&win_args_path).unwrap_or_default();
        (vj, wa)
    } else {
        let installer_url = format!(
            "https://maven.minecraftforge.net/net/minecraftforge/forge/{}/forge-{}-installer.jar",
            forge_version, forge_version
        );
        
        println!("  Downloading Forge installer from: {}", installer_url);
        
        app.emit("launch-progress", LaunchProgress {
            stage: "forge".to_string(),
            progress: 0.94,
            message: "Downloading Forge installer...".to_string(),
        }).ok();
        
        let installer_bytes = client
            .get(&installer_url)
            .timeout(std::time::Duration::from_secs(120))
            .send().await
            .map_err(|e| format!("Failed to download Forge installer: {}", e))?
            .bytes().await
            .map_err(|e| format!("Failed to read Forge installer bytes: {}", e))?;
        
        println!("  Installer size: {} bytes", installer_bytes.len());
        
        // Installer JAR — это ZIP, извлекаем version.json и win_args.txt за один проход
        let cursor = std::io::Cursor::new(installer_bytes.as_ref());
        let mut archive = zip::ZipArchive::new(cursor)
            .map_err(|e| format!("Failed to open Forge installer as ZIP: {}", e))?;
        
        let version_text = {
            let mut entry = archive.by_name("version.json")
                .map_err(|e| format!("version.json not found in Forge installer: {}", e))?;
            let mut buf = String::new();
            std::io::Read::read_to_string(&mut entry, &mut buf)
                .map_err(|e| format!("Failed to read version.json from installer: {}", e))?;
            buf
        };
        
        // win_args.txt содержит --add-opens и другие JVM флаги, необходимые для Forge 1.17+
        // Путь внутри JAR: "data/win_args.txt"
        let args_text = {
            // Сначала определяем какой путь использовать
            let has_data_win_args = archive.by_name("data/win_args.txt").is_ok();
            let has_root_win_args = !has_data_win_args && archive.by_name("win_args.txt").is_ok();
            
            if has_data_win_args {
                let mut entry = archive.by_name("data/win_args.txt").unwrap();
                let mut buf = String::new();
                std::io::Read::read_to_string(&mut entry, &mut buf).unwrap_or_default();
                println!("  ✅ Extracted data/win_args.txt ({} bytes)", buf.len());
                println!("  win_args.txt preview: {}", &buf.chars().take(300).collect::<String>());
                buf
            } else if has_root_win_args {
                let mut entry = archive.by_name("win_args.txt").unwrap();
                let mut buf = String::new();
                std::io::Read::read_to_string(&mut entry, &mut buf).unwrap_or_default();
                println!("  ✅ Extracted win_args.txt (root) ({} bytes)", buf.len());
                buf
            } else {
                // Перечислим файлы в архиве для диагностики
                let names: Vec<String> = (0..archive.len().min(40))
                    .filter_map(|i| archive.by_index(i).ok().map(|e| e.name().to_string()))
                    .collect();
                println!("  ⚠️  win_args.txt not found. Installer contents: {:?}", names);
                String::new()
            }
        };
        
        std::fs::write(&version_json_path, &version_text)
            .map_err(|e| format!("write version.json cache: {}", e))?;
        if !args_text.is_empty() {
            std::fs::write(&win_args_path, &args_text)
                .map_err(|e| format!("write win_args.txt cache: {}", e))?;
        }
        
        // The Forge installer checks for launcher_profiles.json (created by the official Mojang launcher).
        // We create a minimal fake one so the installer doesn't abort.
        let launcher_profiles_path = mc_dir.join("launcher_profiles.json");
        if !launcher_profiles_path.exists() {
            let fake_profile = r#"{"profiles":{},"selectedProfile":"","clientToken":"","authenticationDatabase":{},"launcherVersion":{"name":"2.0","format":21}}"#;
            std::fs::write(&launcher_profiles_path, fake_profile)
                .map_err(|e| format!("write launcher_profiles.json: {}", e))?;
            println!("  📝 Created fake launcher_profiles.json for Forge installer");
        }

        // The three critical Forge client JARs (client-*-srg.jar, client-*-extra.jar,
        // forge-*-client.jar) are generated by running the Forge installer's post-processors.
        // We run the installer JAR with --installClient to trigger this pipeline.
        // The installer needs Java 17+ and the minecraft dir as its target.
        let installer_jar_path = forge_dir.join(format!("forge-{}-installer.jar", forge_version));
        std::fs::write(&installer_jar_path, installer_bytes.as_ref())
            .map_err(|e| format!("write installer jar: {}", e))?;
        println!("  💾 Saved installer JAR to: {}", installer_jar_path.display());

        // Find Java 17 (already installed by the launcher)
        let java_exe = bundled_java_binary(&mc_dir.join("java").join("java-17"));
        if !java_exe.exists() {
            return Err(format!("Java 17 not found at {}, cannot run Forge installer", java_exe.display()));
        }

        println!("  🔨 Running Forge installer to generate client JARs...");
        app.emit("launch-progress", LaunchProgress {
            stage: "forge".to_string(),
            progress: 0.96,
            message: "Running Forge post-processors (this may take a minute)...".to_string(),
        }).ok();

        // Run: java -jar forge-installer.jar --installClient <mc_dir>
        let install_output = std::process::Command::new(&java_exe)
            .arg("-jar")
            .arg(&installer_jar_path)
            .arg("--installClient")
            .arg(mc_dir)
            .output()
            .map_err(|e| format!("Failed to run Forge installer: {}", e))?;

        let stdout = String::from_utf8_lossy(&install_output.stdout);
        let stderr = String::from_utf8_lossy(&install_output.stderr);
        println!("  Installer stdout: {}", &stdout.chars().take(2000).collect::<String>());
        if !stderr.is_empty() {
            println!("  Installer stderr: {}", &stderr.chars().take(1000).collect::<String>());
        }

        if !install_output.status.success() {
            println!("  ⚠️  Forge installer exited with status: {}", install_output.status);
            println!("  Continuing anyway — some files may have been generated");
        } else {
            println!("  ✅ Forge installer completed successfully");
        }

        println!("  ✅ Extracted version.json from installer");
        (version_text, args_text)
    };

    // 3. Парсим version.json
    let version_json: serde_json::Value = serde_json::from_str(&version_json_text)
        .map_err(|e| format!("Failed to parse Forge version.json: {}", e))?;
    
    let main_class = version_json["mainClass"]
        .as_str()
        .ok_or("Missing mainClass in Forge version.json")?
        .to_string();
    
    println!("  Main class: {}", main_class);
    
    let libraries = version_json["libraries"]
        .as_array()
        .ok_or("Missing libraries in Forge version.json")?;
    
    println!("  Libraries: {}", libraries.len());

    // Извлекаем game arguments для Forge (--launchTarget fmlclient, --fml.* и т.д.)
    let mut forge_game_args: Vec<String> = Vec::new();
    if let Some(args_obj) = version_json["arguments"].as_object() {
        if let Some(game_args) = args_obj["game"].as_array() {
            for arg in game_args {
                if let Some(s) = arg.as_str() {
                    forge_game_args.push(s.to_string());
                }
            }
            println!("  Forge game args: {} arguments", forge_game_args.len());
            if !forge_game_args.is_empty() {
                println!("  Game args preview: {:?}", &forge_game_args[..forge_game_args.len().min(5)]);
            }
        } else {
            println!("  ⚠️  No 'game' array in arguments");
        }
    } else {
        println!("  ⚠️  No 'arguments' object in version.json");
    }

    app.emit("launch-progress", LaunchProgress {
        stage: "forge".to_string(),
        progress: 0.95,
        message: "Downloading Forge libraries...".to_string(),
    }).ok();

    // 4. Скачиваем библиотеки Forge
    let libraries_dir = mc_dir.join("libraries");
    let mut forge_classpath_parts: Vec<String> = Vec::new();

    for lib in libraries {
        let lib_name = lib["name"].as_str().unwrap_or("");
        if lib_name.is_empty() {
            continue;
        }
        
        // Парсим Maven координаты: "group.id:artifact:version" или "group:artifact:version:classifier"
        let parts: Vec<&str> = lib_name.split(':').collect();
        if parts.len() < 3 {
            println!("  ⚠️  Invalid library name: {}", lib_name);
            continue;
        }

        let group = parts[0].replace('.', "/");
        let artifact = parts[1];
        let version = parts[2];
        let classifier = parts.get(3).copied().unwrap_or("");
        
        let jar_name = if classifier.is_empty() {
            format!("{}-{}.jar", artifact, version)
        } else {
            format!("{}-{}-{}.jar", artifact, version, classifier)
        };
        let lib_path = libraries_dir.join(&group).join(artifact).join(version).join(&jar_name);

        if !lib_path.exists() {
            // Приоритет: downloads.artifact.url > url поле > Forge Maven > Maven Central
            let lib_url = if let Some(url) = lib["downloads"]["artifact"]["url"].as_str() {
                if url.is_empty() {
                    // Пустой URL может означать:
                    // 1. ASM библиотеки — скачиваем с Maven Central
                    // 2. Forge client JARs (client-*-srg.jar, client-*-extra.jar, forge-*-client.jar) — скачиваем с Forge Maven
                    // 3. Встроенные библиотеки — пропускаем
                    
                    if lib_name.contains("ow2.asm") || lib_name.starts_with("org.ow2.asm") {
                        println!("  🔧 ASM library {} has empty URL, will try Maven Central", lib_name);
                        format!("https://repo1.maven.org/maven2/{}/{}/{}/{}", 
                            group, artifact, version, jar_name
                        )
                    } else if lib_name.starts_with("net.minecraft:client:") 
                        || (lib_name.starts_with("net.minecraftforge:forge:") && lib_name.contains(":client")) {
                        // Forge client JARs — критически важны для запуска
                        println!("  🔧 Forge client library {} has empty URL, will try Forge Maven", lib_name);
                        format!("https://maven.minecraftforge.net/{}/{}/{}/{}", 
                            group, artifact, version, jar_name
                        )
                    } else {
                        // Пустой URL — библиотека встроена в installer, пропускаем
                        println!("  ⏭️  Skipping embedded lib: {}", lib_name);
                        continue;
                    }
                } else {
                    url.to_string()
                }
            } else if let Some(base_url) = lib["url"].as_str() {
                format!("{}/{}/{}/{}/{}", 
                    base_url.trim_end_matches('/'),
                    group, artifact, version, jar_name
                )
            } else {
                // Forge Maven как дефолт для Forge библиотек
                format!("https://maven.minecraftforge.net/{}/{}/{}/{}", 
                    group, artifact, version, jar_name
                )
            };
            
            println!("  📥 Downloading {}", lib_name);
            download_file(&client, &lib_url, &lib_path).await
                .unwrap_or_else(|e| println!("  ⚠️  Failed to download {}: {}", lib_name, e));
            
            // Если Forge Maven не сработал — пробуем Maven Central
            if !lib_path.exists() && !lib["downloads"]["artifact"]["url"].as_str().is_some() {
                let fallback_url = format!(
                    "https://repo1.maven.org/maven2/{}/{}/{}/{}", 
                    group, artifact, version, jar_name
                );
                println!("  🔄 Trying Maven Central fallback for {}", lib_name);
                download_file(&client, &fallback_url, &lib_path).await
                    .unwrap_or_else(|e| println!("  ⚠️  Fallback also failed for {}: {}", lib_name, e));
            }
        }

        if lib_path.exists() {
            forge_classpath_parts.push(lib_path.to_string_lossy().to_string());
        } else {
            // Если критически важная библиотека не скачалась — предупреждаем
            if lib_name.starts_with("net.minecraft:client:") 
                || (lib_name.starts_with("net.minecraftforge:forge:") && lib_name.contains(":client")) {
                println!("  ❌ CRITICAL: Failed to download required Forge library: {}", lib_name);
                println!("     Expected path: {}", lib_path.display());
            }
        }
    }
    
    // Проверяем наличие критически важных Forge client JARs
    let mut missing_critical_libs: Vec<String> = Vec::new();
    for lib in libraries {
        let lib_name = lib["name"].as_str().unwrap_or("");
        if lib_name.starts_with("net.minecraft:client:") 
            || (lib_name.starts_with("net.minecraftforge:forge:") && lib_name.contains(":client")) {
            
            let parts: Vec<&str> = lib_name.split(':').collect();
            if parts.len() >= 3 {
                let group = parts[0].replace('.', "/");
                let artifact = parts[1];
                let version = parts[2];
                let classifier = parts.get(3).copied().unwrap_or("");
                
                let jar_name = if classifier.is_empty() {
                    format!("{}-{}.jar", artifact, version)
                } else {
                    format!("{}-{}-{}.jar", artifact, version, classifier)
                };
                let lib_path = libraries_dir.join(&group).join(artifact).join(version).join(&jar_name);
                
                if !lib_path.exists() {
                    missing_critical_libs.push(lib_name.to_string());
                }
            }
        }
    }
    
    if !missing_critical_libs.is_empty() {
        println!("  ⚠️  WARNING: {} critical Forge libraries are missing:", missing_critical_libs.len());
        for lib in &missing_critical_libs {
            println!("     - {}", lib);
        }
        println!("  The game may fail to launch. These files should be downloaded from Forge Maven.");
    }

    // 5. Объединяем classpath: Forge библиотеки + vanilla classpath
    let mut all_classpath_parts = forge_classpath_parts;
    all_classpath_parts.extend(
        vanilla_classpath.split(classpath_sep()).map(|s| s.to_string())
    );
    
    println!("  Deduplicating classpath ({} entries)...", all_classpath_parts.len());
    let final_classpath = deduplicate_classpath(&all_classpath_parts, classpath_sep());
    let final_count = final_classpath.split(classpath_sep()).count();
    println!("  After deduplication: {} entries", final_count);

    // 6. Парсим win_args.txt — содержит -p (module path), --add-opens и другие JVM флаги для Forge 1.17+
    // Формат: каждая строка — один аргумент (комментарии начинаются с #)
    // Также содержит program args после разделителя, нам нужны только JVM флаги
    let (extra_jvm_args, win_args_module_path) = parse_forge_win_args(&win_args_text, mc_dir);
    if !extra_jvm_args.is_empty() {
        println!("  Forge JVM args: {} extra flags (--add-opens etc.)", extra_jvm_args.len());
    }
    if !win_args_module_path.is_empty() {
        println!("  Module path from win_args.txt: {} jars", win_args_module_path.len());
    }

    app.emit("launch-progress", LaunchProgress {
        stage: "forge".to_string(),
        progress: 0.98,
        message: "Forge Loader installed!".to_string(),
    }).ok();

    println!("✅ Forge Loader installed (main class: {}, {} game args)", main_class, forge_game_args.len());
    Ok((final_classpath, main_class, extra_jvm_args, forge_game_args, win_args_module_path))
}

/// Парсит win_args.txt из Forge installer и возвращает JVM аргументы
/// win_args.txt содержит строки вида:
///   --add-opens java.base/java.lang.invoke=ALL-UNNAMED \
///   -DignoreList=... \
///   cpw.mods.bootstraplauncher.BootstrapLauncher \
///   --launchTarget ... (program args)
/// Нам нужны только JVM флаги (до имени main class)
/// Returns (jvm_args, module_path_jars_from_win_args)
fn parse_forge_win_args(win_args_text: &str, _mc_dir: &std::path::Path) -> (Vec<String>, Vec<String>) {
    if win_args_text.is_empty() {
        return (forge_required_jvm_args(), vec![]);
    }
    
    // Собираем все токены из файла (убираем \ продолжения строк и комментарии)
    let mut all_tokens: Vec<String> = Vec::new();
    for line in win_args_text.lines() {
        let line = line.trim().trim_end_matches('\\').trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        for token in line.split_whitespace() {
            let token = token.trim_end_matches('\\');
            if !token.is_empty() {
                all_tokens.push(token.to_string());
            }
        }
    }
    
    let mut jvm_args: Vec<String> = Vec::new();
    // Module path jars parsed from -p in win_args.txt (relative paths, need mc_dir prefix)
    let mut module_path_jars: Vec<String> = Vec::new();
    let mut i = 0;
    
    while i < all_tokens.len() {
        let token = &all_tokens[i];
        
        // -p <path> or --module-path <path>: the bootstrap module path defined by Forge
        if token == "-p" || token == "--module-path" {
            if i + 1 < all_tokens.len() {
                i += 1;
                let path_val = &all_tokens[i];
                // Split by ; (Windows) or : (Unix)
                let sep = if path_val.contains(';') { ';' } else { ':' };
                for part in path_val.split(sep) {
                    let part = part.trim();
                    if !part.is_empty() {
                        module_path_jars.push(part.to_string());
                    }
                }
            }
        }
        // --add-opens, --add-exports, --add-reads могут быть в двух форматах:
        //   1) "--add-opens=java.base/java.lang.invoke=ALL-UNNAMED"  (один токен)
        //   2) "--add-opens" "java.base/java.lang.invoke=ALL-UNNAMED" (два токена)
        else if token == "--add-opens" || token == "--add-exports" || token == "--add-reads" {
            jvm_args.push(token.clone());
            // Следующий токен — значение модуля
            if i + 1 < all_tokens.len() {
                i += 1;
                let value = all_tokens[i].clone();
                jvm_args.push(value);
            }
        } else if token.starts_with("--add-opens=")
            || token.starts_with("--add-exports=")
            || token.starts_with("--add-reads=")
        {
            // Один токен со знаком = — оставляем как есть
            jvm_args.push(token.clone());
        } else if token.starts_with("-DignoreList=") {
            // ignoreList сообщает BSL, какие jar'ы НЕ грузить из legacyClassPath как JPMS named module.
            // win_args.txt от официального инсталлера уже содержит правильный список.
            // Передаём как есть — он уже содержит все нужные jar'ы для данной версии Forge.
            let prefix = "-DignoreList=";
            let existing: Vec<&str> = token[prefix.len()..].split(',').map(|s| s.trim()).collect();
            let mut entries: Vec<String> = existing.iter().map(|s| s.to_string()).collect();
            
            // Добавляем ASM jar'ы если их нет (на случай если win_args.txt их не содержит)
            let asm_jars = [
                "asm-9.5.jar", "asm-commons-9.5.jar", "asm-tree-9.5.jar",
                "asm-analysis-9.5.jar", "asm-util-9.5.jar",
            ];
            for asm in &asm_jars {
                if !entries.iter().any(|e| e.to_lowercase() == asm.to_lowercase()) {
                    entries.push(asm.to_string());
                }
            }
            
            let new_token = format!("{}{}", prefix, entries.join(","));
            println!("  -DignoreList (bootstrap+securejar+ASM on --module-path): {}", new_token);
            jvm_args.push(new_token);
        } else if token.starts_with("-D")
            || token.starts_with("-XX:")
            || token.starts_with("-Xss")
        {
            jvm_args.push(token.clone());
        }
        // Всё остальное (main class, program args) — пропускаем
        
        i += 1;
    }
    
    // Если ничего не нашли — используем хардкод
    if jvm_args.is_empty() && module_path_jars.is_empty() {
        println!("  ⚠️  Could not parse win_args.txt, using hardcoded Forge JVM args");
        return (forge_required_jvm_args(), vec![]);
    }
    
    println!("  Parsed {} JVM args from win_args.txt", jvm_args.len());
    (jvm_args, module_path_jars)
}

/// Минимальный набор --add-opens флагов, необходимых для Forge 1.17+
/// Bootstrap jars (bootstraplauncher, securejarhandler) находятся на --module-path,
/// поэтому --add-opens должен адресовать их по имени модуля, а не ALL-UNNAMED.
fn forge_required_jvm_args() -> Vec<String> {
    vec![
        "--add-opens".to_string(), "java.base/java.util.jar=cpw.mods.securejarhandler".to_string(),
        "--add-opens".to_string(), "java.base/java.lang.invoke=cpw.mods.securejarhandler".to_string(),
        "--add-opens".to_string(), "java.base/java.util=cpw.mods.securejarhandler".to_string(),
        "--add-opens".to_string(), "java.base/java.net=cpw.mods.securejarhandler".to_string(),
        "--add-opens".to_string(), "java.base/java.nio=cpw.mods.securejarhandler".to_string(),
        "--add-opens".to_string(), "java.base/java.io=cpw.mods.securejarhandler".to_string(),
        "--add-opens".to_string(), "java.base/java.lang=cpw.mods.securejarhandler".to_string(),
        "--add-opens".to_string(), "java.base/sun.nio.ch=cpw.mods.securejarhandler".to_string(),
        "--add-opens".to_string(), "java.base/sun.security.util=cpw.mods.securejarhandler".to_string(),
        "--add-opens".to_string(), "java.base/java.util.concurrent=cpw.mods.securejarhandler".to_string(),
        "--add-opens".to_string(), "java.base/java.util.concurrent.atomic=cpw.mods.securejarhandler".to_string(),
        "--add-opens".to_string(), "java.base/java.lang.reflect=cpw.mods.securejarhandler".to_string(),
    ]
}

/// Устанавливает NeoForge Loader и возвращает (classpath, main_class, extra_jvm_args, game_args, module_path_jars).
/// NeoForge использует тот же BootstrapLauncher что и Forge, но с другим Maven-репозиторием.
/// Maven: https://maven.neoforged.net/releases/net/neoforged/neoforge/
/// Версии: https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge
async fn install_neoforge_loader(
    mc_dir: &std::path::Path,
    mc_version: &str,
    vanilla_classpath: &str,
    app: &tauri::AppHandle,
) -> Result<(String, String, Vec<String>, Vec<String>, Vec<String>), String> {
    let client = get_http_client();

    app.emit("launch-progress", LaunchProgress {
        stage: "forge".to_string(),
        progress: 0.93,
        message: "Fetching NeoForge versions...".to_string(),
    }).ok();

    println!("🆕 Installing NeoForge Loader for Minecraft {}", mc_version);

    // 1. Получаем список версий NeoForge для данной версии MC
    // NeoForge версии имеют формат: "21.1.77" для MC 1.21.1, "20.4.237" для MC 1.20.4 и т.д.
    // Для MC 1.20.1 используется legacy NeoForge с форматом "1.20.1-47.1.x" (форк Forge)
    // Начиная с MC 1.20.2 NeoForge использует новую схему версионирования без MC-префикса
    //
    // API: https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge
    // Возвращает: { "versions": ["21.1.77", "21.1.76", ...], "isSnapshot": false }
    println!("  Fetching NeoForge versions from Maven API...");

    let versions_url = "https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge";

    let mut neoforge_versions: Vec<String> = Vec::new();
    let mut last_error = String::new();

    for attempt in 1..=3 {
        println!("  Attempt {} of 3...", attempt);

        match client
            .get(versions_url)
            .timeout(std::time::Duration::from_secs(30))
            .send().await
        {
            Ok(response) => {
                let status = response.status();
                println!("  API response status: {}", status);

                if !status.is_success() {
                    last_error = format!("HTTP error: {}", status);
                    println!("  ❌ {}", last_error);
                    continue;
                }

                match response.text().await {
                    Ok(response_text) => {
                        println!("  Response length: {} bytes", response_text.len());

                        if let Ok(json) = serde_json::from_str::<serde_json::Value>(&response_text) {
                            if let Some(versions_arr) = json["versions"].as_array() {
                                // Фильтруем версии по MC версии
                                // Для MC 1.20.1: версии начинаются с "1.20.1-"
                                // Для MC 1.20.2+: версии начинаются с "<major>.<minor>." где major.minor = MC версия без patch
                                // Например MC 1.21.1 → NeoForge "21.1.x"
                                let mc_prefix = if mc_version == "1.20.1" {
                                    // Legacy NeoForge для 1.20.1
                                    format!("1.20.1-")
                                } else {
                                    // Новая схема: убираем первую "1." из MC версии
                                    // "1.21.1" → "21.1.", "1.20.4" → "20.4.", "1.20.2" → "20.2."
                                    let stripped = mc_version.strip_prefix("1.").unwrap_or(mc_version);
                                    // Берём major.minor (первые два компонента)
                                    let parts: Vec<&str> = stripped.splitn(3, '.').collect();
                                    if parts.len() >= 2 {
                                        format!("{}.{}.", parts[0], parts[1])
                                    } else {
                                        format!("{}.", stripped)
                                    }
                                };

                                println!("  Looking for NeoForge versions with prefix: {}", mc_prefix);

                                for v in versions_arr {
                                    if let Some(s) = v.as_str() {
                                        if s.starts_with(&mc_prefix) {
                                            neoforge_versions.push(s.to_string());
                                        }
                                    }
                                }

                                if !neoforge_versions.is_empty() {
                                    println!("  ✅ Found {} NeoForge versions for MC {}", neoforge_versions.len(), mc_version);
                                    break;
                                }
                            }
                        }

                        last_error = format!("No NeoForge versions found for MC {} in Maven API", mc_version);
                        println!("  ❌ {}", last_error);
                        break;
                    }
                    Err(e) => {
                        last_error = format!("Failed to read response: {}", e);
                        println!("  ❌ {}", last_error);
                    }
                }
            }
            Err(e) => {
                last_error = format!("Failed to send request: {}", e);
                println!("  ❌ {}", last_error);
            }
        }

        if attempt < 3 {
            println!("  ⏳ Waiting 2 seconds before retry...");
            std::thread::sleep(std::time::Duration::from_secs(2));
        }
    }

    if neoforge_versions.is_empty() {
        return Err(format!(
            "No NeoForge versions available for Minecraft {}: {}",
            mc_version, last_error
        ));
    }

    // Берём последнюю (самую новую) версию
    let neoforge_version = neoforge_versions.last().unwrap().clone();
    println!("  Using NeoForge version: {}", neoforge_version);

    // 2. Скачиваем NeoForge installer JAR и извлекаем version.json
    // URL: https://maven.neoforged.net/releases/net/neoforged/neoforge/{version}/neoforge-{version}-installer.jar
    let neoforge_dir = mc_dir.join("neoforge").join(&neoforge_version);
    std::fs::create_dir_all(&neoforge_dir)
        .map_err(|e| format!("create neoforge dir: {}", e))?;

    let version_json_path = neoforge_dir.join("version.json");
    let win_args_path = neoforge_dir.join("win_args.txt");

    // Проверяем кэш: version.json + win_args.txt + критический client JAR
    let need_installer = {
        let neoforge_client_jar = mc_dir.join("libraries").join("net/neoforged/neoforge")
            .join(&neoforge_version).join(format!("neoforge-{}-client.jar", neoforge_version));
        !version_json_path.exists() || !win_args_path.exists() || !neoforge_client_jar.exists()
    };

    let (version_json_text, win_args_text) = if !need_installer {
        println!("  Using cached NeoForge version.json + win_args.txt");
        let vj = std::fs::read_to_string(&version_json_path)
            .map_err(|e| format!("read cached version.json: {}", e))?;
        let wa = std::fs::read_to_string(&win_args_path).unwrap_or_default();
        (vj, wa)
    } else {
        let installer_url = format!(
            "https://maven.neoforged.net/releases/net/neoforged/neoforge/{}/neoforge-{}-installer.jar",
            neoforge_version, neoforge_version
        );

        println!("  Downloading NeoForge installer from: {}", installer_url);

        app.emit("launch-progress", LaunchProgress {
            stage: "forge".to_string(),
            progress: 0.94,
            message: "Downloading NeoForge installer...".to_string(),
        }).ok();

        let installer_bytes = client
            .get(&installer_url)
            .timeout(std::time::Duration::from_secs(120))
            .send().await
            .map_err(|e| format!("Failed to download NeoForge installer: {}", e))?
            .bytes().await
            .map_err(|e| format!("Failed to read NeoForge installer bytes: {}", e))?;

        println!("  Installer size: {} bytes", installer_bytes.len());

        // Installer JAR — это ZIP, извлекаем version.json и win_args.txt
        let cursor = std::io::Cursor::new(installer_bytes.as_ref());
        let mut archive = zip::ZipArchive::new(cursor)
            .map_err(|e| format!("Failed to open NeoForge installer as ZIP: {}", e))?;

        let version_text = {
            let mut entry = archive.by_name("version.json")
                .map_err(|e| format!("version.json not found in NeoForge installer: {}", e))?;
            let mut buf = String::new();
            std::io::Read::read_to_string(&mut entry, &mut buf)
                .map_err(|e| format!("Failed to read version.json from NeoForge installer: {}", e))?;
            buf
        };

        // win_args.txt — JVM флаги для BootstrapLauncher (--add-opens, -DignoreList, -p)
        let args_text = {
            let has_data_win_args = archive.by_name("data/win_args.txt").is_ok();
            let has_root_win_args = !has_data_win_args && archive.by_name("win_args.txt").is_ok();

            if has_data_win_args {
                let mut entry = archive.by_name("data/win_args.txt").unwrap();
                let mut buf = String::new();
                std::io::Read::read_to_string(&mut entry, &mut buf).unwrap_or_default();
                println!("  ✅ Extracted data/win_args.txt ({} bytes)", buf.len());
                println!("  win_args.txt preview: {}", &buf.chars().take(300).collect::<String>());
                buf
            } else if has_root_win_args {
                let mut entry = archive.by_name("win_args.txt").unwrap();
                let mut buf = String::new();
                std::io::Read::read_to_string(&mut entry, &mut buf).unwrap_or_default();
                println!("  ✅ Extracted win_args.txt (root) ({} bytes)", buf.len());
                buf
            } else {
                let names: Vec<String> = (0..archive.len().min(40))
                    .filter_map(|i| archive.by_index(i).ok().map(|e| e.name().to_string()))
                    .collect();
                println!("  ⚠️  win_args.txt not found. Installer contents: {:?}", names);
                String::new()
            }
        };

        std::fs::write(&version_json_path, &version_text)
            .map_err(|e| format!("write version.json cache: {}", e))?;
        if !args_text.is_empty() {
            std::fs::write(&win_args_path, &args_text)
                .map_err(|e| format!("write win_args.txt cache: {}", e))?;
        }

        // Создаём fake launcher_profiles.json для инсталлера
        let launcher_profiles_path = mc_dir.join("launcher_profiles.json");
        if !launcher_profiles_path.exists() {
            let fake_profile = r#"{"profiles":{},"selectedProfile":"","clientToken":"","authenticationDatabase":{},"launcherVersion":{"name":"2.0","format":21}}"#;
            std::fs::write(&launcher_profiles_path, fake_profile)
                .map_err(|e| format!("write launcher_profiles.json: {}", e))?;
            println!("  📝 Created fake launcher_profiles.json for NeoForge installer");
        }

        // Сохраняем installer JAR и запускаем --installClient
        let installer_jar_path = neoforge_dir.join(format!("neoforge-{}-installer.jar", neoforge_version));
        std::fs::write(&installer_jar_path, installer_bytes.as_ref())
            .map_err(|e| format!("write installer jar: {}", e))?;
        println!("  💾 Saved installer JAR to: {}", installer_jar_path.display());

        // NeoForge требует Java 21 для MC 1.20.5+, Java 17 для более ранних версий
        let java_version = get_required_java_version(mc_version);
        let java_home = mc_dir.join("java").join(format!("java-{}", java_version));
        let java_exe = bundled_java_binary(&java_home);
        if !java_exe.exists() {
            return Err(format!(
                "Java not found at {}, cannot run NeoForge installer",
                java_exe.display()
            ));
        }

        println!("  🔨 Running NeoForge installer to generate client JARs...");
        app.emit("launch-progress", LaunchProgress {
            stage: "forge".to_string(),
            progress: 0.96,
            message: "Running NeoForge post-processors (this may take a minute)...".to_string(),
        }).ok();

        let install_output = std::process::Command::new(&java_exe)
            .arg("-jar")
            .arg(&installer_jar_path)
            .arg("--installClient")
            .arg(mc_dir)
            .output()
            .map_err(|e| format!("Failed to run NeoForge installer: {}", e))?;

        let stdout = String::from_utf8_lossy(&install_output.stdout);
        let stderr = String::from_utf8_lossy(&install_output.stderr);
        println!("  Installer stdout: {}", &stdout.chars().take(2000).collect::<String>());
        if !stderr.is_empty() {
            println!("  Installer stderr: {}", &stderr.chars().take(1000).collect::<String>());
        }

        if !install_output.status.success() {
            println!("  ⚠️  NeoForge installer exited with status: {}", install_output.status);
            println!("  Continuing anyway — some files may have been generated");
        } else {
            println!("  ✅ NeoForge installer completed successfully");
        }

        println!("  ✅ Extracted version.json from NeoForge installer");
        (version_text, args_text)
    };

    // 3. Парсим version.json
    let version_json: serde_json::Value = serde_json::from_str(&version_json_text)
        .map_err(|e| format!("Failed to parse NeoForge version.json: {}", e))?;

    let main_class = version_json["mainClass"]
        .as_str()
        .ok_or("Missing mainClass in NeoForge version.json")?
        .to_string();

    println!("  Main class: {}", main_class);

    let libraries = version_json["libraries"]
        .as_array()
        .ok_or("Missing libraries in NeoForge version.json")?;

    println!("  Libraries: {}", libraries.len());

    // Извлекаем game arguments (--launchTarget neoforgeClient, --fml.* и т.д.)
    let mut neoforge_game_args: Vec<String> = Vec::new();
    if let Some(args_obj) = version_json["arguments"].as_object() {
        if let Some(game_args) = args_obj["game"].as_array() {
            for arg in game_args {
                if let Some(s) = arg.as_str() {
                    neoforge_game_args.push(s.to_string());
                }
            }
            println!("  NeoForge game args: {} arguments", neoforge_game_args.len());
        }
    }

    app.emit("launch-progress", LaunchProgress {
        stage: "forge".to_string(),
        progress: 0.95,
        message: "Downloading NeoForge libraries...".to_string(),
    }).ok();

    // 4. Скачиваем библиотеки NeoForge
    let libraries_dir = mc_dir.join("libraries");
    let mut neoforge_classpath_parts: Vec<String> = Vec::new();

    for lib in libraries {
        let lib_name = lib["name"].as_str().unwrap_or("");
        if lib_name.is_empty() {
            continue;
        }

        let parts: Vec<&str> = lib_name.split(':').collect();
        if parts.len() < 3 {
            println!("  ⚠️  Invalid library name: {}", lib_name);
            continue;
        }

        let group = parts[0].replace('.', "/");
        let artifact = parts[1];
        let version = parts[2];
        let classifier = parts.get(3).copied().unwrap_or("");

        let jar_name = if classifier.is_empty() {
            format!("{}-{}.jar", artifact, version)
        } else {
            format!("{}-{}-{}.jar", artifact, version, classifier)
        };
        let lib_path = libraries_dir.join(&group).join(artifact).join(version).join(&jar_name);

        if !lib_path.exists() {
            let lib_url = if let Some(url) = lib["downloads"]["artifact"]["url"].as_str() {
                if url.is_empty() {
                    if lib_name.contains("ow2.asm") || lib_name.starts_with("org.ow2.asm") {
                        format!("https://repo1.maven.org/maven2/{}/{}/{}/{}", group, artifact, version, jar_name)
                    } else if lib_name.starts_with("net.minecraft:client:")
                        || (lib_name.starts_with("net.neoforged:neoforge:") && lib_name.contains(":client"))
                    {
                        format!("https://maven.neoforged.net/releases/{}/{}/{}/{}", group, artifact, version, jar_name)
                    } else {
                        println!("  ⏭️  Skipping embedded lib: {}", lib_name);
                        continue;
                    }
                } else {
                    url.to_string()
                }
            } else if let Some(base_url) = lib["url"].as_str() {
                format!("{}/{}/{}/{}/{}", base_url.trim_end_matches('/'), group, artifact, version, jar_name)
            } else {
                // NeoForge Maven как дефолт
                format!("https://maven.neoforged.net/releases/{}/{}/{}/{}", group, artifact, version, jar_name)
            };

            println!("  📥 Downloading {}", lib_name);
            download_file(&client, &lib_url, &lib_path).await
                .unwrap_or_else(|e| println!("  ⚠️  Failed to download {}: {}", lib_name, e));

            // Fallback на Maven Central
            if !lib_path.exists() {
                let fallback_url = format!(
                    "https://repo1.maven.org/maven2/{}/{}/{}/{}",
                    group, artifact, version, jar_name
                );
                println!("  🔄 Trying Maven Central fallback for {}", lib_name);
                download_file(&client, &fallback_url, &lib_path).await
                    .unwrap_or_else(|e| println!("  ⚠️  Fallback also failed for {}: {}", lib_name, e));
            }
        }

        if lib_path.exists() {
            neoforge_classpath_parts.push(lib_path.to_string_lossy().to_string());
        } else if lib_name.starts_with("net.minecraft:client:")
            || (lib_name.starts_with("net.neoforged:neoforge:") && lib_name.contains(":client"))
        {
            println!("  ❌ CRITICAL: Failed to download required NeoForge library: {}", lib_name);
        }
    }

    // 5. Объединяем classpath: NeoForge библиотеки + vanilla classpath
    let mut all_classpath_parts = neoforge_classpath_parts;
    all_classpath_parts.extend(
        vanilla_classpath.split(classpath_sep()).map(|s| s.to_string())
    );

    println!("  Deduplicating classpath ({} entries)...", all_classpath_parts.len());
    let final_classpath = deduplicate_classpath(&all_classpath_parts, classpath_sep());
    let final_count = final_classpath.split(classpath_sep()).count();
    println!("  After deduplication: {} entries", final_count);

    // 6. Парсим win_args.txt — JVM флаги для BootstrapLauncher (идентично Forge)
    let (extra_jvm_args, win_args_module_path) = parse_forge_win_args(&win_args_text, mc_dir);
    if !extra_jvm_args.is_empty() {
        println!("  NeoForge JVM args: {} extra flags", extra_jvm_args.len());
    }
    if !win_args_module_path.is_empty() {
        println!("  Module path from win_args.txt: {} jars", win_args_module_path.len());
    }

    app.emit("launch-progress", LaunchProgress {
        stage: "forge".to_string(),
        progress: 0.98,
        message: "NeoForge Loader installed!".to_string(),
    }).ok();

    println!("✅ NeoForge Loader installed (main class: {}, {} game args)", main_class, neoforge_game_args.len());
    Ok((final_classpath, main_class, extra_jvm_args, neoforge_game_args, win_args_module_path))
}

/// Скачивает все файлы Minecraft в `mc_dir` если их нет.
/// Возвращает (classpath, main_class, natives_dir, asset_index_id, assets_dir).
async fn ensure_minecraft_installed(
    mc_dir: &std::path::Path,
    version: &str,
    app: &tauri::AppHandle,
) -> Result<(String, String, std::path::PathBuf, String), String> {

            let client = get_http_client();

    // 1. Скачиваем манифест версий
    println!("📋 Fetching version manifest…");
    app.emit("launch-progress", LaunchProgress {
        stage: "manifest".to_string(),
        progress: 0.05,
        message: "Fetching version manifest...".to_string(),
    }).ok();
    
    let manifest: VersionManifest = client
        .get("https://piston-meta.mojang.com/mc/game/version_manifest_v2.json")
        .send().await.map_err(|e| format!("manifest fetch: {}", e))?
        .json().await.map_err(|e| format!("manifest parse: {}", e))?;

    let entry = manifest.versions.iter()
        .find(|v| v.id == version)
        .ok_or_else(|| format!("Версия {} не найдена в манифесте Mojang.", version))?;

    // 2. Скачиваем version JSON
    app.emit("launch-progress", LaunchProgress {
        stage: "version".to_string(),
        progress: 0.1,
        message: "Downloading version metadata...".to_string(),
    }).ok();
    
    let version_json_path = mc_dir.join("versions").join(version).join(format!("{}.json", version));
    download_file(&client, &entry.url, &version_json_path).await?;

    let ver_text = std::fs::read_to_string(&version_json_path)
        .map_err(|e| format!("read version json: {}", e))?;
    let ver: VersionJson = serde_json::from_str(&ver_text)
        .map_err(|e| format!("parse version json: {}", e))?;

    // 3. Скачиваем client.jar
    let client_jar = mc_dir.join("versions").join(version).join(format!("{}.jar", version));
    println!("📦 Downloading client JAR ({} MB)…", ver.downloads.client.size / 1_048_576);
    app.emit("launch-progress", LaunchProgress {
        stage: "client".to_string(),
        progress: 0.2,
        message: format!("Downloading client ({} MB)...", ver.downloads.client.size / 1_048_576),
    }).ok();
    
    download_file(&client, &ver.downloads.client.url, &client_jar).await?;

    // 4. Скачиваем библиотеки
    let libraries_dir = mc_dir.join("libraries");
    let mut classpath_parts: Vec<String> = Vec::new();
    let natives_dir = mc_dir.join("versions").join(version).join(format!("{}-natives", version));
    std::fs::create_dir_all(&natives_dir).map_err(|e| format!("mkdir natives: {}", e))?;

    let os = current_os();
    let os_arch = if cfg!(target_arch = "x86_64") { "64" } else { "32" };

    println!("📚 Downloading {} libraries…", ver.libraries.len());
    app.emit("launch-progress", LaunchProgress {
        stage: "libraries".to_string(),
        progress: 0.3,
        message: format!("Downloading {} libraries...", ver.libraries.len()),
    }).ok();
    
    let mut lib_count = 0;
    let total_libs = ver.libraries.len();
    
    for lib in &ver.libraries {
        if !library_passes_rules(lib) { continue; }

        let Some(dl) = &lib.downloads else { continue; };

        // Обычный artifact
        if let Some(artifact) = &dl.artifact {
            let dest = libraries_dir.join(&artifact.path);
            download_file(&client, &artifact.url, &dest).await
                .unwrap_or_else(|e| println!("  ⚠️  lib {}: {}", lib.name, e));
            if dest.exists() {
                classpath_parts.push(dest.to_string_lossy().to_string());
            }
        }

        // Natives
        if let (Some(natives_map), Some(classifiers)) = (&lib.natives, &dl.classifiers) {
            let native_key_template = natives_map.get(os).cloned()
                .unwrap_or_default()
                .replace("${arch}", os_arch);
            if !native_key_template.is_empty() {
                if let Some(native_artifact) = classifiers.get(&native_key_template) {
                    let dest = libraries_dir.join(&native_artifact.path);
                    download_file(&client, &native_artifact.url, &dest).await
                        .unwrap_or_else(|e| println!("  ⚠️  native {}: {}", lib.name, e));
                    // Распаковываем natives JAR в natives_dir
                    if dest.exists() {
                        extract_natives(&dest, &natives_dir)
                            .unwrap_or_else(|e| println!("  ⚠️  extract native: {}", e));
                    }
                }
            }
        }
        
        lib_count += 1;
        if lib_count % 10 == 0 {
            let progress = 0.3 + (lib_count as f32 / total_libs as f32) * 0.3;
            app.emit("launch-progress", LaunchProgress {
                stage: "libraries".to_string(),
                progress,
                message: format!("Downloading libraries ({}/{})...", lib_count, total_libs),
            }).ok();
        }
    }

    // client.jar в конец classpath
    classpath_parts.push(client_jar.to_string_lossy().to_string());
    let classpath = classpath_parts.join(classpath_sep());

    // 5. Asset index
    app.emit("launch-progress", LaunchProgress {
        stage: "assets".to_string(),
        progress: 0.65,
        message: "Downloading asset index...".to_string(),
    }).ok();
    
    let asset_index_dir = mc_dir.join("assets").join("indexes");
    let asset_index_path = asset_index_dir.join(format!("{}.json", ver.asset_index.id));
    download_file(&client, &ver.asset_index.url, &asset_index_path).await?;

    // 6. Assets (объекты)
    let ai_text = std::fs::read_to_string(&asset_index_path)
        .map_err(|e| format!("read asset index: {}", e))?;
    let asset_objects: AssetObjects = serde_json::from_str(&ai_text)
        .map_err(|e| format!("parse asset index: {}", e))?;
    let objects_dir = mc_dir.join("assets").join("objects");

    println!("🎨 Downloading {} assets…", asset_objects.objects.len());
    app.emit("launch-progress", LaunchProgress {
        stage: "assets".to_string(),
        progress: 0.7,
        message: format!("Downloading {} assets...", asset_objects.objects.len()),
    }).ok();
    
    // Скачиваем асинхронно пачками по 32
    let assets_vec: Vec<_> = asset_objects.objects.values().cloned().collect();
    let total_assets = assets_vec.len();
    let mut asset_count = 0;
    
    for chunk in assets_vec.chunks(32) {
        let mut tasks = Vec::new();
        for obj in chunk {
            let hash = obj.hash.clone();
            let prefix = &hash[..2];
            let dest = objects_dir.join(prefix).join(&hash);
            if dest.exists() { 
                asset_count += 1;
                continue; 
            }
            let url = format!("https://resources.download.minecraft.net/{}/{}", prefix, hash);
            let c = client.clone();
            tasks.push(async move { download_file(&c, &url, &dest).await });
        }
        for t in tasks { 
            t.await.unwrap_or_else(|e| println!("  ⚠️  asset: {}", e)); 
            asset_count += 1;
        }
        
        let progress = 0.7 + (asset_count as f32 / total_assets as f32) * 0.25;
        app.emit("launch-progress", LaunchProgress {
            stage: "assets".to_string(),
            progress,
            message: format!("Downloading assets ({}/{})...", asset_count, total_assets),
        }).ok();
    }

    app.emit("launch-progress", LaunchProgress {
        stage: "complete".to_string(),
        progress: 1.0,
        message: "Ready to launch!".to_string(),
    }).ok();
    
    println!("✅ Minecraft {} ready in {:?}", version, mc_dir);
    Ok((classpath, ver.main_class, natives_dir, ver.asset_index.id))
}

/// Распаковывает ZIP/JAR natives, исключая META-INF
fn extract_natives(jar_path: &std::path::Path, dest_dir: &std::path::Path) -> Result<(), String> {
    let file = std::fs::File::open(jar_path).map_err(|e| e.to_string())?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| e.to_string())?;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = entry.name().to_string();
        if name.starts_with("META-INF") || name.ends_with('/') { continue; }
        // zip-slip guard: entry names must stay inside the natives dir
        if name.contains("..") || name.starts_with('/') || name.contains(':') { continue; }
        let out_path = dest_dir.join(&name);
        if let Some(p) = out_path.parent() { std::fs::create_dir_all(p).ok(); }
        if !out_path.exists() {
            let mut out = std::fs::File::create(&out_path).map_err(|e| e.to_string())?;
            std::io::copy(&mut entry, &mut out).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

// ─── launch_game ─────────────────────────────────────────────────────────────

// ─── Ely.by / TLauncher авторизация ──────────────────────────────────────────

#[derive(serde::Serialize, serde::Deserialize, Debug)]
struct TlAuthResult {
    username: String,
    uuid: String,
    access_token: String,
}

#[tauri::command]
async fn tl_login(email: String, password: String, server: Option<String>) -> Result<TlAuthResult, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("HTTP client error: {}", e))?;

    let client_token = uuid_v4();

    let body = serde_json::json!({
        "agent": { "name": "Minecraft", "version": 1 },
        "username": email,
        "password": password,
        "clientToken": client_token,
        "requestUser": true
    });

    // TLauncher использует authserver.mojang.com (стандартный Yggdrasil),
    // но с собственными аккаунтами через DNS-перехват.
    // Ely.by — открытая альтернатива с тем же протоколом.
    // Выбранный в UI сервер пробуется первым, второй остаётся запасным.
    let endpoints = match server.as_deref() {
        Some("elyby") => [
            "https://authserver.ely.by/auth/authenticate",
            "https://auth.tlauncher.org/skin/authentication/authenticate",
        ],
        _ => [
            "https://auth.tlauncher.org/skin/authentication/authenticate",
            "https://authserver.ely.by/auth/authenticate",
        ],
    };

    let mut last_err = String::new();

    for endpoint in &endpoints {
        let resp = match client.post(*endpoint)
            .header("Content-Type", "application/json")
            .json(&body)
            .send()
            .await
        {
            Ok(r) => r,
            Err(e) => {
                last_err = format!("Ошибка подключения к {}: {}", endpoint, e);
                continue;
            }
        };

        let status = resp.status();
        let text = match resp.text().await {
            Ok(t) => t,
            Err(e) => { last_err = e.to_string(); continue; }
        };

        if !status.is_success() {
            if let Ok(err_json) = serde_json::from_str::<serde_json::Value>(&text) {
                last_err = err_json["errorMessage"]
                    .as_str()
                    .or_else(|| err_json["error"].as_str())
                    .unwrap_or("Неверный логин или пароль")
                    .to_string();
            } else {
                last_err = format!("Ошибка авторизации ({})", status);
            }
            // Если 403/401 — неверный пароль, не пробуем следующий endpoint
            if status == 403 || status == 401 {
                return Err(last_err);
            }
            continue;
        }

        let json: serde_json::Value = match serde_json::from_str(&text) {
            Ok(j) => j,
            Err(e) => { last_err = e.to_string(); continue; }
        };

        let access_token = match json["accessToken"].as_str() {
            Some(t) => t.to_string(),
            None => { last_err = "Нет accessToken в ответе".to_string(); continue; }
        };

        let selected_profile = match json.get("selectedProfile") {
            Some(p) => p,
            None => { last_err = "Нет selectedProfile в ответе".to_string(); continue; }
        };

        let username = match selected_profile["name"].as_str() {
            Some(n) => n.to_string(),
            None => { last_err = "Нет имени игрока".to_string(); continue; }
        };

        let uuid_raw = match selected_profile["id"].as_str() {
            Some(u) => u.to_string(),
            None => { last_err = "Нет UUID".to_string(); continue; }
        };

        let uuid = if uuid_raw.len() == 32 && !uuid_raw.contains('-') {
            format!("{}-{}-{}-{}-{}",
                &uuid_raw[0..8], &uuid_raw[8..12],
                &uuid_raw[12..16], &uuid_raw[16..20],
                &uuid_raw[20..32])
        } else {
            uuid_raw
        };

        println!("✅ Auth OK via {}: {} ({})", endpoint, username, uuid);
        return Ok(TlAuthResult { username, uuid, access_token });
    }

    Err(last_err)
}

#[tauri::command]
async fn tl_register(username: String, email: String, password: String) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("HTTP client error: {}", e))?;

    let resp = client
        .post("https://authserver.ely.by/api/signup")
        .json(&serde_json::json!({
            "username": username,
            "email": email,
            "password": password,
            "rePassword": password,
        }))
        .send()
        .await
        .map_err(|e| format!("Ошибка подключения: {}", e))?;

    if resp.status().is_success() {
        Ok(())
    } else {
        let body: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
        let msg = body["errorMessage"].as_str().unwrap_or("Ошибка регистрации").to_string();
        Err(msg)
    }
}

fn uuid_v4() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let t = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
    format!("{:08x}-{:04x}-4{:03x}-{:04x}-{:012x}",
        (t & 0xffffffff) as u32,
        ((t >> 32) & 0xffff) as u16,
        ((t >> 48) & 0x0fff) as u16,
        (0x8000 | ((t >> 60) & 0x3fff)) as u16,
        (t >> 64) as u64 & 0xffffffffffff,
    )
}

#[tauri::command]
async fn launch_game(
    instance_id: String,
    instance_name: String,
    version: String,
    loader: String,
    ram: u32,
    java_path: Option<String>,
    jvm_args: Option<String>,
    res_w: u32,
    res_h: u32,
    fullscreen: bool,
    build_path: Option<String>,
    username: Option<String>,
    uuid: Option<String>,
    access_token: Option<String>,
    account_type: Option<String>,
    app: tauri::AppHandle,
) -> Result<String, String> {
    use std::process::Command;
    use std::path::PathBuf;

    println!("🚀 Launching Minecraft {} ({})", version, loader);
    // Директория инстанса (игровые данные: saves, mods, etc.)
    let instance_dir = if let Some(ref custom) = build_path {
        PathBuf::from(custom).join(&instance_name)
    } else {
        let app_data = app.path().app_data_dir()
            .map_err(|e| format!("app_data_dir: {}", e))?;
        app_data.join("instances").join(&instance_id)
    };
    std::fs::create_dir_all(&instance_dir)
        .map_err(|e| format!("create instance dir: {}", e))?;

    // Общая директория для хранения файлов Minecraft (разделяется между инстансами)
    let mc_dir = {
        let app_data = app.path().app_data_dir()
            .map_err(|e| format!("app_data_dir: {}", e))?;
        app_data.join("minecraft_files")
    };
    std::fs::create_dir_all(&mc_dir)
        .map_err(|e| format!("create mc_dir: {}", e))?;

    // Устанавливаем Minecraft если нужно
    let (vanilla_classpath, vanilla_main_class, natives_dir, asset_index_id) =
        ensure_minecraft_installed(&mc_dir, &version, &app).await?;

    check_cancelled!();

    // Скачиваем TLauncher authlib 6.0.54.2 если нужен TLauncher аккаунт
    // TLauncher заменяет com.mojang:authlib:6.0.54 -> org.tlauncher:authlib:6.0.54.3
    // Также скачиваем authlib-injector для корректной работы LAN-мультиплеера.
    // authlib-injector работает как Java агент и перехватывает ВСЕ запросы к Mojang,
    // включая hasJoined на LAN-сервере — это единственный способ заставить LAN работать
    // без изменений на стороне сервера друга.
    // authlib-injector нужен только для ely.by (у них есть ALT API endpoint).
    // Для TLauncher используем замену authlib в classpath — это правильный подход,
    // который использует сам TLauncher. authlib-injector с TLauncher не работает
    // потому что auth.tlauncher.org не реализует ALT API протокол.
    let mut authlib_injector_path: Option<std::path::PathBuf> = None;
    if account_type.as_deref() == Some("elyby") {
        let injector_dir = mc_dir.join("authlib-injector");
        std::fs::create_dir_all(&injector_dir)
            .map_err(|e| format!("create injector dir: {}", e))?;
        let injector_path = injector_dir.join("authlib-injector.jar");
        
        let injector_valid = injector_path.exists() && 
            injector_path.metadata().map(|m| m.len() > 10240).unwrap_or(false);
        
        if !injector_valid {
            println!("  📥 Downloading authlib-injector...");
            let client = reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(60))
                .redirect(reqwest::redirect::Policy::limited(10))
                .build().map_err(|e| e.to_string())?;
            
            // authlib-injector — скачиваем через GitHub API assets (обходит редиректы)
            // Имя файла: authlib-injector-1.2.7.jar (не authlib-injector.jar!)
            let injector_urls = [
                // GitHub API assets — прямой бинарный доступ без редиректов
                "https://api.github.com/repos/yushijinhun/authlib-injector/releases/assets/329401618",
                // Fallback: прямой URL релиза
                "https://github.com/yushijinhun/authlib-injector/releases/download/v1.2.7/authlib-injector-1.2.7.jar",
            ];
            
            let mut downloaded = false;
            for url in &injector_urls {
                println!("  🔗 Trying authlib-injector from: {}", url);
                let mut req = client.get(*url);
                // GitHub API assets требует Accept: application/octet-stream
                if url.contains("api.github.com") {
                    req = req.header("Accept", "application/octet-stream");
                }
                match req.send().await {
                    Ok(resp) if resp.status().is_success() => {
                        match resp.bytes().await {
                            Ok(bytes) if bytes.len() > 10240 => {
                                std::fs::write(&injector_path, &bytes)
                                    .map_err(|e| format!("write authlib-injector: {}", e))?;
                                println!("  ✅ authlib-injector downloaded ({} bytes)", bytes.len());
                                downloaded = true;
                                break;
                            }
                            Ok(bytes) => println!("  ⚠️  Got {} bytes (too small)", bytes.len()),
                            Err(e) => println!("  ⚠️  Failed to read: {}", e),
                        }
                    }
                    Ok(resp) => println!("  ⚠️  HTTP {} from {}", resp.status(), url),
                    Err(e) => println!("  ⚠️  Failed to connect: {}", e),
                }
            }
            
            if downloaded {
                authlib_injector_path = Some(injector_path);
            } else {
                println!("  ⚠️  Could not download authlib-injector — LAN may not work");
            }
        } else {
            println!("  ✅ authlib-injector already present");
            authlib_injector_path = Some(injector_path);
        }
    }

    if account_type.as_deref() == Some("tlauncher") {
        let tl_authlib_dir = mc_dir.join("libraries")
            .join("org").join("tlauncher").join("authlib").join("6.0.54.3");
        let tl_authlib_path = tl_authlib_dir.join("authlib-6.0.54.3.jar");
        let authlib_valid = tl_authlib_path.exists() && 
            tl_authlib_path.metadata().map(|m| m.len() > 1024).unwrap_or(false);
        
        if !authlib_valid {
            if tl_authlib_path.exists() {
                println!("  ⚠️  TLauncher authlib exists but appears corrupt, re-downloading...");
                let _ = std::fs::remove_file(&tl_authlib_path);
            } else {
                println!("  📥 Downloading TLauncher authlib 6.0.54.3...");
            }
            std::fs::create_dir_all(&tl_authlib_dir)
                .map_err(|e| format!("create authlib dir: {}", e))?;
            let client = reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(30))
                .build().map_err(|e| e.to_string())?;
            
            // URL из официального кэша TLauncher (libraries-1.7.json).
            // Важно: реальное имя файла authlib-6.0.54.3.jar,
            // и сервер res.tlauncher.org работает по HTTP (не HTTPS).
            let authlib_urls = [
                "http://res.tlauncher.org/unb/libraries/org/tlauncher/authlib/6.0.54.3/authlib-6.0.54.3.jar",
                // Fallback: другие версии authlib совместимые с MC 1.21.x
                "http://res.tlauncher.org/unb/libraries/org/tlauncher/authlib/6.0.55.1/authlib-6.0.55.4.jar",
                "http://res.tlauncher.org/unb/libraries/org/tlauncher/authlib/6.0.57.1/authlib-6.0.57.1.jar",
            ];
            
            let mut downloaded = false;
            for url in &authlib_urls {
                println!("  🔗 Trying: {}", url);
                match client.get(*url).send().await {
                    Ok(resp) if resp.status().is_success() => {
                        match resp.bytes().await {
                            Ok(bytes) if bytes.len() > 1024 => {
                                std::fs::write(&tl_authlib_path, &bytes)
                                    .map_err(|e| format!("write authlib: {}", e))?;
                                println!("  ✅ TLauncher authlib 6.0.54.3 downloaded ({} bytes) from {}", bytes.len(), url);
                                downloaded = true;
                                break;
                            }
                            Ok(bytes) => {
                                println!("  ⚠️  Got {} bytes from {} (too small, skipping)", bytes.len(), url);
                            }
                            Err(e) => println!("  ⚠️  Failed to read response from {}: {}", url, e),
                        }
                    }
                    Ok(resp) => println!("  ⚠️  HTTP {} from {}", resp.status(), url),
                    Err(e) => println!("  ⚠️  Failed to connect to {}: {}", url, e),
                }
            }
            
            if !downloaded {
                println!("  ⚠️  Could not download TLauncher authlib — will use JVM args for session redirect instead");
            }
        }
    }

    // Если в папке mods есть старые tl_skin_cape_forge файлы — удаляем их,
    // они несовместимы с NeoForge и вызывают ошибку загрузки.
    if account_type.as_deref() == Some("tlauncher") {
        let mods_dir = instance_dir.join("mods");
        if mods_dir.exists() {
            if let Ok(entries) = std::fs::read_dir(&mods_dir) {
                for entry in entries.flatten() {
                    let name = entry.file_name().to_string_lossy().to_string();
                    if name.starts_with("tl_skin_cape_forge") || name.starts_with("tl_skin_cape_fabric") {
                        let _ = std::fs::remove_file(entry.path());
                        println!("  🗑️  Removed incompatible tl_skin_cape mod: {}", name);
                    }
                }
            }
        }
    }

    // Устанавливаем модлоадер если нужно
    let mut forge_jvm_args: Vec<String> = Vec::new();
    let mut forge_game_args: Vec<String> = Vec::new();
    let mut forge_module_path_jars: Vec<String> = Vec::new();
    let (classpath, main_class) = match loader.as_str() {
        "Fabric" => {
            let (cp, mc) = install_fabric_loader(&mc_dir, &version, &vanilla_classpath, &app).await?;
            (cp, mc)
        }
        "Forge" => {
            let (cp, mc, jvm_args, game_args, module_path_jars) = install_forge_loader(&mc_dir, &version, &vanilla_classpath, &app).await?;
            forge_jvm_args = jvm_args;
            forge_game_args = game_args;
            forge_module_path_jars = module_path_jars;
            (cp, mc)
        }
        "NeoForge" => {
            let (cp, mc, jvm_args, game_args, module_path_jars) = install_neoforge_loader(&mc_dir, &version, &vanilla_classpath, &app).await?;
            forge_jvm_args = jvm_args;
            forge_game_args = game_args;
            forge_module_path_jars = module_path_jars;
            (cp, mc)
        }
        _ => {
            if loader != "Vanilla" {
                println!("⚠️  Modloader {} not yet supported, using vanilla", loader);
            }
            (vanilla_classpath, vanilla_main_class)
        }
    };

    // ─── TLauncher: подменяем vanilla Mojang authlib на authlib от TLauncher ───
    // TLauncher использует собственный authlib (org.tlauncher:authlib), который знает
    // корректные эндпоинты для валидации сессии (hasJoined) против TLauncher-серверов.
    // Vanilla-автлиб не может этого сделать (у TLauncher нет стандартного hasJoined),
    // поэтому для TLauncher-аккаунтов убираем Mojang authlib из classpath и подставляем
    // TLauncher authlib. Если нужный JAR не найден — остаёмся на vanilla.
    let classpath = if account_type.as_deref() == Some("tlauncher") {
        let tl_authlib = mc_dir.join("libraries")
            .join("org").join("tlauncher").join("authlib").join("6.0.54.3")
            .join("authlib-6.0.54.3.jar");
        if tl_authlib.exists() {
            let sep = classpath_sep();
            let mut parts: Vec<String> = classpath.split(sep)
                .filter(|p| !p.replace('\\', "/").contains("/com/mojang/authlib/"))
                .map(|s| s.to_string())
                .collect();
            parts.insert(0, tl_authlib.to_string_lossy().to_string());
            println!("  🔐 Using TLauncher authlib: {}", tl_authlib.display());
            parts.join(sep)
        } else {
            println!("  ⚠️ TLauncher authlib not found at {}, keeping vanilla authlib", tl_authlib.display());
            classpath
        }
    } else {
        classpath
    };

    // ─── Auto-disable CustomSkinLoader for Forge/NeoForge 1.21+ ────────────
    {
        let mc_parts: Vec<u32> = version.split('.').filter_map(|s| s.parse().ok()).collect();
        let is_mc_121_plus = mc_parts.len() >= 2 && (mc_parts[0] > 1 || (mc_parts[0] == 1 && mc_parts[1] >= 21));
        if (loader == "Forge" || loader == "NeoForge") && is_mc_121_plus {
            let mods_dir = instance_dir.join("mods");
            if mods_dir.exists() {
                if let Ok(entries) = std::fs::read_dir(&mods_dir) {
                    for entry in entries.flatten() {
                        let name = entry.file_name().to_string_lossy().to_string();
                        let name_lower = name.to_lowercase();
                        if name_lower.contains("customskinloader") && name_lower.ends_with(".jar") {
                            let disabled_name = format!("{}.disabled", name);
                            let disabled_path = mods_dir.join(&disabled_name);
                            if !disabled_path.exists() {
                                if std::fs::rename(entry.path(), &disabled_path).is_ok() {
                                    println!("  🗑️  Disabled CustomSkinLoader ({}) due to incompatibility with {} {}",
                                        name, loader, version);
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // Для TLauncher аккаунтов НЕ заменяем Mojang authlib на TLauncher authlib в classpath.
    //
    // Раньше мы удаляли com/mojang/authlib из classpath и вставляли TLauncher authlib 6.0.54.3.
    // Проблема: TLauncher authlib основана на СТАРОЙ версии Mojang authlib (без метода
    // com.mojang.util.UUIDTypeAdapter.fromUUID(UUID)), который требуется Minecraft 1.17+
    // (включая 1.20.1). Результат: NoSuchMethodError 'UUIDTypeAdapter.fromUUID' → crash.
    //
    // Решение: оставляем оригинальную Mojang authlib в classpath (она правильной версии
    // для данной версии MC). JVM системные свойства -Dminecraft.api.*.host=... уже
    // перенаправляют авторизационные запросы на auth.tlauncher.org, что достаточно
    // для входа в игру. LAN-мультиплеер работает через стандартные механизмы MC.
    if account_type.as_deref() == Some("tlauncher") {
        println!("  🔑 TLauncher account: keeping original Mojang authlib in classpath (redirect via JVM properties)");
    }

    let required_java_version = resolve_required_java_version(&version, &loader, &instance_dir);
    println!(
        "  Required Java version: {}+ (loader: {}, mc: {})",
        required_java_version, loader, version
    );

    // Java - автоматическая загрузка нужной версии и валидация совместимости
    let java_executable = if let Some(custom_java) = java_path.filter(|s| !s.is_empty()) {
        // Если пользователь указал свой путь к Java, проверяем совместимость
        println!("  Using custom Java: {}", custom_java);

        match get_java_major_version(&custom_java) {
            Some(custom_version) if custom_version >= required_java_version => custom_java,
            Some(custom_version) => {
                return Err(format!(
                    "Выбрана Java {} ({}), но требуется Java {}+ для запуска этой сборки.",
                    custom_version, custom_java, required_java_version
                ));
            }
            None => {
                return Err(format!(
                    "Не удалось определить версию Java по пути: {}",
                    custom_java
                ));
            }
        }
    } else {
        // Автоматически загружаем нужную версию Java в директорию лаунчера
        let java_dir = mc_dir.join("java");
        std::fs::create_dir_all(&java_dir)
            .map_err(|e| format!("create java dir: {}", e))?;

        match ensure_java_installed(required_java_version, &java_dir, &app).await {
            Ok(java_path) => java_path,
            Err(e) => {
                // Fallback на системную Java только если она совместима
                println!("  ⚠️ {}", e);
                println!("  🔄 Trying compatible system Java...");
                get_compatible_system_java(required_java_version).await?
            }
        }
    };

    check_cancelled!();

    // Route the game to the discrete GPU (see ensure_gpu_preference docs)
    ensure_gpu_preference(&java_executable);

    let mut args: Vec<String> = Vec::new();

    // Санируем RAM: не даём выставить бессмысленные значения,
    // иначе JVM-аргументы могут сильно навредить производительности.
    // Верхняя граница — вся физическая память (-Xmx это лишь потолок,
    // память не резервируется заранее); при неизвестном объёме — 32 ГБ.
    let ram_limit_mb = {
        let total_bytes = system_total_memory_bytes();
        if total_bytes > 0 {
            ((total_bytes / 1_048_576).max(2048)) as u32
        } else {
            32768
        }
    };
    let ram = if ram == 0 { 4096 } else { ram.min(ram_limit_mb) };

    // JVM аргументы
    args.push(format!("-Xmx{}M", ram));
    // Не форсируем огромный начальный heap (раньше было ram/2). При большом -Xms
    // JVM сразу коммитит много памяти, что вызывает лишнюю нагрузку и может
    // приводить к микро-фризам/чёрным кадрам. Берём умеренный начальный размер,
    // чтобы кучa не "дёргалась" при росте, но и не выделяла всё заранее.
    let initial_heap = (ram / 4).clamp(512, 4096);
    args.push(format!("-Xms{}M", initial_heap));
    args.push(format!("-Djava.library.path={}", natives_dir.to_string_lossy()));

    // Для TLauncher аккаунта оригинальная Mojang authlib остаётся в classpath.
    // Перенаправление API-запросов на auth.tlauncher.org делается через JVM свойства ниже.
    if account_type.as_deref() == Some("tlauncher") {
        println!("  🔑 TLauncher account: keeping original Mojang authlib (redirect via JVM properties)");
    }
    args.push("-XX:+UnlockExperimentalVMOptions".into());
    args.push("-XX:+UseG1GC".into());
    // Крупные G1GC-тюнинги (регионы 32M, резервирование 20%, целевой паузы 50мс)
    // имеют смысл только на большой куче (>= 4 ГБ). На маленькой куче они приводят
    // к частым полным сборкам G1 (humongous allocations) => stop-the-world паузы =>
    // чёрные кадры/мерцание. Поэтому применяем их только при достаточном объёме RAM.
    if ram >= 4096 {
        args.push("-XX:G1NewSizePercent=20".into());
        args.push("-XX:G1ReservePercent=20".into());
        args.push("-XX:MaxGCPauseMillis=50".into());
        args.push("-XX:G1HeapRegionSize=32M".into());
    }

    // CustomSkinLoader: игнорировать неудачные патчи (несовместимость с NeoForge 1.21.1)
    args.push("-Dcustomskinloader.ignorePatchFailure=true".into());

    // Forge 1.17+ требует --add-opens флаги для доступа к внутренним модулям Java
    for arg in &forge_jvm_args {
        args.push(arg.clone());
    }
    
    // Forge 1.20+ требует -DlibraryDirectory для поиска библиотек
    let libraries_dir = mc_dir.join("libraries");
    args.push(format!("-DlibraryDirectory={}", libraries_dir.to_string_lossy()));
    
    // Диагностика: проверяем что -DignoreList и -DmergeModules пришли из win_args.txt
    println!("  Parsed JVM args with -D flags: {:?}", 
        forge_jvm_args.iter()
            .filter(|a| a.starts_with("-DignoreList") || a.starts_with("-DmergeModules"))
            .collect::<Vec<_>>()
    );
    
    println!("  --add-opens flags: {:?}",
        args.iter()
            .enumerate()
            .filter(|(_, a)| a.contains("--add-opens"))
            .map(|(i, _)| format!("{} {}", args[i], args.get(i+1).unwrap_or(&"".to_string())))
            .collect::<Vec<_>>()
    );

    // Кастомные JVM аргументы
    if let Some(custom) = jvm_args {
        for arg in custom.split_whitespace() {
            args.push(arg.to_string());
        }
    }

    // Classpath и главный класс — схема для Forge 1.17+ (BootstrapLauncher)
    //
    // Ключевая проблема: ASM нужны одновременно в двух ролях:
    //   1) В AppClassLoader (-cp): securejarhandler вызывает ASM прямо в main:84
    //      ДО построения JPMS module layer. Нет в -cp → NoClassDefFoundError.
    //   2) Как JPMS automatic module: mixin требует org.objectweb.asm как named module.
    //      Нет в module layer → FindException: Module not found.
    //
    // Решение: ASM в -cp, но НЕ в -DlegacyClassPath.
    //   BSL строит module layer только из legacyClassPath. Если ASM там нет —
    //   BSL не пытается открыть их через union:// SecureJar, нет MalformedURLException.
    //   При этом Java автоматически делает jar'ы из -cp доступными как "automatic modules"
    //   (ASM 9.x содержит Automatic-Module-Name в MANIFEST.MF), и mixin их находит.
    //
    // Итоговая схема:
    //   -cp               = bootstraplauncher + securejarhandler + все 5 ASM jar'ов
    //   -DlegacyClassPath = ВСЕ jar'ы КРОМЕ bootstraplauncher + securejarhandler + ASM
    //   -DignoreList      = bootstraplauncher + securejarhandler + ASM (из win_args.txt как есть)
    if main_class == "cpw.mods.bootstraplauncher.BootstrapLauncher" 
        || main_class == "net.minecraftforge.bootstrap.BootstrapLauncher" {
        let cp_sep = classpath_sep();
        let all_jars: Vec<&str> = classpath.split(cp_sep).collect();

        let is_asm = |p: &str| {
            let norm = p.replace('\\', "/").to_lowercase();
            norm.contains("/ow2/asm") || norm.contains("/asm-")
        };
        let is_boot = |p: &str| {
            let norm = p.replace('\\', "/").to_lowercase();
            // Never put the vanilla client JAR on the module path
            if norm.contains("/versions/") { return false; }
            norm.contains("bootstraplauncher") || norm.contains("securejarhandler") 
                || is_asm(p) || norm.contains("jarjarfilesystems")
        };

        // Module path: prefer the -p value from win_args.txt (authoritative for this Forge version).
        // Fall back to heuristic only if win_args.txt had no -p.
        let boot_jars: Vec<String> = if !forge_module_path_jars.is_empty() {
            // win_args.txt paths are relative to mc_dir (e.g. "libraries/cpw/mods/...")
            forge_module_path_jars.iter().map(|rel| {
                let p = std::path::Path::new(rel);
                if p.is_absolute() {
                    rel.clone()
                } else {
                    mc_dir.join(rel).to_string_lossy().to_string()
                }
            }).collect()
        } else {
            all_jars.iter().copied().filter(|p| is_boot(p))
                .map(|s| s.to_string()).collect()
        };

        // legacyClassPath: все jar'ы КРОМЕ vanilla client JAR.
        // Forge предоставляет собственный пропатченный клиент (client-*-srg.jar, forge-*-client.jar).
        // Если vanilla 1.20.x.jar попадёт в legacyClassPath, BSL загрузит его как automatic JPMS
        // модуль с именем "_1._20._x", что конфликтует с модулем "minecraft" от Forge →
        // ResolutionException: Modules minecraft and _1._20._x export package net.minecraft.client
        let legacy_jars: Vec<&str> = all_jars.iter().copied().filter(|p| {
            let norm = p.replace('\\', "/");
            // Exclude entries like .../versions/1.20.x/1.20.x.jar (vanilla client)
            !norm.contains("/versions/") || !norm.ends_with(".jar")
        }).collect();

        let asm_in_boot = boot_jars.iter().filter(|p| is_asm(p)).count();
        println!("  🔍 Boot CP ({} jars): {} core + {} ASM", boot_jars.len(), boot_jars.len() - asm_in_boot, asm_in_boot);
        for jar in &boot_jars {
            println!("     - {}", jar.split(&['/', '\\'][..]).last().unwrap_or(jar));
        }

        let _boot_cp = if boot_jars.is_empty() {
            println!("  ⚠️  bootstraplauncher.jar not found, using full classpath in -cp");
            classpath.clone()
        } else {
            boot_jars.join(cp_sep)
        };

        let legacy_cp = legacy_jars.join(cp_sep);

        println!("  Bootstrap CP ({} jars): {:?}", boot_jars.len(), &boot_jars[..boot_jars.len().min(5)]);
        println!("  Legacy CP ({} jars, all inclusive)", legacy_jars.len());

        // -DignoreList из win_args.txt используем как есть (содержит bootstrap + securejar + ASM).
        // Это сообщает BSL не пытаться загружать их из legacyClassPath как union:// SecureJar.
        let has_ignore_list = args.iter().any(|a| a.starts_with("-DignoreList="));
        if !has_ignore_list {
            println!("  ⚠️  -DignoreList not found in win_args.txt, adding default");
            args.push(
                "-DignoreList=bootstraplauncher-1.1.2.jar,securejarhandler-2.1.6.jar,asm-9.5.jar,asm-commons-9.5.jar,asm-tree-9.5.jar,asm-analysis-9.5.jar,asm-util-9.5.jar,JarJarFileSystems-0.3.19.jar"
                .to_string()
            );
        }

        // -DmergeModules не добавляем принудительно — берём из win_args.txt если есть.
        let has_merge_modules = args.iter().any(|a| a.starts_with("-DmergeModules="));
        if !has_merge_modules {
            println!("  ℹ️  -DmergeModules not in win_args.txt, skipping (version-specific)");
        }

        // На Windows нужен явный разделитель для legacyClassPath
        args.push(format!("-DlegacyClassPath.separator={}", cp_sep));

        args.push(format!("-DlegacyClassPath={}", legacy_cp));
        
        // Для Java 17+ нужен --module-path для ВСЕХ bootstrap jars (включая ASM)
        // потому что securejarhandler требует org.objectweb.asm как модуль.
        // ALL-MODULE-PATH загружает ВСЕ модули из --module-path в boot layer,
        // делая их видимыми для дочернего module layer который строит BSL.
        if !boot_jars.is_empty() {
            let module_path = boot_jars.join(cp_sep);
            println!("  Module path ({} jars): {:?}", boot_jars.len(), &boot_jars[..boot_jars.len().min(3)]);
            args.push("--module-path".into());
            args.push(module_path);
            args.push("--add-modules".into());
            // ALL-MODULE-PATH: все модули из --module-path попадают в boot layer
            // (bootstraplauncher, securejarhandler, org.objectweb.asm, org.objectweb.asm.commons, ...)
            // Это необходимо чтобы BSL мог видеть ASM при построении дочернего module layer
            args.push("ALL-MODULE-PATH".into());
        }
        
        // Пустой -cp всё равно нужен (Java требует)
        args.push("-cp".into());
        args.push(".".to_string());
    } else {
        args.push("-cp".into());
        args.push(classpath);
    }
    args.push(main_class.clone());

    // Forge game arguments (--launchTarget fmlclient, --fml.* и т.д.)
    // Должны идти ПЕРЕД vanilla game args
    if !forge_game_args.is_empty() {
        println!("  Forge game args: {:?}", forge_game_args);
    }
    for arg in forge_game_args {
        args.push(arg);
    }

    // Аргументы игры
    args.push("--version".into());
    args.push(version.clone());
    args.push("--gameDir".into());
    args.push(instance_dir.to_string_lossy().to_string());
    args.push("--assetsDir".into());
    args.push(mc_dir.join("assets").to_string_lossy().to_string());
    args.push("--assetIndex".into());
    args.push(asset_index_id);

    if fullscreen {
        args.push("--fullscreen".into());
    } else {
        // Clamp the windowed size to the primary monitor's working area (minus
        // taskbar). A window larger than the screen gets resized by the window
        // manager, and Minecraft then reports "unsupported resolution" for the
        // size it asked for but never received.
        let (res_w, res_h) = clamp_to_workarea(res_w, res_h);
        args.push("--width".into());
        args.push(res_w.to_string());
        args.push("--height".into());
        args.push(res_h.to_string());
    }

    // Авторизация: используем данные аккаунта если есть, иначе offline
    let player_username = username.filter(|s| !s.is_empty()).unwrap_or_else(|| "Player".to_string());
    let player_uuid = uuid.filter(|s| !s.is_empty()).unwrap_or_else(|| "00000000-0000-0000-0000-000000000000".to_string());
    let player_token = access_token.filter(|s| !s.is_empty()).unwrap_or_else(|| "0".to_string());
    let is_tlauncher = account_type.as_deref() == Some("tlauncher");
    let is_elyby = account_type.as_deref() == Some("elyby");

    // Для TLauncher-аккаунтов используем mojang-режим — клиент выполняет hasJoined,
    // который обрабатывает подменённый TLauncher-authlib (он знает корректные эндпоинты).
    // Ely.by работает через authlib-injector, также mojang-режим.
    let user_type = if is_tlauncher || is_elyby { "mojang" } else { "legacy" };

    // Для TLauncher аккаунтов: session server перенаправляем на auth.tlauncher.org.
    // TLauncher authlib перехватывает sessionserver.mojang.com и отправляет на auth.tlauncher.org.
    // Мы делаем то же самое через системные свойства Java.
    if is_tlauncher {
        // authlib-injector НЕ используем для TLauncher — он требует ALT API endpoint,
        // которого у TLauncher нет. Вместо этого используем замену authlib в classpath
        // (TLauncher authlib 6.0.54.x) + JVM свойства для перенаправления сессий.
        // ВАЖНО: minecraft.api.session.host должен быть БАЗОВЫМ URL сервиса сессий
        // (как у Mojang — .../session/minecraft), тогда vanilla-автлиб добавляет к нему
        // /hasJoined и получает корректный эндпоинт валидации:
        //   session.host=.../session/minecraft  ->  .../session/minecraft/hasJoined
        // Раньше здесь стоял /skin — это давало .../skin/hasJoined, которого не
        // существует => сервер не может проверить сессию => «Not found».
        args.insert(0, "-Dminecraft.api.auth.host=https://auth.tlauncher.org/skin/authentication".into());
        args.insert(0, "-Dminecraft.api.session.host=https://auth.tlauncher.org/session/minecraft".into());
        args.insert(0, "-Dminecraft.api.services.host=https://api.minecraftservices.com".into());
        args.insert(0, "-Dminecraft.api.skins.host=https://auth.tlauncher.org/skin".into());
        args.insert(0, "-Dminecraft.api.account.host=https://auth.tlauncher.org/skin".into());
        println!("  🔑 TLauncher session redirect: https://auth.tlauncher.org/session/minecraft");
    } else if is_elyby {
        if let Some(ref injector) = authlib_injector_path {
            let injector_arg = format!("-javaagent:{}=https://authserver.ely.by", injector.to_string_lossy());
            args.insert(0, injector_arg);
            println!("  🔑 authlib-injector enabled → https://authserver.ely.by");
        }
        args.insert(0, "-Dminecraft.api.auth.host=https://authserver.ely.by/auth".into());
        args.insert(0, "-Dminecraft.api.session.host=https://authserver.ely.by/session".into());
        args.insert(0, "-Dminecraft.api.services.host=https://api.minecraftservices.com".into());
        args.insert(0, "-Dminecraft.api.skins.host=https://skinsystem.ely.by".into());
        println!("  🔑 Ely.by auth + session + skins redirect enabled");
    }

    args.push("--username".into());
    args.push(player_username);
    args.push("--uuid".into());
    args.push(player_uuid);
    args.push("--accessToken".into());
    args.push(player_token);
    args.push("--userType".into());
    args.push(user_type.to_string());

    println!("  Java: {}", java_executable);
    println!("  Main class: {}", main_class);
    println!("  Instance dir: {:?}", instance_dir);

    check_cancelled!();

    match Command::new(&java_executable)
        .args(&args)
        .current_dir(&instance_dir)
        .spawn()
    {
        Ok(child) => {
            let pid = child.id();
            println!("✅ Game process started with PID: {}", pid);
            
            // Сохраняем PID процесса для отслеживания
            {
                let mut processes = get_game_processes().lock().map_err(|e| e.to_string())?;
                if let Some(session) = processes.get_mut(&instance_id) {
                    session.pid = Some(pid);
                    println!("📊 Tracking game process PID {} for instance {}", pid, instance_id);
                }
            }
            
            let msg = match loader.as_str() {
                "Fabric" => format!("Minecraft {} запущен с Fabric!", instance_name),
                "Forge" => format!("Minecraft {} запущен с Forge!", instance_name),
                "Vanilla" => format!("Minecraft {} запущен!", instance_name),
                _ => format!("Minecraft {} запущен! ({} not yet supported)", instance_name, loader),
            };
            Ok(msg)
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            Err("Java не найдена. Установите совместимую JDK и добавьте её в PATH или укажите путь к исполняемому файлу Java в настройках инстанса.".to_string())
        }
        Err(e) => Err(format!("Не удалось запустить игру: {}", e)),
    }
}

// ─── Вспомогательные функции (остались без изменений) ────────────────────────

#[allow(dead_code)]
fn find_jars_recursive(dir: &std::path::Path, jars: &mut Vec<String>) {
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file() && path.extension().and_then(|s| s.to_str()) == Some("jar") {
                jars.push(path.to_string_lossy().to_string());
            } else if path.is_dir() && jars.len() < 500 {
                find_jars_recursive(&path, jars);
            }
        }
    }
}

#[tauri::command]
fn get_data_dir(app: tauri::AppHandle) -> Result<String, String> {
    app.path().app_data_dir()
        .map(|p| p.to_string_lossy().to_string())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn add_play_time(instance_id: String, minutes: u32) -> Result<String, String> {
    // Эта команда будет вызываться из frontend для обновления времени игры
    // Frontend сам отслеживает время и передаёт его сюда
    println!("📊 Adding {} minutes to instance {}", minutes, instance_id);
    Ok(format!("Added {} minutes", minutes))
}

// Глобальное хранилище для отслеживания запущенных процессов
use std::sync::Mutex;
use std::collections::HashMap;

#[allow(dead_code)]
struct GameProcess {
    instance_id: String,
    start_time: std::time::Instant,
    pid: Option<u32>,
}

static GAME_PROCESSES: OnceLock<Mutex<HashMap<String, GameProcess>>> = OnceLock::new();

fn get_game_processes() -> &'static Mutex<HashMap<String, GameProcess>> {
    GAME_PROCESSES.get_or_init(|| Mutex::new(HashMap::new()))
}

// Проверяет, запущен ли процесс с данным PID
fn is_process_running(pid: u32) -> bool {
    #[cfg(target_os = "windows")]
    {
        use std::process::Command;
        let output = Command::new("tasklist")
            .args(["/FI", &format!("PID eq {}", pid), "/NH"])
            .output();
        
        if let Ok(output) = output {
            let stdout = String::from_utf8_lossy(&output.stdout);
            return stdout.contains(&pid.to_string());
        }
        false
    }
    
    #[cfg(not(target_os = "windows"))]
    {
        use std::process::Command;
        Command::new("kill")
            .args(["-0", &pid.to_string()])
            .output()
            .map(|output| output.status.success())
            .unwrap_or(false)
    }
}

#[tauri::command]
fn start_play_session(instance_id: String) -> Result<String, String> {
    let mut processes = get_game_processes().lock().map_err(|e| e.to_string())?;
    
    processes.insert(instance_id.clone(), GameProcess {
        instance_id: instance_id.clone(),
        start_time: std::time::Instant::now(),
        pid: None, // PID будет установлен после запуска процесса
    });
    
    println!("⏱️ Started play session for instance {}", instance_id);
    Ok("Session started".to_string())
}

#[tauri::command]
fn check_process_status(instance_id: String) -> Result<bool, String> {
    let processes = get_game_processes().lock().map_err(|e| e.to_string())?;
    
    if let Some(process) = processes.get(&instance_id) {
        if let Some(pid) = process.pid {
            let is_running = is_process_running(pid);
            println!("🔍 Process {} for instance {} is {}", pid, instance_id, if is_running { "running" } else { "stopped" });
            Ok(is_running)
        } else {
            // PID еще не установлен, считаем что процесс запускается
            Ok(true)
        }
    } else {
        // Сессия не найдена
        Ok(false)
    }
}

#[tauri::command]
fn end_play_session(instance_id: String) -> Result<u32, String> {
    let mut processes = get_game_processes().lock().map_err(|e| e.to_string())?;
    
    if let Some(process) = processes.remove(&instance_id) {
        let elapsed = process.start_time.elapsed();
        let minutes = (elapsed.as_secs() / 60).max(1); // Минимум 1 минута
        println!("⏱️ Ended play session for instance {} - played {} minutes", instance_id, minutes);
        Ok(minutes as u32)
    } else {
        println!("⚠️ No active session found for instance {}", instance_id);
        Ok(0)
    }
}

#[tauri::command]
fn get_play_session_time(instance_id: String) -> Result<u32, String> {
    let processes = get_game_processes().lock().map_err(|e| e.to_string())?;
    
    if let Some(process) = processes.get(&instance_id) {
        let elapsed = process.start_time.elapsed();
        let minutes = elapsed.as_secs() / 60;
        Ok(minutes as u32)
    } else {
        Ok(0)
    }
}

#[tauri::command]
async fn download_mod(
    url: String,
    instance_id: String,
    instance_name: String,
    mod_type: String,
    filename: String,
    build_path: Option<String>,
    app: tauri::AppHandle,
) -> Result<String, String> {
    use std::fs;
    use std::path::PathBuf;
    println!("🔽 download_mod: {} -> {}", url, filename);
    
    let instance_dir = if let Some(custom_path) = build_path {
        PathBuf::from(custom_path).join(&instance_name)
    } else {
        let app_data_dir = app.path().app_data_dir()
            .map_err(|e| format!("Failed to get app data dir: {}", e))?;
        app_data_dir.join("instances").join(&instance_id)
    };
    
    println!("📁 Instance directory: {:?}", instance_dir);
    println!("📁 Instance directory exists: {}", instance_dir.exists());
    
    let target_dir = match mod_type.as_str() {
        "mod" => instance_dir.join("mods"),
        "resourcepack" => instance_dir.join("resourcepacks"),
        "shader" | "shaderpack" => instance_dir.join("shaderpacks"),
        _ => instance_dir.join("mods"),
    };
    
    println!("📁 Target directory: {:?}", target_dir);
    println!("📁 Target directory exists: {}", target_dir.exists());
    
    fs::create_dir_all(&target_dir)
        .map_err(|e| format!("Failed to create directory: {}", e))?;
        
    println!("📁 Directory created/verified");
    
    println!("🌐 Starting download from: {}", url);
    
    // Используем глобальный http клиент с User-Agent для Modrinth CDN
    let client = get_http_client();
    
    let mut last_err;
    let mut server_errors = 0u32;
    let response = loop {
        match client.get(&url).send().await {
            Ok(resp) => {
                if resp.status().is_success() {
                    break resp;
                }
                    last_err = format!("HTTP {}", resp.status());
                println!("  ⚠️  {}", last_err);
                // retry a limited number of times for 5xx errors
                if resp.status().is_server_error() {
                    server_errors += 1;
                    if server_errors > 3 {
                        return Err(format!("Download failed after {} server-error retries: {}", server_errors, last_err));
                    }
                    std::thread::sleep(std::time::Duration::from_secs(2));
                    continue;
                }
                return Err(last_err);
            }
            Err(e) => {
                last_err = format!("{}", e);
                println!("  ⚠️  Attempt failed: {}", last_err);
                // retry once
                std::thread::sleep(std::time::Duration::from_secs(2));
                match client.get(&url).send().await {
                    Ok(resp) => {
                        if resp.status().is_success() {
                            break resp;
                        }
                        last_err = format!("HTTP {} (retry)", resp.status());
                        return Err(last_err);
                    }
                    Err(e2) => {
                        return Err(format!("Failed to download after 2 attempts: {} / {}", last_err, e2));
                    }
                }
            }
        }
    };
        
    println!("📊 Response status: {}", response.status());
    
    let bytes = response.bytes().await
        .map_err(|e| format!("Failed to read bytes: {}", e))?;
        
    println!("📦 Downloaded {} bytes", bytes.len());
    
    // Проверяем что файл не пустой и не слишком маленький
    if bytes.len() < 1024 {
        println!("⚠️ WARNING: Downloaded file is very small ({} bytes), might be an error page", bytes.len());
    }
    
    sanitize_filename(&filename)?;
    let file_path = target_dir.join(&filename);
    println!("💾 Writing to: {:?}", file_path);
    
    fs::write(&file_path, bytes)
        .map_err(|e| format!("Failed to write file: {}", e))?;
        
    println!("✅ File written successfully");
    println!("🔍 File exists after write: {}", file_path.exists());
    
    if let Ok(metadata) = fs::metadata(&file_path) {
        println!("📊 File size: {} bytes", metadata.len());
    }
    
    // Дополнительная проверка: сканируем папку чтобы убедиться что файл виден
    println!("🔍 Scanning directory to verify file is visible...");
    if let Ok(entries) = fs::read_dir(&target_dir) {
        for entry in entries.flatten() {
            if let Some(name) = entry.file_name().to_str() {
                println!("   Found file: {}", name);
                if name == filename {
                    println!("   ✅ Target file confirmed in directory listing");
                }
            }
        }
    }
    
    Ok(file_path.to_string_lossy().to_string())
}

#[tauri::command]
async fn delete_mod(
    instance_id: String,
    instance_name: String,
    mod_type: String,
    filename: String,
    build_path: Option<String>,
    app: tauri::AppHandle,
) -> Result<String, String> {
    use std::path::PathBuf;
    
    println!("🗑️ delete_mod called with:");
    println!("   instance_id: {}", instance_id);
    println!("   instance_name: {}", instance_name);
    println!("   mod_type: {}", mod_type);
    println!("   filename: {}", filename);
    println!("   build_path: {:?}", build_path);
    
    // Проверяем, что filename не пустой
    if filename.trim().is_empty() {
        let error_msg = "Filename is empty - cannot delete file".to_string();
        println!("❌ {}", error_msg);
        return Err(error_msg);
    }
    
    let instance_dir = if let Some(custom_path) = build_path {
        PathBuf::from(custom_path).join(&instance_name)
    } else {
        let app_data_dir = app.path().app_data_dir()
            .map_err(|e| format!("Failed to get app data dir: {}", e))?;
        app_data_dir.join("instances").join(&instance_id)
    };
    
    println!("   instance_dir: {:?}", instance_dir);
    println!("   instance_dir exists: {}", instance_dir.exists());
    
    let target_dir = match mod_type.as_str() {
        "mod" => instance_dir.join("mods"),
        "resourcepack" => instance_dir.join("resourcepacks"),
        "shader" | "shaderpack" => instance_dir.join("shaderpacks"),
        _ => instance_dir.join("mods"),
    };
    
    println!("   target_dir: {:?}", target_dir);
    println!("   target_dir exists: {}", target_dir.exists());
    
    // Создаем папку если не существует
    if !target_dir.exists() {
        println!("   Creating target directory...");
        std::fs::create_dir_all(&target_dir)
            .map_err(|e| format!("Failed to create target directory: {}", e))?;
    }
    
    sanitize_filename(&filename)?;
    let file_path = target_dir.join(&filename);
    println!("   file_path: {:?}", file_path);
    println!("   file_exists: {}", file_path.exists());
    
    // Если файл не существует, попробуем найти его в папке
    if !file_path.exists() {
        println!("   File not found at expected path, searching in directory...");
        
        if let Ok(entries) = std::fs::read_dir(&target_dir) {
            let mut found_files = Vec::new();
            for entry in entries {
                if let Ok(entry) = entry {
                    let entry_name = entry.file_name().to_string_lossy().to_string();
                    found_files.push(entry_name.clone());
                    
                    // Проверяем точное совпадение или частичное
                    if entry_name == filename || entry_name.contains(&filename.replace(".jar", "")) {
                        println!("   Found similar file: {}", entry_name);
                        let similar_path = target_dir.join(&entry_name);
                        
                        match std::fs::remove_file(&similar_path) {
                            Ok(()) => {
                                let success_msg = format!("File deleted successfully: {}", entry_name);
                                println!("✅ {}", success_msg);
                                return Ok(success_msg);
                            }
                            Err(e) => {
                                let error_msg = format!("Failed to delete similar file {}: {}", entry_name, e);
                                println!("❌ {}", error_msg);
                                return Err(error_msg);
                            }
                        }
                    }
                }
            }
            
            println!("   Files in directory: {:?}", found_files);
        }
        
        let error_msg = format!("File not found: {} in directory {:?}", filename, target_dir);
        println!("⚠️ {}", error_msg);
        return Err(error_msg);
    }
    
    // Проверяем права доступа к файлу
    if let Ok(metadata) = std::fs::metadata(&file_path) {
        println!("   File size: {} bytes", metadata.len());
        println!("   File readonly: {}", metadata.permissions().readonly());
        
        // Если файл только для чтения, пытаемся изменить права
        if metadata.permissions().readonly() {
            println!("   File is readonly, attempting to change permissions...");
            let mut perms = metadata.permissions();
            perms.set_readonly(false);
            if let Err(e) = std::fs::set_permissions(&file_path, perms) {
                println!("   ⚠️ Failed to change permissions: {}", e);
            }
        }
    }
    
    // Пытаемся удалить файл
    println!("   Attempting to delete file...");
    match std::fs::remove_file(&file_path) {
        Ok(()) => {
            let success_msg = format!("File deleted successfully: {}", filename);
            println!("✅ {}", success_msg);
            
            // Дополнительная проверка - убеждаемся, что файл действительно удален
            if file_path.exists() {
                println!("⚠️ WARNING: File still exists after deletion!");
                let warning_msg = format!("File deletion reported success but file still exists: {}", filename);
                return Err(warning_msg);
            } else {
                println!("✅ Confirmed: File no longer exists");
            }
            
            Ok(success_msg)
        }
        Err(e) => {
            let error_msg = format!("Failed to delete file {}: {} (Error kind: {:?})", filename, e, e.kind());
            println!("❌ {}", error_msg);
            
            // Дополнительная диагностика
            println!("   Additional diagnostics:");
            println!("   - Current working directory: {:?}", std::env::current_dir());
            println!("   - File still exists after error: {}", file_path.exists());
            
            // Попробуем переименовать файл как альтернативу
            let backup_name = format!("{}.deleted", filename);
            let backup_path = target_dir.join(&backup_name);
            
            match std::fs::rename(&file_path, &backup_path) {
                Ok(()) => {
                    let success_msg = format!("File renamed to {}.deleted (deletion failed, but file is disabled)", filename);
                    println!("⚡ {}", success_msg);
                    Ok(success_msg)
                }
                Err(rename_err) => {
                    println!("   ❌ Rename also failed: {}", rename_err);
                    Err(error_msg)
                }
            }
        }
    }
}

#[tauri::command]
async fn verify_file_deleted(
    instance_id: String,
    instance_name: String,
    mod_type: String,
    filename: String,
    build_path: Option<String>,
    app: tauri::AppHandle,
) -> Result<bool, String> {
    use std::path::PathBuf;
    
    println!("🔍 verify_file_deleted called with:");
    println!("   filename: {}", filename);
    
    let instance_dir = if let Some(custom_path) = build_path {
        PathBuf::from(custom_path).join(&instance_name)
    } else {
        let app_data_dir = app.path().app_data_dir()
            .map_err(|e| format!("Failed to get app data dir: {}", e))?;
        app_data_dir.join("instances").join(&instance_id)
    };
    
    let target_dir = match mod_type.as_str() {
        "mod" => instance_dir.join("mods"),
        "resourcepack" => instance_dir.join("resourcepacks"),
        "shader" | "shaderpack" => instance_dir.join("shaderpacks"),
        _ => instance_dir.join("mods"),
    };
    
    sanitize_filename(&filename)?;
    let file_path = target_dir.join(&filename);
    let exists = file_path.exists();
    
    println!("   file_path: {:?}", file_path);
    println!("   file_exists: {}", exists);
    
    Ok(!exists) // Возвращаем true если файл НЕ существует (успешно удален)
}

#[tauri::command]
async fn toggle_mod(
    instance_id: String,
    instance_name: String,
    mod_type: String,
    filename: String,
    build_path: Option<String>,
    app: tauri::AppHandle,
) -> Result<bool, String> {
    use std::path::PathBuf;
    
    println!("🔄 toggle_mod called with:");
    println!("   instance_id: {}", instance_id);
    println!("   instance_name: {}", instance_name);
    println!("   mod_type: {}", mod_type);
    println!("   filename: {}", filename);
    println!("   build_path: {:?}", build_path);
    
    if filename.trim().is_empty() {
        return Err("Filename is empty".to_string());
    }
    
    let instance_dir = if let Some(custom_path) = build_path {
        PathBuf::from(custom_path).join(&instance_name)
    } else {
        let app_data_dir = app.path().app_data_dir()
            .map_err(|e| format!("Failed to get app data dir: {}", e))?;
        app_data_dir.join("instances").join(&instance_id)
    };
    
    let target_dir = match mod_type.as_str() {
        "mod" => instance_dir.join("mods"),
        "resourcepack" => instance_dir.join("resourcepacks"),
        "shader" | "shaderpack" => instance_dir.join("shaderpacks"),
        _ => instance_dir.join("mods"),
    };
    
    if !target_dir.exists() {
        std::fs::create_dir_all(&target_dir)
            .map_err(|e| format!("Failed to create target directory: {}", e))?;
    }
    
    sanitize_filename(&filename)?;
    let file_path = target_dir.join(&filename);

    // Проверяем, выключен ли мод (имеет расширение .disabled)
    let is_disabled = filename.ends_with(".disabled");
    
    let (from_path, to_path, new_disabled_state) = if is_disabled {
        // Включаем мод: убираем .disabled
        let enabled_filename = filename.trim_end_matches(".disabled");
        (file_path.clone(), target_dir.join(enabled_filename), false)
    } else {
        // Выключаем мод: добавляем .disabled
        let disabled_filename = format!("{}.disabled", filename);
        (file_path.clone(), target_dir.join(&disabled_filename), true)
    };
    
    println!("   from_path: {:?}", from_path);
    println!("   to_path: {:?}", to_path);
    println!("   new_disabled_state: {}", new_disabled_state);
    
    if !from_path.exists() {
        return Err(format!("File not found: {}", filename));
    }
    
    // Переименовываем файл
    match std::fs::rename(&from_path, &to_path) {
        Ok(()) => {
            println!("✅ Mod toggled successfully");
            Ok(new_disabled_state)
        }
        Err(e) => {
            let error_msg = format!("Failed to toggle mod: {}", e);
            println!("❌ {}", error_msg);
            Err(error_msg)
        }
    }
}

#[tauri::command]
fn open_instance_folder(
    instance_id: String,
    instance_name: String,
    build_path: Option<String>,
    app: tauri::AppHandle,
) -> Result<(), String> {
    let instance_dir = if let Some(custom_path) = build_path {
        std::path::PathBuf::from(custom_path).join(&instance_name)
    } else {
        let app_data_dir = app.path().app_data_dir()
            .map_err(|e| format!("Failed to get app data dir: {}", e))?;
        app_data_dir.join("instances").join(&instance_id)
    };
    std::fs::create_dir_all(&instance_dir)
        .map_err(|e| format!("Failed to create instance directory: {}", e))?;
    let path_str = instance_dir.to_string_lossy().to_string();
    #[cfg(target_os = "windows")]
    { std::process::Command::new("explorer").arg(&path_str).spawn().map_err(|e| e.to_string())?; }
    #[cfg(target_os = "macos")]
    { std::process::Command::new("open").arg(&path_str).spawn().map_err(|e| e.to_string())?; }
    #[cfg(target_os = "linux")]
    { std::process::Command::new("xdg-open").arg(&path_str).spawn().map_err(|e| e.to_string())?; }
    Ok(())
}

#[tauri::command]
fn open_backups_folder(app: tauri::AppHandle) -> Result<(), String> {
    let app_data_dir = app.path().app_data_dir()
        .map_err(|e| format!("Failed to get app data dir: {}", e))?;
    let backups_dir = app_data_dir.join("backups");
    std::fs::create_dir_all(&backups_dir)
        .map_err(|e| format!("Failed to create backups directory: {}", e))?;
    let path_str = backups_dir.to_string_lossy().to_string();
    #[cfg(target_os = "windows")]
    { std::process::Command::new("explorer").arg(&path_str).spawn().map_err(|e| e.to_string())?; }
    #[cfg(target_os = "macos")]
    { std::process::Command::new("open").arg(&path_str).spawn().map_err(|e| e.to_string())?; }
    #[cfg(target_os = "linux")]
    { std::process::Command::new("xdg-open").arg(&path_str).spawn().map_err(|e| e.to_string())?; }
    Ok(())
}

#[tauri::command]
fn open_folder(path: String) -> Result<(), String> {
    let folder_path = std::path::PathBuf::from(&path);
    if !folder_path.exists() {
        return Err(format!("Folder does not exist: {}", path));
    }
    let path_str = folder_path.to_string_lossy().to_string();
    #[cfg(target_os = "windows")]
    { std::process::Command::new("explorer").arg(&path_str).spawn().map_err(|e| e.to_string())?; }
    #[cfg(target_os = "macos")]
    { std::process::Command::new("open").arg(&path_str).spawn().map_err(|e| e.to_string())?; }
    #[cfg(target_os = "linux")]
    { std::process::Command::new("xdg-open").arg(&path_str).spawn().map_err(|e| e.to_string())?; }
    Ok(())
}

/// Возвращает полный путь к файлу мода/шейдера/ресурспака.
#[tauri::command]
async fn get_mod_file_path(
    instance_id: String,
    instance_name: String,
    mod_type: String,
    filename: String,
    build_path: Option<String>,
    app: tauri::AppHandle,
) -> Result<String, String> {
    use std::path::PathBuf;
    let instance_dir = if let Some(custom_path) = build_path {
        PathBuf::from(custom_path).join(&instance_name)
    } else {
        let app_data_dir = app.path().app_data_dir()
            .map_err(|e| format!("Failed to get app data dir: {}", e))?;
        app_data_dir.join("instances").join(&instance_id)
    };
    let target_dir = match mod_type.as_str() {
        "mod" => instance_dir.join("mods"),
        "resourcepack" => instance_dir.join("resourcepacks"),
        "shader" | "shaderpack" => instance_dir.join("shaderpacks"),
        _ => instance_dir.join("mods"),
    };
    sanitize_filename(&filename)?;
    Ok(target_dir.join(&filename).to_string_lossy().to_string())
}

/// Открывает папку в проводнике с выделенным файлом.
#[tauri::command]
fn reveal_file(path: String) -> Result<(), String> {
    let file_path = std::path::PathBuf::from(&path);
    // Если файл не существует — открываем родительскую папку
    let target = if file_path.exists() {
        file_path.clone()
    } else if let Some(parent) = file_path.parent() {
        parent.to_path_buf()
    } else {
        return Err(format!("Path does not exist: {}", path));
    };

    #[cfg(target_os = "windows")]
    {
        if file_path.exists() {
            // Используем PowerShell + SHOpenFolderAndSelectItems через Shell32 COM.
            // Это единственный надёжный способ выделить файл И проскроллить к нему.
            // explorer /select, иногда не скроллит если окно уже открыто.
            let path_escaped = target.to_string_lossy().replace('\'', "''");
            let ps_script = format!(
                r#"
$path = '{path}'
$shell = New-Object -ComObject Shell.Application
$folder = $shell.NameSpace((Split-Path $path))
if ($folder) {{
    $item = $folder.ParseName((Split-Path $path -Leaf))
    if ($item) {{
        $folder.Self.InvokeVerb('open')
        Start-Sleep -Milliseconds 300
        $shell.Windows() | ForEach-Object {{
            if ($_.Document -and $_.Document.Folder.Self.Path -eq (Split-Path $path)) {{
                $_.Document.SelectItem($item, 29)
            }}
        }}
    }}
}}
"#,
                path = path_escaped
            );
            // Запускаем PowerShell скрипт, затем fallback на explorer /select,
            let ps_result = std::process::Command::new("powershell")
                .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", &ps_script])
                .spawn();
            if ps_result.is_err() {
                // Fallback: обычный explorer /select,
                let select_arg = format!("/select,{}", target.to_string_lossy());
                std::process::Command::new("explorer")
                    .arg(&select_arg)
                    .spawn()
                    .map_err(|e| e.to_string())?;
            }
        } else {
            std::process::Command::new("explorer")
                .arg(target.to_string_lossy().as_ref())
                .spawn()
                .map_err(|e| e.to_string())?;
        }
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .args(["-R", &target.to_string_lossy()])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        // nautilus поддерживает --select, остальные FM — просто открываем папку
        let parent = file_path.parent().unwrap_or(&target);
        let _ = std::process::Command::new("nautilus")
            .args(["--select", &target.to_string_lossy()])
            .spawn()
            .or_else(|_| std::process::Command::new("xdg-open").arg(&parent.to_string_lossy().as_ref()).spawn())
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn check_mod_exists(
    instance_id: String,
    instance_name: String,
    mod_type: String,
    filename: String,
    build_path: Option<String>,
    app: tauri::AppHandle,
) -> Result<bool, String> {
    use std::path::PathBuf;
    let instance_dir = if let Some(custom_path) = build_path {
        PathBuf::from(custom_path).join(&instance_name)
    } else {
        let app_data_dir = app.path().app_data_dir()
            .map_err(|e| format!("Failed to get app data dir: {}", e))?;
        app_data_dir.join("instances").join(&instance_id)
    };
    let target_dir = match mod_type.as_str() {
        "mod" => instance_dir.join("mods"),
        "resourcepack" => instance_dir.join("resourcepacks"),
        "shader" | "shaderpack" => instance_dir.join("shaderpacks"),
        _ => instance_dir.join("mods"),
    };
    sanitize_filename(&filename)?;
    Ok(target_dir.join(&filename).exists())
}

#[tauri::command]
async fn hash_mod_file(
    instance_id: String,
    instance_name: String,
    mod_type: String,
    filename: String,
    build_path: Option<String>,
    app: tauri::AppHandle,
) -> Result<String, String> {
    use std::path::PathBuf;
    use sha1::{Sha1, Digest};
    use std::io::Read;

    let instance_dir = if let Some(custom_path) = build_path {
        PathBuf::from(custom_path).join(&instance_name)
    } else {
        let app_data_dir = app.path().app_data_dir()
            .map_err(|e| format!("Failed to get app data dir: {}", e))?;
        app_data_dir.join("instances").join(&instance_id)
    };

    let target_dir = match mod_type.as_str() {
        "mod" => instance_dir.join("mods"),
        "resourcepack" => instance_dir.join("resourcepacks"),
        "shader" | "shaderpack" => instance_dir.join("shaderpacks"),
        _ => instance_dir.join("mods"),
    };

    sanitize_filename(&filename)?;
    let file_path = target_dir.join(&filename);
    if !file_path.exists() {
        return Err(format!("File not found: {:?}", file_path));
    }

    let mut file = std::fs::File::open(&file_path)
        .map_err(|e| format!("Failed to open file: {}", e))?;
    
    let mut hasher = Sha1::new();
    let mut buffer = vec![0; 65536];
    
    loop {
        let n = file.read(&mut buffer)
            .map_err(|e| format!("Failed to read file: {}", e))?;
        if n == 0 { break; }
        hasher.update(&buffer[..n]);
    }

    let hash = hasher.finalize();
    Ok(format!("{:x}", hash))
}

/// Хеширует все файлы в папке модов за один вызов.
/// Возвращает map filename → sha1_hex.
#[tauri::command]
async fn hash_all_mod_files(
    instance_id: String,
    instance_name: String,
    mod_type: String,
    build_path: Option<String>,
    app: tauri::AppHandle,
) -> Result<std::collections::HashMap<String, String>, String> {
    use std::path::PathBuf;
    use sha1::{Sha1, Digest};
    use std::io::Read;

    let instance_dir = if let Some(custom_path) = build_path {
        PathBuf::from(custom_path).join(&instance_name)
    } else {
        let app_data_dir = app.path().app_data_dir()
            .map_err(|e| format!("Failed to get app data dir: {}", e))?;
        app_data_dir.join("instances").join(&instance_id)
    };

    let target_dir = match mod_type.as_str() {
        "mod" => instance_dir.join("mods"),
        "resourcepack" => instance_dir.join("resourcepacks"),
        "shader" | "shaderpack" => instance_dir.join("shaderpacks"),
        _ => instance_dir.join("mods"),
    };

    if !target_dir.exists() {
        return Ok(std::collections::HashMap::new());
    }

    let mut result = std::collections::HashMap::new();

    let entries = std::fs::read_dir(&target_dir)
        .map_err(|e| format!("Failed to read dir: {}", e))?;

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() { continue; }
        let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("");
        if ext != "jar" && ext != "zip" { continue; }

        let filename = match path.file_name().and_then(|n| n.to_str()) {
            Some(n) => n.to_string(),
            None => continue,
        };

        let mut file = match std::fs::File::open(&path) {
            Ok(f) => f,
            Err(_) => continue,
        };

        let mut hasher = Sha1::new();
        let mut buffer = vec![0u8; 65536];
        loop {
            let n = match file.read(&mut buffer) {
                Ok(n) => n,
                Err(_) => break,
            };
            if n == 0 { break; }
            hasher.update(&buffer[..n]);
        }

        let hash = format!("{:x}", hasher.finalize());
        result.insert(filename, hash);
    }

    Ok(result)
}

#[tauri::command]
async fn scan_mods_folder(
    instance_id: String,
    instance_name: String,
    mod_type: String,
    build_path: Option<String>,
    app: tauri::AppHandle,
) -> Result<Vec<String>, String> {
    use std::path::PathBuf;
    println!("📁 Scanning mods folder for instance {}", instance_id);
    let instance_dir = if let Some(custom_path) = build_path {
        PathBuf::from(custom_path).join(&instance_name)
    } else {
        let app_data_dir = app.path().app_data_dir()
            .map_err(|e| format!("Failed to get app data dir: {}", e))?;
        app_data_dir.join("instances").join(&instance_id)
    };
    let target_dir = match mod_type.as_str() {
        "mod" => instance_dir.join("mods"),
        "resourcepack" => instance_dir.join("resourcepacks"),
        "shader" | "shaderpack" => instance_dir.join("shaderpacks"),
        _ => instance_dir.join("mods"),
    };
    if !target_dir.exists() { return Ok(Vec::new()); }
    let mut files = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&target_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file() {
                if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                    // Only include files with .jar, .zip, or .disabled extensions
                    let lower = name.to_lowercase();
                    if lower.ends_with(".jar") || lower.ends_with(".zip") || lower.ends_with(".disabled") {
                        files.push(name.to_string());
                    }
                }
            }
        }
    }
    println!("📂 Scanning directory: {:?}", target_dir);
    println!("  Found {} mod files", files.len());
    Ok(files)
}

// ─── Java Management Commands ────────────────────────────────────────────────

#[tauri::command]
async fn check_java_installations(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let data_dir = app.path().app_data_dir()
        .map_err(|e| format!("Failed to get data dir: {}", e))?;
    let java_dir = data_dir.join("minecraft_files").join("java");
    
    let mut result = serde_json::Map::new();
    
    for version in [8, 17, 21] {
        let java_home = java_dir.join(format!("java-{}", version));
        let java_exe = bundled_java_binary(&java_home);
        
        if java_exe.exists() {
            result.insert(
                format!("java{}", version),
                serde_json::Value::String(java_exe.to_string_lossy().to_string())
            );
        } else {
            result.insert(
                format!("java{}", version),
                serde_json::Value::Null
            );
        }
    }
    
    Ok(serde_json::Value::Object(result))
}

#[tauri::command]
async fn delete_java_version(app: tauri::AppHandle, version: u32) -> Result<String, String> {
    let data_dir = app.path().app_data_dir()
        .map_err(|e| format!("Failed to get data dir: {}", e))?;
    let java_dir = data_dir.join("minecraft_files").join("java");
    let java_home = java_dir.join(format!("java-{}", version));
    
    if !java_home.exists() {
        return Err(format!("Java {} is not installed", version));
    }
    
    std::fs::remove_dir_all(&java_home)
        .map_err(|e| format!("Failed to delete Java {}: {}", version, e))?;
    
    Ok(format!("Java {} successfully deleted", version))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            launch_game,
            cancel_launch,
            reset_launch_cancel,
            get_data_dir,
            add_play_time,
            start_play_session,
            end_play_session,
            get_play_session_time,
            check_process_status,
            fetch_minecraft_news,
            fetch_modrinth_api,
            open_url,
            download_mod,
            delete_mod,
            toggle_mod,
            verify_file_deleted,
            check_mod_exists,
            scan_mods_folder,
            hash_mod_file,
            hash_all_mod_files,
            open_instance_folder,
            open_backups_folder,
            open_folder,
            reveal_file,
            get_mod_file_path,
            check_java_installations,
            delete_java_version,
            get_system_memory,
            tl_login,
            tl_register,
            mrpack::parse_mrpack,
            mrpack::extract_mrpack_overrides
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

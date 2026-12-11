use std::io::Read;
use std::path::PathBuf;
use tauri::Manager;

/// Downloads a .mrpack ZIP file, parses its `modrinth.index.json` manifest,
/// and returns the JSON text to the frontend.
///
/// The .mrpack format (Modrinth modpack) is a ZIP containing:
///   - modrinth.index.json  — manifest with game version, loaders, file list
///   - overrides/           — configs / scripts to copy into the instance
///   - client-overrides/    — client-only overrides
///
/// The frontend then iterates over `files` and calls `download_mod` for each.
#[tauri::command]
pub async fn parse_mrpack(url: String) -> Result<String, String> {
    println!("📦 Downloading .mrpack: {}", url);

    // Use the global HTTP client
    let client = super::get_http_client();

    let bytes = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Failed to download .mrpack: {}", e))?
        .bytes()
        .await
        .map_err(|e| format!("Failed to read .mrpack bytes: {}", e))?;

    println!("  ✅ Downloaded {} bytes", bytes.len());

    // .mrpack is a ZIP file — parse it
    let cursor = std::io::Cursor::new(&bytes);
    let mut archive = zip::ZipArchive::new(cursor)
        .map_err(|e| format!("Failed to open .mrpack as ZIP: {}", e))?;

    // Extract modrinth.index.json
    let mut index_file = archive
        .by_name("modrinth.index.json")
        .map_err(|_| "modrinth.index.json not found in .mrpack".to_string())?;

    let mut index_json = String::new();
    index_file
        .read_to_string(&mut index_json)
        .map_err(|e| format!("Failed to read modrinth.index.json: {}", e))?;

    println!("  ✅ Parsed modrinth.index.json ({} bytes)", index_json.len());

    // Return the raw JSON — the frontend will parse it and download each file
    Ok(index_json)
}

/// Extracts overrides/ and client-overrides/ from a previously cached .mrpack
/// into the instance directory.
/// The .mrpack is downloaded to a temp location first by the frontend,
/// then this command is called to extract overrides.
///
/// Actually, we store the mrpack bytes in a temp file during parsing,
/// so this command reads that temp file and extracts overrides.
#[tauri::command]
pub async fn extract_mrpack_overrides(
    mrpack_path: String,
    instance_id: String,
    instance_name: String,
    build_path: Option<String>,
    app: tauri::AppHandle,
) -> Result<String, String> {
    let instance_dir = get_instance_dir(&instance_id, &instance_name, &build_path, &app)?;

    let mrpack_path = PathBuf::from(&mrpack_path);
    if !mrpack_path.exists() {
        return Err(format!(".mrpack file not found: {:?}", mrpack_path));
    }

    let file = std::fs::File::open(&mrpack_path)
        .map_err(|e| format!("Failed to open .mrpack: {}", e))?;
    let mut archive = zip::ZipArchive::new(file)
        .map_err(|e| format!("Failed to read .mrpack ZIP: {}", e))?;

    let mut extracted_count = 0u32;

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("Failed to read ZIP entry {}: {}", i, e))?;

        let entry_name = entry.name().to_string();

        // Only extract overrides/ and client-overrides/
        let is_override = entry_name.starts_with("overrides/")
            || entry_name.starts_with("client-overrides/");

        if !is_override || entry.is_dir() {
            continue;
        }

        // Compute relative path by stripping the prefix
        // e.g. "overrides/config/foo.toml" -> "config/foo.toml"
        //      "client-overrides/config/bar.toml" -> "config/bar.toml"
        let relative = if entry_name.starts_with("overrides/") {
            entry_name.strip_prefix("overrides/").unwrap_or(&entry_name)
        } else {
            entry_name.strip_prefix("client-overrides/").unwrap_or(&entry_name)
        };

        if relative.is_empty() {
            continue;
        }

        // Zip-slip guard: an entry like "overrides/../../evil.exe" must never
        // escape the instance directory.
        let suspicious = relative.starts_with('/')
            || relative.contains(':')
            || relative.split(['/', '\\']).any(|part| part == "..");
        if suspicious {
            println!("  ⚠️ Skipping suspicious override entry: {}", entry_name);
            continue;
        }

        let out_path = instance_dir.join(relative);

        if let Some(parent) = out_path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create dir {:?}: {}", parent, e))?;
        }

        let mut out_file = std::fs::File::create(&out_path)
            .map_err(|e| format!("Failed to create {:?}: {}", out_path, e))?;
        std::io::copy(&mut entry, &mut out_file)
            .map_err(|e| format!("Failed to extract {:?}: {}", out_path, e))?;

        extracted_count += 1;
    }

    // Clean up the temp mrpack
    let _ = std::fs::remove_file(&mrpack_path);

    Ok(format!("Extracted {} override files", extracted_count))
}

fn get_instance_dir(
    instance_id: &str,
    instance_name: &str,
    build_path: &Option<String>,
    app: &tauri::AppHandle,
) -> Result<PathBuf, String> {
    if let Some(custom_path) = build_path {
        Ok(PathBuf::from(custom_path).join(instance_name))
    } else {
        let app_data_dir = app
            .path()
            .app_data_dir()
            .map_err(|e| format!("Failed to get app data dir: {}", e))?;
        Ok(app_data_dir.join("instances").join(instance_id))
    }
}

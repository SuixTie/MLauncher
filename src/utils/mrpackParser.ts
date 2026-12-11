/**
 * Modrinth .mrpack parser and installer.
 * .mrpack is a ZIP file containing:
 *   - modrinth.index.json  (manifest with game version, loaders, and file list)
 *   - overrides/           (configs, scripts, etc. to copy into instance)
 *   - client-overrides/    (client-specific overrides)
 */

export interface MrpackFile {
  path: string;           // e.g. "mods/sodium-fabric-0.6.5.jar"
  downloads: string[];    // download URLs
  hashes: { sha1?: string; sha512?: string };
  fileSize: number;
  env?: { client?: string; server?: string }; // "required", "optional", "unsupported"
}

export interface MrpackIndex {
  gameVersion: string;
  loaders: string[];
  files: MrpackFile[];
  dependencies?: Record<string, string>; // e.g. { "minecraft": "1.21.1", "fabric-loader": "0.16.10" }
  name?: string;
  versionNumber?: string;
}

/**
 * Fetches the .mrpack download URL for the given project version,
 * then tells Rust to download/parse it and return the manifest JSON.
 */
export async function fetchAndParseMrpack(
  projectId: string,
  versionNumber?: string
): Promise<{ index: MrpackIndex; mrpackUrl: string } | null> {
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const CDN_API = "https://api.modrinth.com/v2";
    let versionUrl = "";

    // Resolve the version's primary file URL.
    // Proxy first (direct fetch can hang in the Tauri WebView), direct fetch
    // only as a fallback for browser dev mode.
    const pickVersionUrl = (versions: any[]): string => {
      if (!versions || versions.length === 0) return "";
      const targetVersion = versionNumber
        ? versions.find((v: any) => v.version_number === versionNumber)
        : versions[0];
      const primaryFile = targetVersion?.files?.find((f: any) => f.primary)
        ?? targetVersion?.files?.[0];
      return primaryFile?.url ?? "";
    };

    try {
      const jsonStr = await invoke<string>('fetch_modrinth_api', {
        url: `${CDN_API}/project/${projectId}/version`,
      });
      versionUrl = pickVersionUrl(JSON.parse(jsonStr));
    } catch (err) {
      console.warn('Proxy version fetch failed, trying direct fetch:', err);
    }

    if (!versionUrl) {
      try {
        const res = await fetch(`${CDN_API}/project/${projectId}/version`, {
          headers: { 'User-Agent': 'MLauncher/1.0 (modrinth; mrpack)' },
        });
        if (res.ok) {
          versionUrl = pickVersionUrl(await res.json());
        }
      } catch (err) {
        console.warn('Direct version fetch failed:', err);
      }
    }

    if (!versionUrl) {
      console.error('No .mrpack download URL found');
      return null;
    }

    // Download and parse the .mrpack via Rust backend
    const indexJson: string = await invoke('parse_mrpack', { url: versionUrl });
    const index: MrpackIndex = JSON.parse(indexJson);
    return { index, mrpackUrl: versionUrl };
  } catch (err) {
    console.error('Failed to parse .mrpack:', err);
    return null;
  }
}

/**
 * Installs all files from an .mrpack manifest into the given instance:
 * - Downloads each mod/resourcepack/shader file into the correct subfolder
 * - For overrides, uses the Rust extract_mrpack_overrides command
 */
export async function installMrpackFiles(
  index: MrpackIndex,
  instanceId: string,
  instanceName: string,
  buildPath: string | null | undefined,
  gameDir: string | null,
  mrpackUrl: string,
  onProgress?: (current: number, total: number, file: string) => void
): Promise<{ success: number; failed: number; errors: string[] }> {
  const { invoke } = await import('@tauri-apps/api/core');
  const errors: string[] = [];
  let success = 0;
  let failed = 0;

  const totalFiles = index.files.length;

  // First, download the .mrpack to a temp location for overrides extraction
  let mrpackTempPath = '';
  try {
    mrpackTempPath = await invoke('download_mod', {
      url: mrpackUrl,
      instanceId: instanceId.toString(),
      instanceName: instanceName,
      modType: 'modpack',
      filename: `__mrpack_temp_${instanceId}.mrpack`,
      buildPath: buildPath || gameDir || null,
    });
  } catch (err) {
    console.warn('Could not cache .mrpack for overrides extraction:', err);
  }

  // Download each file from the manifest
  for (let i = 0; i < totalFiles; i++) {
    const file = index.files[i];
    const downloadUrl = file.downloads[0];
    if (!downloadUrl) {
      errors.push(`${file.path}: no download URL`);
      failed++;
      continue;
    }

    onProgress?.(i, totalFiles, file.path);

    // Determine mod type from path prefix
    const pathLower = file.path.toLowerCase();
    let modType: string;

    if (pathLower.startsWith('mods/') || pathLower.startsWith('mod/')) {
      modType = 'mod';
    } else if (pathLower.startsWith('resourcepacks/') || pathLower.startsWith('resourcepack/')) {
      modType = 'resourcepack';
    } else if (pathLower.startsWith('shaderpacks/') || pathLower.startsWith('shaderpack/')) {
      modType = 'shader';
    } else {
      // Configs, scripts, etc. — skip; overrides are handled separately
      continue;
    }

    // Extract just the filename from the path (e.g. "mods/sodium.jar" -> "sodium.jar")
    const filename = file.path.split('/').pop() || file.path;

    try {
      await invoke('download_mod', {
        url: downloadUrl,
        instanceId: instanceId.toString(),
        instanceName: instanceName,
        modType,
        filename,
        buildPath: buildPath || gameDir || null,
      });
      success++;
    } catch (err) {
      errors.push(`${file.path}: ${err}`);
      failed++;
    }
  }

  // Extract overrides/ and client-overrides/ into the instance
  if (mrpackTempPath) {
    try {
      await invoke('extract_mrpack_overrides', {
        mrpackPath: mrpackTempPath,
        instanceId: instanceId.toString(),
        instanceName: instanceName,
        buildPath: buildPath || gameDir || null,
      });
    } catch (err) {
      console.warn('Failed to extract overrides:', err);
    }
  }

  return { success, failed, errors };
}

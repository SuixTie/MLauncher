// Утилита для поиска модов в Modrinth по имени файла

// Функция для поиска совместимой версии мода
export function findCompatibleVersion(
  versions: any[], 
  instanceLoader?: string, 
  instanceVersion?: string,
  projectType: string = 'mod'
): any | null {
  if (!versions || versions.length === 0) return null;
  
  // Если нет информации об инстансе, берем первую версию
  if (!instanceLoader || !instanceVersion) {
    console.warn('⚠️ No instance info provided, using latest version');
    return versions[0];
  }
  
  console.log(`🔍 Finding compatible version for ${instanceLoader} ${instanceVersion} (type: ${projectType})`);
  console.log(`📋 Total versions available: ${versions.length}`);
  console.log(`🎮 Instance details: loader="${instanceLoader}", version="${instanceVersion}"`);
  
  // Показываем первые несколько версий для отладки
  console.log('📄 First few versions:', versions.slice(0, 3).map(v => ({
    version: v.version_number,
    loaders: v.loaders,
    game_versions: v.game_versions,
    date: v.date_published
  })));
  
  // Для шейдеров и ресурспаков используем более мягкую проверку совместимости
  const isShaderOrResourcepack = projectType === 'shader' || projectType === 'resourcepack';
  
  // Фильтруем совместимые версии с улучшенной логикой
  const compatible = versions.filter((v: any) => {
    const loaders: string[] = (v.loaders ?? []).map((l: string) => l.toLowerCase());
    const gameVers: string[] = v.game_versions ?? [];
    
    console.log(`  🔍 Checking version ${v.version_number}: loaders=[${loaders.join(', ')}], game_versions=[${gameVers.join(', ')}]`);
    
    // Для шейдеров и ресурспаков: если нет информации о loader'ах, считаем совместимым
    if (isShaderOrResourcepack && loaders.length === 0) {
      console.log(`    ✅ Shader/Resourcepack with no loader info - assuming compatible`);
      // Проверяем только версию игры
      if (gameVers.length === 0) {
        console.log(`    ✅ No game version info - assuming compatible`);
        return true;
      }
    } else {
      // Проверяем loader - строгое соответствие только для модов
      if (instanceLoader && !isShaderOrResourcepack && !loaders.includes(instanceLoader.toLowerCase())) {
        console.log(`    ❌ Loader mismatch: need ${instanceLoader.toLowerCase()}, got [${loaders.join(', ')}]`);
        return false;
      }
    }
    
    // Проверяем версию MC с улучшенной логикой
    if (instanceVersion) {
      // Если нет информации о версиях игры для шейдеров/ресурспаков, считаем совместимым
      if (isShaderOrResourcepack && gameVers.length === 0) {
        console.log(`    ✅ Shader/Resourcepack with no game version info - assuming compatible`);
        return true;
      }
      
      const exactMatch = gameVers.includes(instanceVersion);
      if (exactMatch) {
        console.log(`    ✅ Exact version match: ${instanceVersion}`);
        return true;
      }
      
      // Проверяем совместимость по major.minor версии
      const [major, minor, patch] = instanceVersion.split(".");
      const majorMinor = `${major}.${minor}`;
      
      // Ищем версии которые начинаются с той же major.minor
      const partialMatches = gameVers.filter((gv: string) => {
        const [gMajor, gMinor] = gv.split(".");
        return gMajor === major && gMinor === minor;
      });
      
      if (partialMatches.length > 0) {
        console.log(`    ✅ Partial version match: ${instanceVersion} compatible with [${partialMatches.join(', ')}]`);
        return true;
      }
      
      // Проверяем диапазоны версий (например, 1.21+ означает 1.21.0 и выше)
      const rangeMatches = gameVers.some((gv: string) => {
        if (gv.endsWith('+')) {
          const baseVersion = gv.slice(0, -1);
          return compareVersions(instanceVersion, baseVersion) >= 0;
        }
        return false;
      });
      
      if (rangeMatches) {
        console.log(`    ✅ Range version match found`);
        return true;
      }
      
      // Проверяем диапазоны вида "1.21.9-1.21.11"
      const hasCompatibleRange = gameVers.some((gv: string) => {
        if (gv.includes('-')) {
          const [minVer, maxVer] = gv.split('-');
          const minCompare = compareVersions(instanceVersion, minVer);
          const maxCompare = compareVersions(instanceVersion, maxVer);
          return minCompare >= 0 && maxCompare <= 0;
        }
        return false;
      });
      
      if (hasCompatibleRange) {
        console.log(`    ✅ Version range compatibility found`);
        return true;
      }
      
      console.log(`    ❌ Version mismatch: need ${instanceVersion}, got [${gameVers.join(', ')}]`);
      return false;
    }
    
    return true;
  });
  
  if (compatible.length === 0) {
    console.warn(`⚠️ No compatible versions found for ${instanceLoader} ${instanceVersion}`);
    console.warn('   Available loaders:', Array.from(new Set(versions.flatMap(v => v.loaders ?? []))).join(', '));
    console.warn('   Available game versions:', Array.from(new Set(versions.flatMap(v => v.game_versions ?? []))).join(', '));
    return null;
  }
  
  console.log(`📋 Found ${compatible.length} compatible versions`);
  
  // Сортируем совместимые версии по приоритету
  // Sort compatible versions: prefer those where version_number contains the exact MC version
  // This avoids picking "1.5.4+1.20.4" when "1.2.7+1.20.2" exists — the latter is purpose-built
  // for the target MC version and less likely to have compatibility issues.
  compatible.sort((a: any, b: any) => {
    const aHasMcInName = (a.version_number ?? '').includes(instanceVersion) ? 1 : 0;
    const bHasMcInName = (b.version_number ?? '').includes(instanceVersion) ? 1 : 0;
    if (aHasMcInName !== bHasMcInName) return bHasMcInName - aHasMcInName;
    // Otherwise prefer newer (first in list = newest from Modrinth)
    return 0;
  });

  const scored = compatible.map((v: any) => {
    const loaders: string[] = (v.loaders ?? []).map((l: string) => l.toLowerCase());
    const gameVers: string[] = v.game_versions ?? [];
    
    let score = 0;
    
    // Бонус за точное совпадение loader
    if (instanceLoader && loaders.includes(instanceLoader.toLowerCase())) {
      score += 10;
    }
    
    // ПРИОРИТЕТ: Точное совпадение версии игры должно быть самым важным
    if (instanceVersion && gameVers.includes(instanceVersion)) {
      score += 1000; // Максимальный приоритет для точного совпадения
      console.log(`    🎯 EXACT VERSION MATCH: ${instanceVersion} - score +1000`);
    } else if (instanceVersion) {
      // Меньший бонус за частичное совпадение версии (major.minor совпадает)
      const [major, minor] = instanceVersion.split(".");
      const hasPartialMatch = gameVers.some((gv: string) => {
        const [gMajor, gMinor] = gv.split(".");
        return gMajor === major && gMinor === minor;
      });
      if (hasPartialMatch) {
        score += 50; // Средний приоритет для частичного совпадения
        console.log(`    ✅ Partial version match: ${instanceVersion} - score +50`);
      }
    }

    // ШТРАФ: если version_number содержит явную MC-версию, отличную от нужной,
    // это сигнал что мод "purpose-built" для другой версии MC.
    // Например "4.3.1+1.20.4" при нужной 1.20.2 — штраф -2000 (перекрывает любой бонус).
    if (instanceVersion) {
      const versionNumStr: string = v.version_number ?? '';
      // Ищем все паттерны вида +X.Y.Z или -X.Y.Z или _X.Y.Z в version_number
      const mcVersionInName = versionNumStr.match(/[+\-_](\d+\.\d+(?:\.\d+)?)/g);
      if (mcVersionInName) {
        for (const match of mcVersionInName) {
          const embeddedMcVer = match.slice(1); // убираем разделитель
          // Если embedded версия явно отличается от нужной (не просто major.minor совпадение)
          const [eMajor, eMinor, ePatch] = embeddedMcVer.split('.');
          const [iMajor, iMinor, iPatch] = instanceVersion.split('.');
          const sameMajorMinor = eMajor === iMajor && eMinor === iMinor;
          const exactMatch = embeddedMcVer === instanceVersion;
          if (!sameMajorMinor) {
            // Совсем другая major.minor — большой штраф
            score -= 2000;
            console.log(`    ⛔ version_number "${versionNumStr}" contains MC ${embeddedMcVer} ≠ ${instanceVersion} - score -2000`);
          } else if (!exactMatch && ePatch !== undefined && iPatch !== undefined && ePatch !== iPatch) {
            // Тот же major.minor но другой patch (например 1.20.4 vs 1.20.2) — средний штраф
            score -= 500;
            console.log(`    ⚠️ version_number "${versionNumStr}" contains MC ${embeddedMcVer} (patch differs from ${instanceVersion}) - score -500`);
          } else if (exactMatch) {
            // version_number явно содержит нужную версию — бонус "purpose-built"
            score += 200;
            console.log(`    🎯 version_number "${versionNumStr}" is purpose-built for ${instanceVersion} - score +200`);
          }
        }
      }
    }
    
    // Бонус за новизну (но только если нет точного совпадения версии)
    const hasExactVersionMatch = instanceVersion && gameVers.includes(instanceVersion);
    if (!hasExactVersionMatch) {
      const publishDate = new Date(v.date_published).getTime();
      const dateScore = Math.floor(publishDate / 1000000000000); // Сильно уменьшили влияние даты
      score += dateScore;
      console.log(`    📅 Date bonus: ${dateScore} (only for non-exact matches)`);
    }
    
    console.log(`    📊 Total score for ${v.version_number}: ${score}`);
    
    return { version: v, score };
  });
  
  // Сортируем по убыванию score
  scored.sort((a, b) => b.score - a.score);
  
  const best = scored[0].version;
  console.log(`✅ Selected compatible version: ${best.version_number} (score: ${scored[0].score}) for ${instanceLoader} ${instanceVersion}`);
  
  return best;
}

// Вспомогательная функция для сравнения версий
function compareVersions(version1: string, version2: string): number {
  const v1Parts = version1.split('.').map(Number);
  const v2Parts = version2.split('.').map(Number);
  
  const maxLength = Math.max(v1Parts.length, v2Parts.length);
  
  for (let i = 0; i < maxLength; i++) {
    const v1Part = v1Parts[i] || 0;
    const v2Part = v2Parts[i] || 0;
    
    if (v1Part > v2Part) return 1;
    if (v1Part < v2Part) return -1;
  }
  
  return 0;
}

/**
 * Strips MC version suffix (e.g. "+mc1.21.1") from a version string and returns
 * the clean mod version number. Examples:
 *   "0.8.12+mc1.21.1" → "0.8.12"
 *   "0.8.12"          → "0.8.12"
 *   "2.7.21+1.21.1"   → "2.7.21"
 * Returns empty string if input is empty.
 */
export function stripMcVersionSuffix(versionStr: string): string {
  if (!versionStr) return '';
  // Strip everything after + that looks like +mcX.Y.Z or +X.Y.Z
  const stripped = versionStr.replace(/\+mc[\d.]+\s*$/i, '').replace(/\+[\d.]+\s*$/, '');
  return stripped;
}

/**
 * Compares two version strings and returns true if `latestVer` is newer than `installedVer`.
 * First strips MC version suffixes (e.g. "+mc1.21.1") so that:
 *   - "0.8.12+mc1.21.1" vs "0.8.12"     → false (same mod version)
 *   - "0.8.12"          vs "0.9.0"       → true  (update available)
 *   - "2.7.21"          vs "2.7.21+mc1.21.1" → false (same mod version)
 *   - "0.6.13"          vs "0.6.13+mc1.21.4" → false (same mod version)
 */
export function isVersionNewer(installedVer: string, latestVer: string): boolean {
  const cleanInstalled = stripMcVersionSuffix(installedVer);
  const cleanLatest = stripMcVersionSuffix(latestVer);

  if (!cleanInstalled || !cleanLatest) return false;
  if (cleanInstalled === cleanLatest) return false;

  // Compare using semver parts
  const installedParts = cleanInstalled.split('.').map(Number);
  const latestParts = cleanLatest.split('.').map(Number);

  const maxLen = Math.max(installedParts.length, latestParts.length);
  for (let i = 0; i < maxLen; i++) {
    const a = i < installedParts.length ? installedParts[i] : 0;
    const b = i < latestParts.length ? latestParts[i] : 0;
    if (b > a) return true;
    if (b < a) return false;
  }

  return false;
}

/**
 * Генерирует варианты поисковых запросов из слипшегося имени.
 * Для "createbigcannons" вернёт: ["create big cannons", "create bigcannons", "createbig cannons"]
 */
// Общие слова в названиях модов для разбивки слипшихся имён
const MOD_WORDS = [
  // Longer/specific words first to avoid greedy mis-splits
  'createbigcannons','bigcannons',
  'justenoughitems','justenough',
  'xaerosminimap','xaerosworld',
  'journeymap','voxelmap',
  'ferritecore','starlight','lithium','phosphor',
  'mixinextras','architectury','embeddium','rubidium',
  'patchouli','waystones','botania','thermal',
  'energistics','mekanism','thaumcraft',
  'immersive','engineering',
  'functional','cosmetic','accessories',
  'construct','twilight','sorcery','nouveau',
  'minimap','culling','storage','drawers','inventory',
  'resources','breeding','enchant','physics','config',
  'refined','applied','tinkers','biomes','plenty',
  'forest','blood','magic','astral','carpet','replay',
  'create','cannons','sodium','fabric','forge','quilt',
  'cloth','curios','geckolib','kotlin','oculus','entity',
  'ponder','armor','tools','world','mouse','tweaks','menu',
  'jade','just','enough','items','desc','item','lite',
  'corps','curious','compat','jeed','neo','mod','map',
  'big','ars','api','iris',
];

function generateSearchVariants(baseName: string): string[] {
  const results = new Set<string>();
  const lower = baseName.toLowerCase();

  // Если уже есть разделители — просто заменяем на пробелы
  if (/[-_\s]/.test(baseName)) {
    results.add(baseName.replace(/[-_]/g, ' ').toLowerCase());
    return [...results];
  }

  // Жадный словарный разбор: ищем известные слова в строке
  function wordSplit(s: string, depth = 0): string[][] {
    if (s.length === 0) return [[]];
    if (depth > 8) return []; // increased from 5
    const found: string[][] = [];
    for (const word of MOD_WORDS) {
      if (s.startsWith(word)) {
        const rest = wordSplit(s.slice(word.length), depth + 1);
        for (const r of rest) found.push([word, ...r]);
      }
    }
    // If no known word matched, allow consuming one character as-is (handles unknown suffixes)
    if (found.length === 0 && s.length > 0 && depth > 0) {
      // Try to consume the rest as a single unknown token
      found.push([s]);
    }
    return found;
  }

  const splits = wordSplit(lower);
  for (const parts of splits) {
    if (parts.length >= 2) results.add(parts.join(' '));
  }

  // Fallback: разбиваем на 2-3 части перебором (ограниченно)
  if (results.size === 0 && lower.length >= 8 && /^[a-z]+$/.test(lower)) {
    for (let i = 4; i <= lower.length - 4; i++) {
      results.add(`${lower.slice(0, i)} ${lower.slice(i)}`);
      if (results.size >= 8) break;
    }
  }

  return [...results].slice(0, 15);
}

function calculateMatchScore(filename: string, title: string, slug: string, searchName: string): number {
  const filenameLower = filename.toLowerCase().replace(/[^a-z0-9]/g, '');
  const titleLower = title.toLowerCase().replace(/[^a-z0-9]/g, '');
  const slugLower = slug.toLowerCase().replace(/[^a-z0-9]/g, '');
  const searchLower = searchName.toLowerCase().replace(/[^a-z0-9]/g, '');

  let score = 0;

  // Slug совпадает с именем файла — самый надёжный сигнал
  if (filenameLower.startsWith(slugLower) || slugLower === filenameLower) {
    score += 900;
  }

  // Slug без разделителей совпадает с началом имени файла (create-big-cannons → createbigcannons)
  if (slugLower === searchLower || filenameLower.startsWith(slugLower)) {
    score += 850;
  }

  // Точное совпадение title или slug с поисковым запросом
  if (titleLower === searchLower || slugLower === searchLower) {
    score += 1000;
  }

  // Название содержит поисковый запрос
  if (titleLower.includes(searchLower)) score += 500;

  // Поисковый запрос содержит название
  if (searchLower.includes(titleLower)) score += 400;

  // Имя файла содержит название или slug
  if (filenameLower.includes(titleLower) || filenameLower.includes(slugLower)) score += 300;

  // Специальная проверка для коротких названий (sodium, iris, etc.)
  if (titleLower.length <= 6 && searchLower.includes(titleLower)) score += 800;

  // Проверка по словам
  const titleWords = title.toLowerCase().split(/[\s\-_]+/).filter(w => w.length >= 2);
  const searchWords = searchName.toLowerCase().split(/[\s\-_]+/).filter(w => w.length >= 2);

  let matchedWords = 0;
  for (const searchWord of searchWords) {
    for (const titleWord of titleWords) {
      if (titleWord === searchWord) { matchedWords += 1.0; break; }
      else if (titleWord.includes(searchWord) || searchWord.includes(titleWord)) { matchedWords += 0.7; break; }
    }
  }

  if (searchWords.length > 0) {
    score += Math.round((matchedWords / searchWords.length) * 100);
    if (matchedWords >= searchWords.length * 0.8) score += 50;
  }

  return Math.round(score);
}

const CDN_API = "https://api.modrinth.com/v2";

/**
 * Выполняет GET запрос к Modrinth API через Rust-прокси (надежно работает в Tauri WebView).
 * Если proxy недоступен, пробует прямой fetch (для разработки в браузере).
 */
async function proxyFetch<T = any>(path: string): Promise<T | null> {
  const fullUrl = path.startsWith('http') ? path : `${CDN_API}${path}`;
  // Go straight to Tauri proxy (direct fetch never works in Tauri WebView)
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const jsonStr = await invoke<string>('fetch_modrinth_api', { url: fullUrl });
      if (!jsonStr) {
        console.warn(`proxyFetch attempt ${attempt}/3: empty response`);
        if (attempt < 3) await new Promise(r => setTimeout(r, attempt * 2000));
        continue;
      }
      return JSON.parse(jsonStr) as T;
    } catch (err) {
      console.warn(`proxyFetch attempt ${attempt}/3 failed for ${fullUrl}:`, err);
      if (attempt < 3) await new Promise(r => setTimeout(r, attempt * 2000));
    }
  }
  return null;
}

export interface FileContext {
  instanceId: string;
  instanceName: string;
  modType: string;
  buildPath?: string | null;
  invoke: any;
}

/**
 * Вычисляет SHA1 хеш файла через Web Crypto API.
 * Читает файл через Tauri plugin-fs.
 */
async function computeFileSha1(
  instanceId: string,
  instanceName: string,
  modType: string,
  filename: string,
  buildPath: string | null | undefined,
  invoke: any
): Promise<string | null> {
  try {
    // Сначала пробуем Rust команду (быстрее)
    const hash: string = await invoke('hash_mod_file', {
      instanceId,
      instanceName,
      modType,
      filename,
      buildPath: buildPath ?? null,
    });
    return hash;
  } catch {
    // Fallback: читаем файл через plugin-fs и считаем SHA1 в JS
    try {
      const { readFile } = await import('@tauri-apps/plugin-fs');
      const filePath = await invoke('get_mod_file_path', {
        instanceId,
        instanceName,
        modType,
        filename,
        buildPath: buildPath ?? null,
      });
      const bytes = await readFile(filePath);
      const hashBuffer = await crypto.subtle.digest('SHA-1', bytes);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    } catch {
      return null;
    }
  }
}

export async function searchModByFilename(
  filename: string,
  projectType: string = 'mod',
  fileContext?: FileContext
): Promise<any | null> {
  try {
    console.log('🔍 Searching for mod by filename:', filename);

    // ── 1. Hash lookup (самый точный способ) ────────────────────────────────
    if (fileContext) {
      try {
        const hash = await computeFileSha1(
          fileContext.instanceId,
          fileContext.instanceName,
          fileContext.modType,
          filename,
          fileContext.buildPath,
          fileContext.invoke
        );

        if (hash) {
          console.log(`🔑 SHA1 hash for ${filename}: ${hash}`);

          const versionData = await proxyFetch<any>(
            `https://api.modrinth.com/v2/version_file/${hash}?algorithm=sha1`
          );

          if (versionData) {
            const projectId = versionData.project_id;
            if (projectId) {
              const p = await proxyFetch<any>(
                `https://api.modrinth.com/v2/project/${projectId}`
              );
              if (p) {
                console.log(`✅ Hash lookup hit: "${p.title}" (${hash})`);
                return formatProject(p);
              }
            }
          }
        }
      } catch (hashErr) {
        console.warn(`⚠️ Hash lookup failed for ${filename}:`, hashErr);
      }
    }

    // Извлекаем базовое имя из filename - более аккуратная очистка
    let baseName = filename.replace(/\.(jar|zip)$/i, '');
    
    // Сохраняем оригинальное имя для дополнительных попыток
    const originalName = baseName;
    
    // Убираем версии и loader-ы поэтапно, сохраняя промежуточные варианты
    const cleaningSteps = [
      // Шаг 1: убираем loader + версия MC (самое специфичное)
      baseName.replace(/[\s\-_](neoforge|fabric|forge|quilt)[\s\-_][\d.]+[\s\-_]mc[\d.]+.*/i, ''),
      // Шаг 2: убираем mc + версия
      baseName.replace(/[\s\-_](mc|minecraft)[\s.\-_]?[\d.]+.*/i, ''),
      // Шаг 3: убираем loader + версия
      baseName.replace(/[\s\-_](neoforge|fabric|forge|quilt)[\s\-_][\d.]+.*/i, ''),
      // Шаг 4: убираем только loader
      baseName.replace(/[\s\-_](neoforge|fabric|forge|quilt)[\s\-_].*/i, ''),
      // Шаг 5: убираем версию вида v1.2.3
      baseName.replace(/[\s\-_]v?[\d]+\.[\d.]+.*/i, ''),
      // Шаг 6: убираем всё после +
      baseName.replace(/\+.*/i, ''),
    ];
    
    // Берем самый короткий результат (но не пустой)
    baseName = cleaningSteps
      .map(s => s.trim())
      .filter(s => s.length >= 2)
      .sort((a, b) => a.length - b.length)[0] || originalName;

    console.log(`🔧 Extracted base name: "${baseName}" from "${filename}"`);

    const baseSlug = baseName.toLowerCase();

    // Slug-кандидаты для прямого запроса
    // Включаем словарные разбивки как slug кандидаты (create big cannons → create-big-cannons)
    const wordSplitSlugs = /^[a-z]+$/i.test(baseName)
      ? generateSearchVariants(baseName).map(v => v.replace(/\s+/g, '-'))
      : [];

    const slugCandidates = [
      baseSlug,
      baseSlug.replace(/_/g, '-'),
      baseName.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase(),
      baseSlug.replace(/([a-z])(\d)/g, '$1-$2'),
      // Also try slug derived directly from original filename (strip everything after first digit group)
      originalName.replace(/[-_][\d].*$/, '').toLowerCase(),
      originalName.replace(/[-_][\d].*$/, '').toLowerCase().replace(/_/g, '-'),
      ...wordSplitSlugs,
    ].filter((v, i, a) => v.length >= 2 && a.indexOf(v) === i);

    // Пробуем прямой запрос по slug (через Rust-прокси для избежания TLS ошибок)
    for (const slug of slugCandidates) {
      try {
        const p = await proxyFetch<any>(`/project/${encodeURIComponent(slug)}`);
        if (p && (p.project_type === projectType || !p.project_type)) {
          console.log(`✅ Direct slug hit: "${p.title}" (slug: ${slug})`);
          return formatProject(p);
        }
      } catch { /* ignore */ }
    }

    // Варианты поискового запроса — включая разбивку слипшихся слов
    const withSpaces = baseName.replace(/[-_]/g, ' ');
    const withCamel = baseName.replace(/([a-z])([A-Z])/g, '$1 $2');
    const withCamelSpaces = withCamel.replace(/[-_]/g, ' ');

    // Also derive a search name from the original filename before version stripping
    // e.g. "createbigcannons-5.11.2-mc.1.21.1" → "createbigcannons" → already in baseName
    // but "create-big-cannons-5.11.2+1.21.1" → "create big cannons" from original
    const fromOriginal = originalName.replace(/[-_][\d].*$/, '').replace(/[-_]/g, ' ').trim();

    // Разбиваем слипшееся слово если нет разделителей
    const compoundVariants = /^[a-z]+$/i.test(baseName) ? generateSearchVariants(baseName) : [];

    const searchVariants = [
      baseName,
      withSpaces,
      withCamel,
      withCamelSpaces,
      fromOriginal,
      ...compoundVariants,
    ].filter((v, i, a) => v.length >= 2 && a.indexOf(v) === i);

    console.log('🔍 Searching variants:', searchVariants);

    let bestMatch: any = null;
    let bestScore = 0;

    for (const searchName of searchVariants) {
      const data = await proxyFetch<any>(
        `/search?query=${encodeURIComponent(searchName)}&limit=10&facets=${encodeURIComponent(JSON.stringify([["project_type:" + projectType]]))}`
      );
      if (!data || !data.hits) continue;
      for (const hit of (data.hits ?? [])) {
        const score = calculateMatchScore(filename, hit.title, hit.slug ?? '', searchName);
        console.log(`  📊 "${hit.title}" (slug: ${hit.slug}) → score=${score}`);
        if (score > bestScore) {
          bestScore = score;
          bestMatch = {
            id: hit.project_id || hit.slug,
            name: hit.title,
            desc: hit.description || '',
            iconUrl: hit.icon_url,
            loaders: hit.display_categories || hit.loaders || [],
            ver: hit.latest_version || '',
            dl: hit.downloads ? formatCount(hit.downloads) : '',
            r: hit.follows ? formatCount(hit.follows) : '',
          };
        }
      }

      // Нашли хороший матч — не нужно перебирать все варианты.
      // Используем высокий порог (1800) чтобы compound-варианты ('create big cannons')
      // всегда проверялись даже если простой запрос ('createbigcannons') уже нашёл что-то.
      if (bestScore >= 1800) break;
    }

    // Повышаем порог для более точных совпадений
    if (bestMatch && bestScore >= 100) {
      console.log(`✅ Found: "${bestMatch.name}" (score=${bestScore}) for ${filename}`);
      return bestMatch;
    }

    // Если не нашли с высоким порогом, но есть средний результат - логируем для отладки
    if (bestMatch && bestScore >= 50) {
      console.warn(`⚠️ Low confidence match: "${bestMatch.name}" (score=${bestScore}) for ${filename} - skipping`);
    }

    console.log('⚠️ No match found for:', filename, `(best score: ${bestScore})`);
    return null;
  } catch (err) {
    console.error('Failed to search Modrinth:', err);
    return null;
  }
}

function formatProject(p: any): any {
  return {
    id: p.id,
    name: p.title,
    desc: p.description || '',
    iconUrl: p.icon_url,
    loaders: p.loaders || [],
    ver: p.latest_version || '',
    dl: p.downloads ? formatCount(p.downloads) : '',
    r: p.followers ? formatCount(p.followers) : '',
  };
}

function formatCount(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(0) + 'k';
  return String(n);
}

export async function syncModsFromFolder(
  instanceId: string,
  instanceName: string,
  buildPath: string,
  invoke: any,
  instanceLoader?: string,
  instanceVersion?: string
): Promise<any[]> {
  const allFilesToAdd: any[] = [];
  
  try {
    // Сканируем все типы файлов
    const modTypes: Array<{type: string, projectType: string}> = [
      { type: 'mod', projectType: 'mod' },
      { type: 'resourcepack', projectType: 'resourcepack' },
      { type: 'shader', projectType: 'shader' }
    ];
    
    for (const { type: modType, projectType } of modTypes) {
      const filesInFolder: string[] = await invoke('scan_mods_folder', {
        instanceId: instanceId,
        instanceName: instanceName,
        modType: modType,
        buildPath: buildPath
      });
      
      if (filesInFolder.length > 0) {
        console.log(`📁 Found ${filesInFolder.length} ${modType} files`);
        
        for (const filename of filesInFolder) {
          // Пытаемся найти в Modrinth с правильным типом проекта
          const fileContext: FileContext = {
            instanceId,
            instanceName,
            modType,
            buildPath: buildPath || null,
            invoke,
          };
          const matchedMod = await searchModByFilename(filename, projectType, fileContext);
          
          if (matchedMod) {
            console.log('✅ Matched:', matchedMod.name);
            
            // Если есть информация об инстансе, проверяем совместимость версии
            let compatibleVersionNumber = matchedMod.ver;
            if (instanceLoader && instanceVersion && matchedMod.id) {
              try {
                // Получаем список версий мода через Rust-прокси
                const versions = await proxyFetch<any[]>(`/project/${matchedMod.id}/version`);
                if (versions) {
                  
                  // Ищем совместимую версию с улучшенной логикой
                  const compatibleVersion = findCompatibleVersion(versions, instanceLoader, instanceVersion, projectType);
                  
                  if (compatibleVersion) {
                    compatibleVersionNumber = compatibleVersion.version_number;
                    console.log(`🔄 Using compatible version ${compatibleVersionNumber} instead of ${matchedMod.ver} for ${matchedMod.name}`);
                  } else {
                    console.warn(`⚠️ No compatible version found for ${matchedMod.name} (${instanceLoader} ${instanceVersion})`);
                    // Все равно добавляем, но с предупреждением
                  }
                }
              } catch (err) {
                console.error('Failed to check version compatibility:', err);
                // Используем оригинальную версию
              }
            }
            
            allFilesToAdd.push({
              id: matchedMod.id,
              name: matchedMod.name,
              loader: matchedMod.loaders?.[0] ?? 'unknown',
              iconUrl: matchedMod.iconUrl,
              desc: matchedMod.desc,
              ver: compatibleVersionNumber,
              filename: filename,
              type: modType
            });
          } else {
            console.log('⚠️ No match for:', filename);
            allFilesToAdd.push({
              id: `file_${modType}_${filename}`,
              name: filename.replace(/\.(jar|zip)$/, '').replace(/[-_]/g, ' '),
              loader: 'unknown',
              filename: filename,
              type: modType,
              desc: 'Manually added file'
            });
          }
        }
      }
    }
  } catch (err) {
    console.error('Failed to sync mods:', err);
  }
  
  return allFilesToAdd;
}

// ─── Auto-update incompatible mods before launch ────────────────────────────

export interface ModUpdateResult {
  filename: string;
  modName: string;
  status: 'updated' | 'skipped' | 'not_found' | 'no_compatible_version';
  oldFilename?: string;
  newFilename?: string;
  error?: string;
}

/**
 * Scans the mods folder, detects mods incompatible with the instance's
 * MC version + loader, downloads compatible versions, and removes the old files.
 * Called automatically before launching the game.
 */
export async function autoUpdateIncompatibleMods(
  instanceId: string,
  instanceName: string,
  buildPath: string | null | undefined,
  instanceLoader: string,
  instanceVersion: string,
  invoke: any,
  onProgress?: (msg: string) => void,
  trackedFilenames?: Set<string>
): Promise<ModUpdateResult[]> {
  const results: ModUpdateResult[] = [];

  const log = (msg: string) => {
    console.log(`[AutoUpdate] ${msg}`);
    onProgress?.(msg);
  };

  log(`Checking mod compatibility for ${instanceLoader} ${instanceVersion}…`);

  let files: string[] = [];
  try {
    files = await invoke('scan_mods_folder', {
      instanceId,
      instanceName,
      modType: 'mod',
      buildPath: buildPath || null,
    });
  } catch (err) {
    log(`Failed to scan mods folder: ${err}`);
    return results;
  }

  if (files.length === 0) {
    log('No mods found, skipping compatibility check.');
    return results;
  }

  log(`Found ${files.length} mod(s), checking compatibility…`);

  for (const filename of files) {
    log(`  Checking: ${filename}`);

    // Skip mods not tracked by the launcher (manually added files)
    if (trackedFilenames && !trackedFilenames.has(filename)) {
      log(`  ⏭️ Skipping untracked (manually added): ${filename}`);
      results.push({ filename, modName: filename, status: 'skipped' });
      continue;
    }

    // 1. Find the mod on Modrinth
    const fileContext: FileContext = {
      instanceId,
      instanceName,
      modType: 'mod',
      buildPath: buildPath || null,
      invoke,
    };
    const matchedMod = await searchModByFilename(filename, 'mod', fileContext);
    if (!matchedMod) {
      log(`  ⚠️ Not found on Modrinth: ${filename}`);
      results.push({ filename, modName: filename, status: 'not_found' });
      continue;
    }

    // 2. Fetch all versions for this project via Rust proxy
    let versions: any[] = [];
    try {
      const data = await proxyFetch<any[]>(`/project/${matchedMod.id}/version`);
      if (data) versions = data;
    } catch {
      log(`  ⚠️ Could not fetch versions for ${matchedMod.name}`);
      results.push({ filename, modName: matchedMod.name, status: 'skipped', error: 'API error' });
      continue;
    }

    // 3. Find the best compatible version via API (source of truth)
    const compatibleVersion = findCompatibleVersion(versions, instanceLoader, instanceVersion, 'mod');

    if (!compatibleVersion) {
      log(`  ⚠️ No compatible version for ${matchedMod.name} (${instanceLoader} ${instanceVersion})`);
      results.push({ filename, modName: matchedMod.name, status: 'no_compatible_version' });
      continue;
    }

    // 4. Get the expected file for the compatible version
    const primaryFile = compatibleVersion.files?.find((f: any) => f.primary) ?? compatibleVersion.files?.[0];

    if (!primaryFile?.url || !primaryFile?.filename) {
      log(`  ⚠️ No download URL for compatible version of ${matchedMod.name}`);
      results.push({ filename, modName: matchedMod.name, status: 'skipped', error: 'No download URL' });
      continue;
    }

    // 5. Skip if the file on disk is already the correct one
    if (primaryFile.filename === filename) {
      log(`  ✅ Already up-to-date: ${filename}`);
      results.push({ filename, modName: matchedMod.name, status: 'skipped' });
      continue;
    }

    // Skip if the filename heuristic confirms the file is already compatible with
    // the current MC version + loader. This handles non-standard naming conventions
    // (e.g. "Aquaculture-1.21.1-2.7.21.jar") where Modrinth may return a different
    // canonical filename for the same compatible version — we must NOT replace it.
    const filenameOk = isFilenameCompatible(filename, instanceLoader, instanceVersion);
    if (filenameOk) {
      log(`  ✅ Already compatible (filename ok for ${instanceLoader} ${instanceVersion}): ${filename}`);
      results.push({ filename, modName: matchedMod.name, status: 'skipped' });
      continue;
    }

    log(`  🔄 Updating ${matchedMod.name}: ${filename} → ${primaryFile.filename}`);

    try {
      // Download the correct version for this MC version + loader
      await invoke('download_mod', {
        url: primaryFile.url,
        instanceId,
        instanceName,
        modType: 'mod',
        filename: primaryFile.filename,
        buildPath: buildPath || null,
      });

      // Delete old incompatible file (only if different filename)
      if (primaryFile.filename !== filename) {
        try {
          await invoke('delete_mod', {
            instanceId,
            instanceName,
            modType: 'mod',
            filename,
            buildPath: buildPath || null,
          });
        } catch (delErr) {
          log(`  ⚠️ Could not delete old file ${filename}: ${delErr}`);
        }
      }

      log(`  ✅ Updated: ${matchedMod.name} → ${primaryFile.filename}`);
      results.push({
        filename,
        modName: matchedMod.name,
        status: 'updated',
        oldFilename: filename,
        newFilename: primaryFile.filename,
      });
    } catch (dlErr) {
      log(`  ❌ Failed to download ${matchedMod.name}: ${dlErr}`);
      results.push({ filename, modName: matchedMod.name, status: 'skipped', error: String(dlErr) });
    }
  }

  const updated = results.filter(r => r.status === 'updated').length;
  const skipped = results.filter(r => r.status === 'skipped').length;
  const notFound = results.filter(r => r.status === 'not_found').length;
  log(`Done. Updated: ${updated}, Already compatible: ${skipped}, Not found: ${notFound}`);

  return results;
}

/**
 * Quick heuristic: checks if a filename looks compatible with the given
 * loader and MC version without hitting the API.
 * e.g. "geckolib-forge-1.20.4-4.3.1.jar" is NOT compatible with 1.20.2
 */
function isFilenameCompatible(filename: string, loader: string, mcVersion: string): boolean {
  const lower = filename.toLowerCase();
  const [major, minor, patch] = mcVersion.split('.');

  // Extract all version-like patterns from the filename.
  // We only care about versions that look like MC versions: major must be 1 and
  // minor must be >= 10 (MC 1.10+). This avoids false positives from mod version
  // numbers like "1.2.0" in "aquaculturedelight-1.2.0-neoforge-1.21.1" being
  // mistaken for a Minecraft version.
  const versionPattern = /(\d+\.\d+(?:\.\d+)?)/g;
  const matches = [...lower.matchAll(versionPattern)];

  for (const match of matches) {
    const v = match[1];
    const parts = v.split('.');
    const vMajor = parts[0];
    const vMinor = parts[1];
    const vPatch = parts[2]; // may be undefined

    // Skip version numbers that can't be MC versions (MC is always 1.X where X >= 16)
    if (vMajor !== '1' || parseInt(vMinor, 10) < 16) continue;

    // Different major.minor → definitely incompatible
    if (vMajor === major && vMinor !== minor) {
      return false;
    }

    // Same major.minor but different patch → incompatible
    // e.g. filename has "1.20.4" but we need "1.20.2"
    if (vMajor === major && vMinor === minor && vPatch !== undefined && patch !== undefined && vPatch !== patch) {
      return false;
    }
  }

  return true;
}

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

// ── Types ────────────────────────────────────────────────────────
export interface Mod {
  id: string; name: string; type?: string; loader?: string;
  iconUrl?: string; desc?: string; ver?: string; dl?: string; r?: string;
  filename?: string; downloadUrl?: string; disabled?: boolean; author?: string;
}
export interface Instance {
  id: number; name: string; icon: string; iconBg: string; iconUrl?: string;
  /**
   * Отдельное изображение для фона/медиа в карточках (instance-card__media-image).
   * Если не задано — используем iconUrl для обратной совместимости.
   */
  mediaIconUrl?: string;

  color: string; version: string; loader: string; lastPlayed: string;
  playTime?: number; // Общее время игры в минутах
  isPlaying?: boolean; // Флаг: игра запущена прямо сейчас
  ram: number; javaPath: string; jvmArgs: string; resW: number; resH: number;
  notes: string; tags: string[]; installedMods: Mod[]; fromModpack?: string;
  buildPath?: string; fullscreen?: boolean;
}
export interface MrItem {
  id: string; name: string; desc?: string; dl?: string; r?: string;
  iconUrl?: string; loaders?: string[]; ver?: string; version?: string;
  categories?: string[]; featured_image?: string; type?: string;
  gallery?: string[]; author?: string;
  /** Имя организации-создателя, если мод принадлежит организации */
  organization?: string;
}
export interface BackupEntry {
  id: number; instId: number; instName: string; instIcon: string;
  instColor: string; date: string; label: string; snapshot: Instance;
}
export interface HistoryEntry {
  id: number; action: string; modId: string; modName: string;
  modIcon?: string; instId: number; instName: string; ver: string; date: string;
}
export interface UpdateResult {
  instId: number; instName: string; instIcon: string; instColor: string;
  modId: string; modName: string; modIcon?: string;
  verCurrent: string; verNew: string; skipped: boolean;
}
export interface ActivityItem {
  id: number;
  type: "install" | "update" | "remove" | "launch" | "download" | "config";
  message: string;
  timestamp: Date;
  details?: string;
}

export interface Account {
  type: "tlauncher" | "elyby" | "offline";
  username: string;
  uuid: string;
  accessToken: string;
  email?: string; // только для TLauncher, не отображается в UI
  skinUrl?: string; // URL аватарки (голова скина)
}

function makeDemoMods(prefix: string, count: number, type: "mod" | "resourcepack" | "shader"): Mod[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix.toLowerCase().replace(/\s+/g, "-")}-${type}-${index + 1}`,
    name: `${prefix} ${type === "mod" ? "Mod" : type === "resourcepack" ? "Pack" : "Shader"} ${index + 1}`,
    type,
  }));
}

function createDemoInstance(config: {
  id: number;
  name: string;
  icon: string;
  iconBg: string;
  color: string;
  version: string;
  loader: string;
  lastPlayed: string;
  modCount: number;
  resourcePackCount: number;
  shaderCount: number;
}): Instance {
  return {
    id: config.id,
    name: config.name,
    icon: config.icon,
    iconBg: config.iconBg,
    color: config.color,
    version: config.version,
    loader: config.loader,
    lastPlayed: config.lastPlayed,
    ram: 4096,
    javaPath: "",
    jvmArgs: "",
    resW: 1280,
    resH: 720,
    notes: "",
    tags: [],
    installedMods: [
      ...makeDemoMods(config.name, config.modCount, "mod"),
      ...makeDemoMods(config.name, config.resourcePackCount, "resourcepack"),
      ...makeDemoMods(config.name, config.shaderCount, "shader"),
    ],
    fullscreen: false,
  };
}

export const DEMO_INSTANCES: Instance[] = [
  createDemoInstance({
    id: 103,
    name: "Mellstriy",
    icon: "M",
    iconBg: "#8b5cf620",
    color: "#8b5cf6",
    version: "1.21.4",
    loader: "Fabric",
    lastPlayed: "5 days ago",
    modCount: 11,
    resourcePackCount: 4,
    shaderCount: 2,
  }),
  createDemoInstance({
    id: 102,
    name: "Create",
    icon: "C",
    iconBg: "#1bd96a20",
    color: "#1bd96a",
    version: "1.21.4",
    loader: "Fabric",
    lastPlayed: "Today",
    modCount: 103,
    resourcePackCount: 4,
    shaderCount: 7,
  }),
  createDemoInstance({
    id: 101,
    name: "Horror",
    icon: "H",
    iconBg: "#00c4b420",
    color: "#00c4b4",
    version: "1.21.4",
    loader: "Fabric",
    lastPlayed: "2 days ago",
    modCount: 12,
    resourcePackCount: 0,
    shaderCount: 0,
  }),
];

// Добавляем время игры к демо-инстансам
DEMO_INSTANCES[0].playTime = 7320; // 5 дней * 24 часа = 122 часа = 7320 минут
DEMO_INSTANCES[1].playTime = 18540; // 12 дней * 24 часа + 12 часов = 18540 минут
DEMO_INSTANCES[2].playTime = 145; // 2 часа 25 минут

const DEFAULT_INSTANCES: Instance[] = DEMO_INSTANCES;

// ── Global API request semaphore (max 1 concurrent to avoid Modrinth rate limiting) ──
const _apiQueue: Array<() => Promise<void>> = [];
let _activeRequests = 0;
const _MAX_CONCURRENT = 1; // Modrinth aggressively rate-limits, so use 1 at a time

function _processQueue() {
  while (_activeRequests < _MAX_CONCURRENT && _apiQueue.length > 0) {
    const next = _apiQueue.shift();
    if (next) { _activeRequests++; next(); }
  }
}

export async function queueApiRequest<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    _apiQueue.push(async () => {
      try {
        const result = await fn();
        resolve(result);
      } catch (e) {
        reject(e);
      } finally {
        _activeRequests--;
        // Add a small delay between requests to avoid rate limiting
        setTimeout(() => _processQueue(), 200);
      }
    });
    _processQueue();
  });
}

// ── API Cache ────────────────────────────────────────────────────
const _apiCache = new Map<string, { ts: number; data: any }>();
const CACHE_TTL = 5 * 60 * 1000;
const CDN = "https://api.modrinth.com/v2";

function cacheGet(key: string) {
  const e = _apiCache.get(key);
  if (!e) return null;
  if (Date.now() - e.ts > CACHE_TTL) { _apiCache.delete(key); return null; }
  return e.data;
}
function cacheSet(key: string, data: any) {
  _apiCache.set(key, { ts: Date.now(), data });
  if (_apiCache.size > 60) {
    const oldest = [..._apiCache.entries()].sort((a, b) => a[1].ts - b[1].ts)[0];
    _apiCache.delete(oldest[0]);
  }
}
function fmtDl(n: number) {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + "M";
  if (n >= 1000) return (n / 1000).toFixed(0) + "k";
  return String(n);
}
function normHit(h: any): MrItem {
  const dl = h.downloads ?? 0;
  const follows = h.follows ?? 0;
  
  // Извлекаем галерею изображений
  let galleryUrls: string[] = [];
  const gallery = h.gallery ?? [];
  if (Array.isArray(gallery) && gallery.length > 0) {
    if (typeof gallery[0] === 'object') {
      galleryUrls = gallery.map((g: any) => g.url).filter(Boolean);
    } else if (typeof gallery[0] === 'string') {
      galleryUrls = gallery.filter(Boolean);
    }
  }
  // Если gallery пуст из search API — используем featured_gallery (строка URL)
  if (galleryUrls.length === 0 && h.featured_gallery) {
    galleryUrls = [h.featured_gallery];
  }
  // Если всё равно пусто — используем icon_url как fallback
  if (galleryUrls.length === 0 && h.icon_url) {
    galleryUrls = [h.icon_url];
  }
  
  // Получаем автора и организацию
  let author: string | undefined = undefined;
  let organization: string | undefined = undefined;
  
  // Проверяем организацию — в search API hits поле organization это имя организации
  if (h.organization && typeof h.organization === 'string' && h.organization.length > 0) {
    organization = h.organization;
  }
  
  // Если есть поле author (отдельные создатели) — используем его
  if (h.author) {
    author = h.author;
  }
  
  // Если нет author, но есть team — берём первого члена команды
  if (!author && h.team && Array.isArray(h.team) && h.team.length > 0) {
    author = h.team[0].user?.username || h.team[0].username;
  }
  
  // Если нет author, но есть owner
  if (!author && h.owner) {
    author = h.owner;
  }
  
  return {
    id: h.project_id ?? h.slug ?? h.id,
    name: h.title,
    desc: h.description ?? "",
    dl: fmtDl(dl),
    r: follows >= 1000 ? (follows / 1000).toFixed(1) + "k" : String(follows),
    iconUrl: h.icon_url ?? undefined,
    loaders: h.display_categories ?? h.loaders ?? [],
    ver: h.latest_version ?? "",
    categories: h.categories ?? [],
    featured_image: h.featured_gallery ?? (galleryUrls.length > 0 ? galleryUrls[0] : undefined),
    gallery: galleryUrls.length > 0 ? galleryUrls : undefined,
    type: h.project_type ?? "mod",
    author: author,
    organization: organization,
  };
}

/**
 * Modrinth API search — returns real total_hits from the API (no cap).
 * When offset >= 9000 and no query string, falls back to prefix-expansion
 * to bypass the ~10 000 offset limit. This splits the request into 36
 * single-prefix queries (a–z, 0–9) and merges the results.
 */
export const DEEP_PREFIXES = [
  'a','b','c','d','e','f','g','h','i','j','k','l','m',
  'n','o','p','q','r','s','t','u','v','w','x','y','z',
  '0','1','2','3','4','5','6','7','8','9',
];

function abortError(): Error {
  return new DOMException('Aborted', 'AbortError');
}

function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

/**
 * Helper: raw API fetch — goes DIRECTLY to Tauri proxy (direct fetch never works in Tauri WebView).
 * Throws AbortError as-is when `signal` fires; throws "Modrinth API unavailable: <reason>"
 * once all retry attempts are exhausted.
 */
async function rawSearch(
  url: string, _attempt = 1, signal?: AbortSignal
): Promise<{ hits: any[]; total_hits: number }> {
  let lastProxyError: string | null = null;

  if (signal?.aborted) throw abortError();

  for (let a = 1; a <= 3; a++) {
    if (signal?.aborted) throw abortError();
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const responseText = await invoke<string>('fetch_modrinth_api', { url });
      if (!responseText) {
        lastProxyError = 'Empty response';
        console.warn(`Tauri proxy attempt ${a}/3: empty response`);
        if (a < 3) await new Promise(r => setTimeout(r, a * 2000));
        continue;
      }
      return JSON.parse(responseText);
    } catch (err) {
      if (isAbort(err)) throw err;
      const errorMsg = String(err);
      lastProxyError = errorMsg;
      console.warn(`Tauri proxy attempt ${a}/3 failed: ${errorMsg}`);
      if (a < 3) await new Promise(r => setTimeout(r, a * 2000));
    }
  }

  console.error('❌ Modrinth API unreachable (proxy failed)');
  console.error('   URL:', url);
  console.error('   Proxy error:', lastProxyError);
  throw new Error(`Modrinth API unavailable: ${lastProxyError ?? 'unknown proxy error'}`);
}
export async function mrSearch(
  type: string, query: string, facets: string[][],
  limit: number, offset: number, sort: string,
  signal?: AbortSignal
): Promise<{ hits: MrItem[]; total: number }> {
  const key = `${type}|${query}|${JSON.stringify(facets)}|${limit}|${offset}|${sort}`;
  const cached = cacheGet(key);
  if (cached) return cached;

  return queueApiRequest(async () => {
    const safeLimit = typeof limit === 'number' && limit > 0 && limit <= 100 ? limit : 20;
    const safeOffset = typeof offset === 'number' && offset >= 0 ? offset : 0;
    const allFacets = [["project_type:" + type], ...facets];
    
    // ── Deep search: when offset >= 9000 and no query, use prefix expansion ──
    // This bypasses the Modrinth API offset limit (~10 000).
    if (safeOffset >= 9000 && !query) {
      return mrSearchDeep(type, facets, safeLimit, safeOffset, sort, signal);
    }

    const url = `${CDN}/search?limit=${safeLimit}&offset=${safeOffset}&index=${sort}&facets=${encodeURIComponent(JSON.stringify(allFacets))}${query ? "&query=" + encodeURIComponent(query) : ""}`;

    const data = await rawSearch(url, 1, signal);
    if (!data || !data.hits) {
      throw new Error("Modrinth API unavailable");
    }

    // NO cap on total_hits — return the real value so pagination shows accurate totals
    const result = { hits: (data.hits ?? []).map(normHit), total: data.total_hits ?? 0 };
    cacheSet(key, result);
    return result;
  });
}

/**
 * Deep search: splits a browse search (no query) into 36 prefix queries (a–z, 0–9)
 * to bypass the Modrinth API ~10 000 offset limit.
 * Each prefix can independently return up to 10 000 results, so total reach is ~360 000.
 */
type PrefixInfo = { prefix: string; total: number };

// Prefix totals are identical for every deep page of the same query, so cache them:
// only the first deep load pays for the 36-request scan (the rest would trip rate limiting).
let _deepTotals: { key: string; ts: number; data: PrefixInfo[] } | null = null;

async function mrSearchDeep(
  type: string, facets: string[][],
  limit: number, targetOffset: number, sort: string,
  signal?: AbortSignal
): Promise<{ hits: MrItem[]; total: number }> {
  const allFacets = [["project_type:" + type], ...facets];
  const facetsEnc = encodeURIComponent(JSON.stringify(allFacets));
  const sortEnc = encodeURIComponent(sort);

  // A failed prefix counts as 0 totals instead of failing the whole deep page
  const safeFetch = (url: string) =>
    rawSearch(url, 1, signal).catch((e) => {
      if (isAbort(e)) throw e;
      return null;
    });

  // Step 1: get total_hits for every prefix
  const totalsKey = `${type}|${JSON.stringify(facets)}|${sort}`;
  let prefixData: PrefixInfo[];
  if (_deepTotals && _deepTotals.key === totalsKey && Date.now() - _deepTotals.ts < CACHE_TTL) {
    prefixData = _deepTotals.data;
  } else {
    prefixData = [];
    for (const prefix of DEEP_PREFIXES) {
      if (signal?.aborted) throw abortError();
      const url = `${CDN}/search?limit=1&offset=0&index=${sortEnc}&facets=${facetsEnc}&query=${prefix}`;
      const data = await safeFetch(url);
      prefixData.push({ prefix, total: data?.total_hits ?? 0 });
      await new Promise(r => setTimeout(r, 200)); // rate limit breather
    }
    // Don't cache a scan where every prefix failed — next page should retry it
    if (prefixData.some(p => p.total > 0)) {
      _deepTotals = { key: totalsKey, ts: Date.now(), data: prefixData };
    }
  }

  // Step 2: calculate real total = sum of all prefix totals
  const realTotal = prefixData.reduce((sum, p) => sum + p.total, 0);

  // Step 3: determine which prefix and sub-offset correspond to targetOffset
  let accumulated = 0;
  let chosenPrefix = DEEP_PREFIXES[DEEP_PREFIXES.length - 1];
  let subOffset = 0;

  for (const pd of prefixData) {
    if (targetOffset < accumulated + pd.total) {
      chosenPrefix = pd.prefix;
      subOffset = targetOffset - accumulated;
      break;
    }
    accumulated += pd.total;
  }

  // Step 4: fetch hits from the chosen prefix at the correct sub-offset
  if (subOffset >= 10000) {
    // Even within a prefix we can't go past 10k — return empty but real total
    return { hits: [], total: realTotal };
  }

  const fetchLimit = Math.min(limit, 100);
  const url = `${CDN}/search?limit=${fetchLimit}&offset=${subOffset}&index=${sortEnc}&facets=${facetsEnc}&query=${chosenPrefix}`;
  const data = await safeFetch(url);

  if (!data || !data.hits) {
    return { hits: [], total: realTotal };
  }

  const hits = data.hits.map(normHit);
  return { hits, total: realTotal };
}

// Функция для загрузки полной информации о проекте (включая галерею)
export async function mrProject(projectId: string, signal?: AbortSignal): Promise<any> {
  const key = `project:${projectId}`;
  const cached = cacheGet(key);
  if (cached) return cached;
  
  const url = `${CDN}/project/${projectId}`;
  
  // Go straight to Tauri proxy (direct fetch never works in Tauri WebView)
  let proxyError: any;
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (signal?.aborted) throw abortError();
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const responseText = await invoke<string>('fetch_modrinth_api', { url });
      if (!responseText) {
        proxyError = 'Empty response';
        if (attempt < 3) await new Promise(r => setTimeout(r, attempt * 2000));
        continue;
      }
      const data = JSON.parse(responseText);
      cacheSet(key, data);
      return data;
    } catch (err) {
      if (isAbort(err)) throw err;
      proxyError = err;
      console.warn(`Tauri proxy attempt ${attempt}/3 for project failed: ${err}`);
      if (attempt < 3) await new Promise(r => setTimeout(r, attempt * 2000));
    }
  }
  
  console.error("Modrinth API (proxy) failed for project:", proxyError);
  throw new Error(`Modrinth API unavailable: ${proxyError}`);
}

// Кэш для имён организаций (orgId -> orgName)
const _orgNameCache = new Map<string, string>();

/**
 * Получает имя организации по ID проекта через поиск.
 * Использует поиск по project_id для получения имени организации.
 */
export async function resolveOrganizationName(projectId: string): Promise<string | null> {
  const cacheKey = `orgname:${projectId}`;
  const cached = cacheGet(cacheKey);
  if (cached !== null && cached !== undefined) return cached;

  try {
    const url = `${CDN}/search?limit=1&facets=${encodeURIComponent(JSON.stringify([["project_id:" + projectId]]))}`;
    
    // Go straight to Tauri proxy
    const { invoke } = await import('@tauri-apps/api/core');
    const responseText = await invoke<string>('fetch_modrinth_api', { url });
    if (!responseText) {
      cacheSet(cacheKey, null);
      return null;
    }
    const data = JSON.parse(responseText);
    const hit = data.hits?.[0];
    if (hit?.organization && typeof hit.organization === 'string' && hit.organization.length > 0) {
      cacheSet(cacheKey, hit.organization);
      return hit.organization;
    }
    cacheSet(cacheKey, null);
    return null;
  } catch {
    return null;
  }
}

/**
 * Получает имя организации по ID организации.
 * Пытается найти любой проект этой организации через поиск.
 */
export async function resolveOrganizationById(orgId: string): Promise<string | null> {
  if (_orgNameCache.has(orgId)) return _orgNameCache.get(orgId)!;

  try {
    const url = `${CDN}/search?limit=5&facets=${encodeURIComponent(JSON.stringify([]))}&query=`;
    const { invoke } = await import('@tauri-apps/api/core');
    const responseText = await invoke<string>('fetch_modrinth_api', { url });
    if (!responseText) return null;
    const data = JSON.parse(responseText);
    const hit = data.hits?.find((h: any) => h.organization_id === orgId);
    if (hit?.organization) {
      _orgNameCache.set(orgId, hit.organization);
      return hit.organization;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Загружает список участников проекта для получения авторов (используется в ModDetailPage).
 * Возвращает массив имён пользователей и информацию об организации.
 */
export async function mrProjectMembers(projectId: string): Promise<{ authors: string[]; organization: string | null }> {
  const key = `members:${projectId}`;
  const cached = cacheGet(key);
  if (cached) return cached;

  try {
    const url = `${CDN}/project/${projectId}/members`;
    // Use Tauri proxy (direct fetch never works in WebView)
    const { invoke } = await import('@tauri-apps/api/core');
    const responseText = await invoke<string>('fetch_modrinth_api', { url });
    if (!responseText) return { authors: [], organization: null };
    const members: any[] = JSON.parse(responseText);
    
    const authors: string[] = [];
    let orgName: string | null = null;
    
    for (const m of members) {
      const username = m.user?.username;
      if (username) {
        authors.push(username);
      }
      // Проверяем, есть ли у участника роль "Organization" или поле team/org
      if (m.role === 'Organization' && m.user?.username) {
        orgName = m.user.username;
      }
    }
    
    const result = { authors, organization: orgName };
    cacheSet(key, result);
    return result;
  } catch {
    return { authors: [], organization: null };
  }
}

/**
 * Загружает полную информацию о проекте с дополнительными данными.
 * Обогащает MrItem авторами и организацией из members API.
 */
export async function enrichProjectWithAuthors(item: MrItem): Promise<MrItem> {
  if (!item) return item;
  
  // Если уже есть и автор и организация — возвращаем как есть
  if (item.author && item.organization) return item;
  
  try {
    const members = await mrProjectMembers(item.id);
    
    // Если есть организация из members API
    if (members.organization && !item.organization) {
      item.organization = members.organization;
    }
    
    // Если нет автора — берём первого не-организационного участника
    if (!item.author && members.authors.length > 0) {
      // Первый участник, который не является организацией
      const nonOrgAuthor = members.authors.find(a => a !== members.organization);
      item.author = nonOrgAuthor ?? members.authors[0];
    }
    
    return item;
  } catch {
    return item;
  }
}

export function clearApiCache() { _apiCache.clear(); _orgNameCache.clear(); }

// ── Store ─────────────────────────────────────────────────────────
interface AppStore {
  // Page
  currentPage: string;
  setPage: (p: string) => void;

  // Instances
  instances: Instance[];
  selectedInstId: number | null;
  editInstId: number | null;
  instEditFromPage: string;
  setSelectedInstId: (id: number | null) => void;
  setEditInstId: (id: number | null, fromPage?: string) => void;
  addInstance: (inst: Instance) => void;
  updateInstance: (id: number, up: Partial<Instance>) => void;
  deleteInstance: (id: number) => void;
  deduplicateAllMods: () => void;

  // Mods cache
  modsCache: MrItem[];
  rpCache: MrItem[];
  shadersCache: MrItem[];
  modpacksCache: MrItem[];
  setModsCache: (v: MrItem[]) => void;
  setRpCache: (v: MrItem[]) => void;
  setShadersCache: (v: MrItem[]) => void;
  setModpacksCache: (v: MrItem[]) => void;

  // Backups
  backups: BackupEntry[];
  addBackup: (b: BackupEntry) => void;
  removeBackup: (id: number) => void;

  // History
  history: HistoryEntry[];
  addHistory: (e: HistoryEntry) => void;
  clearHistory: () => void;

  // Updates
  updateResults: UpdateResult[];
  setUpdateResults: (r: UpdateResult[]) => void;

  // Settings
  perPage: { mods: number | 'auto'; rp: number | 'auto'; shaders: number | 'auto'; modpacks: number | 'auto' };
  setPerPage: (v: Partial<AppStore["perPage"]>) => void;
  accentColor: string;
  setAccentColor: (c: string) => void;
  compactMode: boolean;
  setCompactMode: (v: boolean) => void;
  ram: number;
  setRam: (v: number) => void;
  gameDir: string | null;
  setGameDir: (path: string | null) => void;
  titlebarLayout: 'left' | 'right';
  setTitlebarLayout: (layout: 'left' | 'right') => void;
  titlebarControlsStyle: 'dots' | 'buttons';
  setTitlebarControlsStyle: (style: 'dots' | 'buttons') => void;
  instancesViewMode: 'grid' | 'list';
  setInstancesViewMode: (mode: 'grid' | 'list') => void;

  // Default instance settings
  defaultLoader: string;
  setDefaultLoader: (loader: string) => void;

  // API Sources
  apiSources: {
    mods: 'modrinth' | 'curseforge' | 'both';
    resourcepacks: 'modrinth' | 'curseforge' | 'both';
    shaders: 'modrinth' | 'curseforge' | 'both';
    modpacks: 'modrinth' | 'curseforge' | 'both';
  };
  setApiSource: (type: keyof AppStore['apiSources'], source: 'modrinth' | 'curseforge' | 'both') => void;

  // UI
  spotlightOpen: boolean;
  setSpotlightOpen: (v: boolean) => void;
  detailItem: MrItem | null;
  detailFromPage: string;
  detailFromPageNum: number;
  detailHistory: MrItem[];
  openModDetail: (item: MrItem, from?: string, fromPageNum?: number) => void;
  goBackFromDetail: () => void;
  filterOpen: boolean;
  setFilterOpen: (v: boolean) => void;
  filterState: { sort: string; versions: string[]; loaders: string[]; cats: string[] };
  setFilterState: (s: AppStore["filterState"]) => void;
  // Сохранённые номера страниц для browse-страниц (для восстановления при возврате)
  browsePageNums: { mods: number; resourcepacks: number; shaders: number; modpacks: number };
  setBrowsePageNum: (page: keyof AppStore["browsePageNums"], num: number) => void;
  activityOpen: boolean;
  setActivityOpen: (v: boolean) => void;

  // Installing mods (for progress indication on cards)
  installingMods: string[];
  setInstallingMod: (modId: string, isInstalling: boolean) => void;
  installProgress: Record<string, number>;
  setInstallProgress: (modId: string, progress: number) => void;

  // Activity
  activities: ActivityItem[];
  addActivity: (type: ActivityItem["type"], message: string, details?: string) => void;
  clearActivities: () => void;

  // Account
  account: Account | null;
  setAccount: (a: Account | null) => void;

  // Update counts for sidebar badges
  updateCounts: { mods: number; resourcepacks: number; shaders: number };
  setUpdateCount: (type: 'mods' | 'resourcepacks' | 'shaders', count: number) => void;

  // Toasts
  toasts: { id: number; msg: string; type: string }[];
  toast: (msg: string, type?: string) => void;
  removeToast: (id: number) => void;
}

export const useStore = create<AppStore>()(
  persist(
    (set, get) => ({
  currentPage: "home",
  setPage: (p) => set({ currentPage: p }),

  instances: DEFAULT_INSTANCES,
  selectedInstId: null,
  editInstId: null,
  instEditFromPage: "instances",
  setSelectedInstId: (id) => set({ selectedInstId: id }),
  setEditInstId: (id, fromPage = "instances") => set({ editInstId: id, instEditFromPage: fromPage }),
  addInstance: (inst) => set((s) => ({ instances: [...s.instances, inst] })),
  updateInstance: (id, up) => set((s) => {
    const updated = s.instances.map((i) => {
      if (i.id === id) {
        const merged = { ...i, ...up };
        // Дедупликация installedMods если они были обновлены
        if (up.installedMods) {
          const seen = new Map<string, any>();
          merged.installedMods = merged.installedMods.filter(mod => {
            const key = `${mod.id}_${mod.type || 'mod'}`;
            if (seen.has(key)) {
              console.log('🔄 Store: removing duplicate', mod.name, mod.type);
              return false;
            }
            seen.set(key, mod);
            return true;
          });
        }
        return merged;
      }
      return i;
    });
    return { instances: updated };
  }),
  deleteInstance: (id) => set((s) => ({
    instances: s.instances.filter((i) => i.id !== id),
    selectedInstId: s.selectedInstId === id ? (s.instances.find((i) => i.id !== id)?.id ?? null) : s.selectedInstId,
  })),
  
  // Очистка дубликатов во всех инстансах
  deduplicateAllMods: () => set((s) => {
    let totalRemoved = 0;
    const updated = s.instances.map(inst => {
      const seen = new Map<string, any>();
      const deduplicated = inst.installedMods.filter(mod => {
        const key = `${mod.id}_${mod.type || 'mod'}`;
        if (seen.has(key)) {
          totalRemoved++;
          console.log('🗑️ Removing duplicate:', mod.name, mod.type);
          return false;
        }
        seen.set(key, mod);
        return true;
      });
      return { ...inst, installedMods: deduplicated };
    });
    console.log(`✅ Removed ${totalRemoved} duplicates across all instances`);
    return { instances: updated };
  }),

  modsCache: [], rpCache: [], shadersCache: [], modpacksCache: [],
  setModsCache: (v) => set({ modsCache: v }),
  setRpCache: (v) => set({ rpCache: v }),
  setShadersCache: (v) => set({ shadersCache: v }),
  setModpacksCache: (v) => set({ modpacksCache: v }),

  backups: [],
  addBackup: (b) => set((s) => ({ backups: [...s.backups, b] })),
  removeBackup: (id) => set((s) => ({ backups: s.backups.filter((b) => b.id !== id) })),

  history: [],
  addHistory: (e) => set((s) => ({ history: [e, ...s.history].slice(0, 200) })),
  clearHistory: () => set({ history: [] }),

  updateResults: [],
  setUpdateResults: (r) => set({ updateResults: r }),

  perPage: { mods: 20, rp: 25, shaders: 25, modpacks: 20 },
  setPerPage: (v) => set((s) => ({ perPage: { ...s.perPage, ...v } })),
  accentColor: "#1bd96a",
  setAccentColor: (c) => {
    set({ accentColor: c });
    document.documentElement.style.setProperty("--accent", c);
  },
  compactMode: false,
  setCompactMode: (v) => set({ compactMode: v }),
  ram: 4096,
  setRam: (v) => set({ ram: v }),
  gameDir: null,
  setGameDir: (path) => set({ gameDir: path }),
  titlebarLayout: 'left',
  titlebarControlsStyle: 'dots',
  setTitlebarLayout: (layout) => set({ titlebarLayout: layout }),
  setTitlebarControlsStyle: (style) => set({ titlebarControlsStyle: style }),
  instancesViewMode: 'grid',
  setInstancesViewMode: (mode) => set({ instancesViewMode: mode }),

  defaultLoader: 'Fabric',
  setDefaultLoader: (loader) => set({ defaultLoader: loader }),

  apiSources: {
    mods: 'modrinth',
    resourcepacks: 'modrinth',
    shaders: 'modrinth',
    modpacks: 'modrinth',
  },
  setApiSource: (type, source) => set((s) => ({
    apiSources: { ...s.apiSources, [type]: source }
  })),

  spotlightOpen: false,
  setSpotlightOpen: (v) => set({ spotlightOpen: v }),
  detailItem: null,
  detailFromPage: "mods",
  detailFromPageNum: 0,
  detailHistory: [],
  openModDetail: (item, from = "mods", fromPageNum = 0) => {
    const state = get();
    if (state.currentPage === "mod-detail" && state.detailItem) {
      set({ 
        detailHistory: [...state.detailHistory, state.detailItem],
        detailItem: item, 
        detailFromPage: from, 
        currentPage: "mod-detail" 
      });
    } else {
      set({ 
        detailHistory: [],
        detailItem: item, 
        detailFromPage: from,
        detailFromPageNum: fromPageNum,
        currentPage: "mod-detail" 
      });
    }
  },
  goBackFromDetail: () => {
    const state = get();
    if (state.detailHistory.length > 0) {
      const history = [...state.detailHistory];
      const previousMod = history.pop()!;
      set({ 
        detailHistory: history,
        detailItem: previousMod,
        detailFromPage: history.length > 0 ? "mod-detail" : state.detailFromPage,
        currentPage: "mod-detail" 
      });
    } else {
      const targetPage = state.detailFromPage === "mod-detail" ? "mods" : (state.detailFromPage || "mods");
      const pageKey = targetPage as keyof typeof state.browsePageNums;
      // Восстанавливаем номер страницы
      set({
        currentPage: targetPage,
        detailHistory: [],
        browsePageNums: {
          ...state.browsePageNums,
          [pageKey]: state.detailFromPageNum,
        },
      });
    }
  },
  filterOpen: false,
  setFilterOpen: (v) => set({ filterOpen: v }),
  filterState: { sort: "downloads", versions: [], loaders: [], cats: [] },
  setFilterState: (s) => set({ filterState: s }),
  browsePageNums: { mods: 0, resourcepacks: 0, shaders: 0, modpacks: 0 },
  setBrowsePageNum: (page, num) => set((s) => ({ browsePageNums: { ...s.browsePageNums, [page]: num } })),
  activityOpen: false,
  setActivityOpen: (v) => set({ activityOpen: v }),

  installingMods: [],
  setInstallingMod: (modId, isInstalling) => set((s) => {
    if (isInstalling) {
      if (s.installingMods.includes(modId)) return s;
      return { installingMods: [...s.installingMods, modId] };
    } else {
      return { installingMods: s.installingMods.filter(id => id !== modId) };
    }
  }),
  installProgress: {},
  setInstallProgress: (modId, progress) => set((s) => ({
    installProgress: { ...s.installProgress, [modId]: progress }
  })),

  activities: [],
  addActivity: (type, message, details) => {
    const activity: ActivityItem = {
      id: Date.now(),
      type,
      message,
      timestamp: new Date(),
      details,
    };
    set((s) => ({ activities: [activity, ...s.activities].slice(0, 100) }));
  },
  clearActivities: () => set({ activities: [] }),

  account: null,
  setAccount: (a) => set({ account: a }),

  updateCounts: { mods: 0, resourcepacks: 0, shaders: 0 },
  setUpdateCount: (type, count) => set((s) => ({
    updateCounts: { ...s.updateCounts, [type]: count }
  })),

  toasts: [],
  toast: (msg, type = "info") => {
    const id = Date.now();
    set((s) => ({ toasts: [...s.toasts, { id, msg, type }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 3200);
  },
  removeToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}),
    {
      name: 'mlauncher-storage',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        // Сохраняем все кроме временных UI состояний
        instances: state.instances,
        selectedInstId: state.selectedInstId,
        backups: state.backups,
        history: state.history,
        perPage: state.perPage,
        accentColor: state.accentColor,
        compactMode: state.compactMode,
        ram: state.ram,
        gameDir: state.gameDir,
        titlebarLayout: state.titlebarLayout,
        titlebarControlsStyle: state.titlebarControlsStyle,
        instancesViewMode: state.instancesViewMode,
        defaultLoader: state.defaultLoader,
        apiSources: state.apiSources,
        account: state.account,
        // Не сохраняем:
        // - currentPage (всегда начинаем с home)
        // - toasts (временные)
        // - spotlightOpen, filterOpen, activityOpen (UI состояния)
        // - detailItem, detailHistory (временные)
        // - modsCache, rpCache и т.д. (кэш)
        // - activities (временные)
        // - updateResults (временные)
        // - installingMods (временные)
      }),
    }
  )
);

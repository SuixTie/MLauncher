import React from "react";
import { useStore, MrItem } from "../store";
import { useSearch } from "../hooks/useSearch";
import { useFilterSync } from "../hooks/useFilterSync";
import { ModCard, SkeletonGrid, Pagination } from "./UI";
import { searchModByFilename, findCompatibleVersion, isVersionNewer } from "../utils/modSearch";
import { getProjectDependencies, checkInstalledDependencies, getDependenciesToInstall, getKnownDependencies, ModDependency } from "../utils/dependencies";
import { invoke } from '@tauri-apps/api/core';

const CDN_API = "https://api.modrinth.com/v2";

// Хелпер: выполняет запрос Modrinth API через Rust-прокси
async function apiFetch<T>(path: string): Promise<T | null> {
  const fullUrl = `${CDN_API}${path}`;
  try {
    const jsonStr = await invoke<string>('fetch_modrinth_api', { url: fullUrl });
    return JSON.parse(jsonStr) as T;
  } catch (err) {
    console.error(`❌ apiFetch failed for ${fullUrl}:`, err);
    return null;
  }
}

// Функция для миграции старых записей модов без filename
async function migrateModsWithoutFilename(instance: any, foundFiles: Set<string>, updateInstance: any) {
  console.log('🔄 Checking for mods without filename...');
  
  let hasChanges = false;
  const updatedMods = await Promise.all(
    instance.installedMods.map(async (mod: any) => {
      // Пропускаем моды, которые уже имеют filename или не являются модами
      if (mod.filename || (mod.type && mod.type !== 'mod')) {
        return mod;
      }
      
      console.log(`🔍 Migrating mod without filename: ${mod.name}`);
      
      // Пытаемся найти файл по имени мода
      const modNameLower = mod.name.toLowerCase().replace(/\s+/g, '-');
      const foundFile = Array.from(foundFiles).find(file => 
        file.toLowerCase().includes(modNameLower)
      );
      
      if (foundFile) {
        console.log(`✅ Found file for ${mod.name}: ${foundFile}`);
        hasChanges = true;
        return { ...mod, filename: foundFile };
      } else {
        console.log(`⚠️ No file found for ${mod.name}, keeping without filename`);
        return mod;
      }
    })
  );
  
  if (hasChanges) {
    console.log('💾 Saving migrated mods...');
    updateInstance(instance.id, { installedMods: updatedMods });
  }
}

// Функция для извлечения версии из имени файла
function extractVersionFromFilename(filename: string): string {
  const s = filename.replace(/\.(jar|zip)$/i, '');

  // Collect all version candidates, prefer the last non-MC version
  // e.g. "MouseTweaks-neoforge-mc1.21-2.26.1" → 2.26.1
  //      "sodium-fabric-0.6.13+mc1.21.4"       → 0.6.13
  const allMatches: Array<{ ver: string; index: number; isMcVer: boolean }> = [];
  const re = /[\s\-_+]v?(\d+\.\d+(?:\.\d+)?(?:\.\d+)?)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) {
    const ver = m[1];
    const prefix = s.slice(0, m.index).toLowerCase().replace(/[\s\-_+]$/, '');
    const isMcVer = /(?:mc|minecraft)$/.test(prefix);
    allMatches.push({ ver, index: m.index, isMcVer });
  }

  if (allMatches.length === 0) return '';

  const nonMc = allMatches.filter(x => !x.isMcVer);
  if (nonMc.length > 0) {
    const ver = nonMc[nonMc.length - 1].ver;
    console.log(`📋 Extracted version "${ver}" from filename: ${filename}`);
    return ver;
  }

  const ver = allMatches[allMatches.length - 1].ver;
  console.log(`📋 Extracted version "${ver}" from filename: ${filename}`);
  return ver;
}

const TABS = [
  { label: "All Mods", val: "all" },
  { label: "Installed", val: "installed" },
  { label: "Updates", val: "updates" },
  { label: "Disabled", val: "disabled" },
];

export default function ModsPage() {
  const { instances, selectedInstId, perPage, updateInstance, addHistory, openModDetail, toast, gameDir, setInstallingMod, setInstallProgress, setUpdateCount } = useStore();
  
  // Автоматический расчет количества карточек если выбран режим "auto"
  const [autoCardsPerPage, setAutoCardsPerPage] = React.useState(20);
  
  React.useEffect(() => {
    if (perPage.mods !== 'auto') return;
    
    const calculateCardsPerPage = () => {
      const containerWidth = window.innerWidth - 280;
      const cardMinWidth = 330;
      const gap = 12;
      const columns = Math.max(2, Math.floor((containerWidth + gap) / (cardMinWidth + gap)));
      
      const containerHeight = window.innerHeight - 300;
      const cardHeight = 120;
      const rows = Math.max(2, Math.ceil((containerHeight + gap) / (cardHeight + gap)));
      
      // Количество карточек должно быть кратно числу колонок
      setAutoCardsPerPage(columns * rows);
    };
    
    calculateCardsPerPage();
    window.addEventListener('resize', calculateCardsPerPage);
    return () => window.removeEventListener('resize', calculateCardsPerPage);
  }, [perPage.mods]);
  
  const effectivePerPage = perPage.mods === 'auto' ? autoCardsPerPage : perPage.mods;
  
  const { items, loading, error, state, setQuery, setPage, setCat, setSort, setFacets, setPerPage, refresh } = useSearch("mod", effectivePerPage);
  
  // Обновляем perPage в хуке useSearch при изменении настроек
  React.useEffect(() => {
    setPerPage(effectivePerPage);
  }, [effectivePerPage, setPerPage]);
  useFilterSync(setSort, setFacets);
  const selInst = instances.find((i) => i.id === selectedInstId);
  const [foundFiles, setFoundFiles] = React.useState<Set<string>>(new Set());
  const [activeTab, setActiveTab] = React.useState("all");
  const [viewMode, setViewMode] = React.useState<"grid" | "list">("grid");
  const [sortBy, setSortBy] = React.useState("None");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [sortDropdownOpen, setSortDropdownOpen] = React.useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = React.useState(false);
  const [compactView, setCompactView] = React.useState(false);
  const [showBackgrounds, setShowBackgrounds] = React.useState(true);
  const [localPage, setLocalPage] = React.useState(0); // Локальная страница для Installed/Disabled
  const [updatesInfo, setUpdatesInfo] = React.useState<Map<string, { installedVer: string; latestVer: string; latestVersion: any; isUpdating: boolean }>>(new Map());
  const [updatesLoading, setUpdatesLoading] = React.useState(false);
  const [updateProgress, setUpdateProgress] = React.useState<{ current: number; total: number; modName: string } | null>(null);

  const sortOptions = ["None", "Name A-Z", "Name Z-A"];

  // Сбрасываем локальную страницу при смене вкладки
  React.useEffect(() => {
    setLocalPage(0);
  }, [activeTab]);

  // Закрываем dropdown при клике вне его
  React.useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('.mods-sort-dropdown')) {
        setSortDropdownOpen(false);
      }
      if (!target.closest('.mods-more-menu-wrapper')) {
        setMoreMenuOpen(false);
      }
    };
    
    if (sortDropdownOpen || moreMenuOpen) {
      document.addEventListener('click', handleClickOutside);
      return () => document.removeEventListener('click', handleClickOutside);
    }
  }, [sortDropdownOpen, moreMenuOpen]);

  // Обновляем список файлов в папке для UI (глобальная синхронизация происходит в App.tsx через useModSync)
  React.useEffect(() => {
    if (!selInst) return;
    
    async function updateFoundFiles() {
      const { invoke } = await import('@tauri-apps/api/core');
      
      try {
        const filesInFolder: string[] = await invoke('scan_mods_folder', {
          instanceId: selInst.id.toString(),
          instanceName: selInst.name,
          modType: 'mod',
          buildPath: selInst.buildPath || gameDir || null
        });
        
        setFoundFiles(new Set(filesInFolder));
      } catch (err) {
        console.error('❌ Failed to scan mods folder:', err);
      }
    }
    
    updateFoundFiles();
  }, [selInst?.id, JSON.stringify(selInst?.installedMods), gameDir]);

  // Функция для принудительной пересинхронизации
  const forceSyncMods = React.useCallback(async () => {
    if (!selInst) return;
    
    console.log('🔄 Force sync triggered for instance:', selInst.name);
    
    // Очищаем кеш синхронизации
    sessionStorage.removeItem('lastModsSync');
    
    // Запускаем синхронизацию
    const { invoke } = await import('@tauri-apps/api/core');
    
    try {
      console.log('🔍 Force sync starting...');
      
      // Сканируем папку модов
      const filesInFolder: string[] = await invoke('scan_mods_folder', {
        instanceId: selInst.id.toString(),
        instanceName: selInst.name,
        modType: 'mod',
        buildPath: selInst.buildPath || gameDir || null
      });
      
      console.log('📁 Files found in force sync:', filesInFolder.length);
      setFoundFiles(new Set(filesInFolder));
      
      const modsToRemove: string[] = [];
      const modsToAdd: any[] = [];
      const modsToUpdate: any[] = [];
      
      // Проверяем каждый файл
      for (const filename of filesInFolder) {
        const existingMod = selInst.installedMods.find(m => m.filename === filename);
        
        if (!existingMod) {
          console.log('📦 Force sync - processing untracked:', filename);
          
          // Ищем через API
          const matchedItem = await searchModByFilename(filename, 'mod');
          
          if (matchedItem) {
            console.log('✅ Force sync - matched:', matchedItem.name);
            
            // Определяем loader более умно
            let detectedLoader = 'unknown';
            
            if (matchedItem.loaders && matchedItem.loaders.length > 0) {
              detectedLoader = matchedItem.loaders[0];
            }
            
            if (detectedLoader === 'unknown') {
              const filenameLower = filename.toLowerCase();
              if (filenameLower.includes('fabric')) {
                detectedLoader = 'fabric';
              } else if (filenameLower.includes('forge')) {
                detectedLoader = 'forge';
              } else if (filenameLower.includes('neoforge')) {
                detectedLoader = 'neoforge';
              } else if (filenameLower.includes('quilt')) {
                detectedLoader = 'quilt';
              } else if (selInst?.loader) {
                detectedLoader = selInst.loader;
              }
            }
            
            console.log(`🔧 Force sync - detected loader: ${detectedLoader}`);
            
            const extractedVersion = extractVersionFromFilename(filename);
            
            modsToAdd.push({
              id: matchedItem.id,
              name: matchedItem.name,
              loader: detectedLoader,
              iconUrl: matchedItem.iconUrl,
              desc: matchedItem.desc,
              ver: extractedVersion || matchedItem.ver || '',
              filename: filename,
              type: 'mod'
            });
          }
        }
      }
      
      // Применяем изменения
      if (modsToAdd.length > 0) {
        const updatedMods = selInst.installedMods
          .filter(m => !modsToRemove.includes(m.id))
          .concat(modsToAdd);
        
        updateInstance(selInst.id, {
          installedMods: updatedMods
        });
        
        console.log(`✅ Force sync complete: +${modsToAdd.length} mods`);
        toast(`Force sync: updated ${modsToAdd.length} mods`, "success");
      } else {
        console.log('ℹ️ Force sync: no changes needed');
        toast("Force sync: no changes needed", "info");
      }
      
    } catch (err) {
      console.error('❌ Force sync failed:', err);
      toast(`Force sync failed: ${err}`, "warn");
    }
  }, [selInst, gameDir, updateInstance, toast]);

  // Добавляем функцию в window для доступа из консоли
  React.useEffect(() => {
    (window as any).forceSyncMods = forceSyncMods;
  }, [forceSyncMods]);

  function isInstalled(id: string) {
    if (!selInst) return false;
    
    // Проверяем, есть ли в списке установленных МОДОВ (не шейдеров/ресурспаков)
    const inList = selInst.installedMods.some((m) => {
      // Проверяем точное совпадение ID
      if (m.id === id && (!m.type || m.type === 'mod')) {
        return true;
      }
      
      // Дополнительная проверка: если мод был добавлен как file_*, 
      // но теперь мы знаем его правильный ID
      if (m.id.startsWith('file_') && (!m.type || m.type === 'mod')) {
        // Получаем информацию о текущем элементе из поиска
        const currentItem = items.find(i => i.id === id);
        if (currentItem && m.filename) {
          // Проверяем, соответствует ли имя файла
          const itemNameLower = currentItem.name.toLowerCase().replace(/\s+/g, '-');
          const filenameLower = m.filename.toLowerCase();
          if (filenameLower.includes(itemNameLower)) {
            console.log(`🔍 Found installed mod by filename match: ${m.filename} -> ${currentItem.name}`);
            return true;
          }
        }
      }
      
      return false;
    });
    
    if (inList) return true;
    
    // Если нет в списке, проверяем наличие файла в папке
    const item = items.find(i => i.id === id);
    if (item) {
      const foundFile = hasFileInFolder(item);
      return !!foundFile;
    }
    
    return false;
  }
  
  // Проверяем, есть ли файл в папке по имени мода
  function hasFileInFolder(item: MrItem): string | null {
    const itemNameLower = item.name.toLowerCase().replace(/\s+/g, '-');
    const found = Array.from(foundFiles).find(file => 
      file.toLowerCase().includes(itemNameLower)
    );
    return found || null;
  }

  // Получаем все установленные моды и загружаем их данные из API
  const [installedModsData, setInstalledModsData] = React.useState<Map<string, MrItem & { game_versions?: string[] }>>(new Map());
  
  React.useEffect(() => {
    if (!selInst || (activeTab !== "installed" && activeTab !== "disabled" && activeTab !== "updates")) return;
    
    const installedMods = selInst.installedMods.filter(m => !m.type || m.type === 'mod');
    if (installedMods.length === 0) {
      setInstalledModsData(new Map());
      return;
    }
    
    const loadModsData = async () => {
      const modIds = installedMods.map(m => m.id).filter(id => !id.startsWith('file_'));
      if (modIds.length === 0) {
        setInstalledModsData(new Map());
        return;
      }
      
      try {
        // Разбиваем на чанки по 20 ID чтобы избежать TLS handshake failures
        const CHUNK_SIZE = 20;
        const projects: any[] = [];
        for (let i = 0; i < modIds.length; i += CHUNK_SIZE) {
          const chunk = modIds.slice(i, i + CHUNK_SIZE);
          try {
            const jsonStr = await invoke<string>('fetch_modrinth_api', {
              url: `https://api.modrinth.com/v2/projects?ids=${encodeURIComponent(JSON.stringify(chunk))}`
            });
            const chunkProjects: any[] = JSON.parse(jsonStr);
            projects.push(...chunkProjects);
          } catch (err) {
            console.warn(`Failed to fetch project chunk ${i / CHUNK_SIZE}:`, err);
          }
        }
        if (projects.length === 0) return;
        
        const dataMap = new Map<string, MrItem & { game_versions?: string[] }>();
        
        for (const project of projects) {
          const gallery = project.gallery ?? [];
          const galleryUrls = gallery.map((g: any) => g.url).filter(Boolean);
          const featuredImage = gallery.find((g: any) => g.featured)?.url;
          
          let author: string | undefined = undefined;
          
          if (project.organization) {
            try {
              const { resolveOrganizationName } = await import('../store');
              const orgName = await resolveOrganizationName(project.id);
              if (orgName) author = orgName;
            } catch {}
          }
          
          if (!author) {
            if (project.author) {
              author = project.author;
            } else if (project.team && Array.isArray(project.team) && project.team.length > 0) {
              author = project.team[0].user?.username || project.team[0].username;
            } else if (project.owner) {
              author = project.owner;
            }
            
            if (!author) {
              try {
                const members = await apiFetch<any[]>(`/project/${project.id}/members`);
                if (members) {
                  const owner = members.find((m: any) => m.role === 'Owner' || m.is_owner);
                  if (owner && owner.user) author = owner.user.username;
                  else if (members.length > 0 && members[0].user) author = members[0].user.username;
                }
              } catch {}
            }
          }
          
          const dl = project.downloads ?? 0;
          const follows = project.followers ?? 0;
          
          dataMap.set(project.id, {
            id: project.id, name: project.title, desc: project.description,
            iconUrl: project.icon_url, loaders: project.loaders || [],
            dl: dl >= 1_000_000 ? (dl / 1_000_000).toFixed(1) + 'M' : (dl >= 1000 ? (dl / 1000).toFixed(0) + 'k' : String(dl)),
            r: follows >= 1000 ? (follows / 1000).toFixed(1) + 'k' : String(follows),
            type: 'mod', game_versions: project.game_versions || [],
            featured_image: featuredImage ?? project.featured_gallery ?? (galleryUrls.length > 0 ? galleryUrls[0] : undefined),
            gallery: galleryUrls.length > 0 ? galleryUrls : undefined, author: author,
          });
        }
        
        setInstalledModsData(dataMap);
      } catch (err) {
        console.error('Failed to load installed mods data:', err);
      }
    };
    
    loadModsData();
  }, [selInst?.installedMods, activeTab]);

  // ──────── Effect: check for updates on installed mods ────────────────────
  // Runs whenever installed mods change, regardless of active tab,
  // so the badge count on the Updates tab is always up-to-date.
  React.useEffect(() => {
    if (!selInst) {
      setUpdatesInfo(new Map());
      setUpdateCount('mods', 0);
      return;
    }

    const installedMods = selInst.installedMods.filter(m => !m.type || m.type === 'mod');
    if (installedMods.length === 0) {
      setUpdatesInfo(new Map());
      return;
    }

    let cancelled = false;
    setUpdatesLoading(true);

    (async () => {
      const newInfo = new Map<string, { installedVer: string; latestVer: string; latestVersion: any; isUpdating: boolean }>();

      for (const mod of installedMods) {
        if (cancelled) break;
        if (mod.id.startsWith('file_')) continue; // skip unknown mods
        // NOTE: do NOT skip disabled mods — they can still have updates
        
        const installedVer = mod.ver || extractVersionFromFilename(mod.filename || '') || '';

        // Get versions from API
        try {
          const versions = await apiFetch<any[]>('/project/' + mod.id + '/version');
          if (!versions || versions.length === 0) continue;

          const compatibleVersion = findCompatibleVersion(versions, selInst?.loader, selInst?.version, 'mod');
          if (!compatibleVersion) continue;

          const latestVer = compatibleVersion.version_number;

          // Use proper semver comparison that strips MC version suffixes
          const needsUpdate = isVersionNewer(installedVer, latestVer);
          
          if (needsUpdate) {
            newInfo.set(mod.id, {
              installedVer,
              latestVer,
              latestVersion: compatibleVersion,
              isUpdating: false,
            });
          }
        } catch (err) {
          console.warn(`Failed to check updates for ${mod.name}:`, err);
        }
      }

      if (!cancelled) {
        setUpdatesInfo(newInfo);
        setUpdateCount('mods', newInfo.size);
        setUpdatesLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [selInst?.installedMods, installedModsData, activeTab, selInst?.loader, selInst?.version]);

  // ──────── handleUpdate: update a single mod ─────────────────────────────
  async function handleSingleUpdate(modId: string, item: MrItem) {
    if (!selInst) return;

    const updateData = updatesInfo.get(modId);
    if (!updateData || updateData.isUpdating) return;

    // Mark as updating in UI
    setUpdatesInfo(prev => {
      const next = new Map(prev);
      next.set(modId, { ...next.get(modId)!, isUpdating: true });
      return next;
    });

    const pctMap = new Map<string, number>();
    pctMap.set(modId, 0);
    setInstallingMod(modId, true);
    setInstallProgress(modId, 0);

    try {
      const latestVersion = updateData.latestVersion;
      const primaryFile = latestVersion.files?.find((f: any) => f.primary) || latestVersion.files?.[0];
      if (!primaryFile) throw new Error('No download file found');

      // Get the old filename
      const oldMod = selInst.installedMods.find(m => m.id === modId && (!m.type || m.type === 'mod'));
      const oldFilename = oldMod?.filename;

      // Simulate progress
      let p = 0;
      const pi = setInterval(() => {
        p += Math.random() * 8 + 3;
        if (p >= 85) p = 85;
        setInstallProgress(modId, p);
      }, 150);

      // Download the new version
      const { invoke } = await import('@tauri-apps/api/core');
      const result = await invoke('download_mod', {
        url: primaryFile.url,
        instanceId: selInst.id.toString(),
        instanceName: selInst.name,
        modType: 'mod',
        filename: primaryFile.filename,
        buildPath: selInst.buildPath || gameDir || null,
      });
      clearInterval(pi);
      console.log('✅ Update download result:', result);

      // Delete old file if different
      if (oldFilename && oldFilename !== primaryFile.filename) {
        try {
          await invoke('delete_mod', {
            instanceId: selInst.id.toString(),
            instanceName: selInst.name,
            modType: 'mod',
            filename: oldFilename,
            buildPath: selInst.buildPath || gameDir || null,
          });
          console.log('✅ Deleted old file:', oldFilename);
        } catch (err) {
          console.warn('Could not delete old file:', err);
        }
      }

      setInstallProgress(modId, 100);

      // Update the instance mod list
      const updatedMods = selInst.installedMods
        .filter(m => m.id !== modId || (m.type && m.type !== 'mod'))
        .concat({
          id: item.id,
          name: item.name,
          loader: latestVersion.loaders?.[0] || item.loaders?.[0] || '',
          iconUrl: item.iconUrl,
          desc: item.desc,
          ver: latestVersion.version_number,
          filename: primaryFile.filename,
          downloadUrl: primaryFile.url,
          type: 'mod',
          author: item.author,
        });

      updateInstance(selInst.id, { installedMods: updatedMods });

      addHistory({
        id: Date.now(),
        action: 'install',
        modId: item.id,
        modName: item.name,
        modIcon: item.iconUrl,
        instId: selInst.id,
        instName: selInst.name,
        ver: latestVersion.version_number,
        date: new Date().toISOString(),
      });

      toast(`Updated ${item.name} to ${latestVersion.version_number}`, "success");

      // Remove from updates list
      setUpdatesInfo(prev => {
        const next = new Map(prev);
        next.delete(modId);
        return next;
      });

      setTimeout(() => {
        setInstallingMod(modId, false);
        setInstallProgress(modId, 0);
      }, 1500);
    } catch (err) {
      console.error(`Failed to update ${item.name}:`, err);
      toast(`Failed to update ${item.name}: ${err}`, "warn");

      setUpdatesInfo(prev => {
        const next = new Map(prev);
        if (next.has(modId)) {
          next.set(modId, { ...next.get(modId)!, isUpdating: false });
        }
        return next;
      });
      setTimeout(() => {
        setInstallingMod(modId, false);
        setInstallProgress(modId, 0);
      }, 800);
    }
  }

// Форматирование чисел (например, 1500000 -> "1.5M")
  function formatNumber(num: number): string {
    if (num >= 1000000) {
      return (num / 1000000).toFixed(1) + 'M';
    }
    if (num >= 1000) {
      return (num / 1000).toFixed(1) + 'k';
    }
    return num.toString();
  }

  // Парсинг чисел из строк (например, "152.2M" -> 152200000)
  function parseDownloads(str: string): number {
    const match = str.match(/([\d.]+)([MKmk]?)/);
    if (!match) return 0;
    
    const num = parseFloat(match[1]);
    const suffix = match[2].toUpperCase();
    
    if (suffix === 'M') return num * 1000000;
    if (suffix === 'K') return num * 1000;
    return num;
  }

  // Получаем все установленные моды с данными из API
  const allInstalledMods = React.useMemo(() => {
    if (!selInst) return [];
    
    console.log('🔄 Rebuilding allInstalledMods, installedModsData size:', installedModsData.size);
    
    return selInst.installedMods
      .filter(m => !m.type || m.type === 'mod')
      .map(mod => {
        // Если есть данные из API, используем их
        const apiData = installedModsData.get(mod.id);
        if (apiData) {
          // Приоритет: dl/r из items (search API), если мод там есть — 
          // это гарантирует одинаковые значения с All Mods вкладкой
          const searchItem = items.find(i => i.id === mod.id);
          const result = { ...apiData } as MrItem;
          if (searchItem) {
            result.dl = searchItem.dl;
            result.r = searchItem.r;
            result.desc = searchItem.desc;
          }
          console.log(`✅ Using API data for ${mod.name}, author: ${result.author || 'NOT FOUND'}, dl: ${result.dl}, r: ${result.r}`);
          return result;
        }
        
        // Ищем в items (результатах поиска) — там всегда актуальные dl/r
        const searchItem = items.find(i => i.id === mod.id);
        
        console.log(`💾 Using saved data for ${mod.name}, author: ${mod.author || 'NOT FOUND'}, dl from search: ${searchItem?.dl || 'N/A'}`);
        return {
          id: mod.id,
          name: mod.name,
          desc: searchItem?.desc ?? mod.desc ?? '',
          iconUrl: mod.iconUrl,
          loaders: mod.loader ? [mod.loader] : [],
          ver: mod.ver,
          // Используем dl/r/desc из search API (items) если доступно, иначе из сохранённых данных
          dl: searchItem?.dl ?? mod.dl,
          r: searchItem?.r ?? mod.r,
          type: 'mod',
          author: mod.author
        } as MrItem;
      });
  }, [selInst?.installedMods, installedModsData, items]);


  // ──────── handleUpdateAll: update all available mods ─────────────────────
  async function handleUpdateAll() {
    if (!selInst) return;
    
    const updatableMods = allInstalledMods.filter(m => updatesInfo.has(m.id));
    if (updatableMods.length === 0) {
      toast("No updates available", "info");
      return;
    }

    setUpdateProgress({ current: 0, total: updatableMods.length, modName: '' });
    
    for (let i = 0; i < updatableMods.length; i++) {
      const mod = updatableMods[i];
      setUpdateProgress({ current: i + 1, total: updatableMods.length, modName: mod.name });
      await handleSingleUpdate(mod.id, mod);
    }

    setUpdateProgress(null);
    toast(`Updated all ${updatableMods.length} mods`, "success");
  }

  // Функция для установки зависимостей
  async function installDependencies(item: MrItem, installedMods: any[]): Promise<ModDependency[]> {
    console.log(`🔗 Checking dependencies for ${item.name}...`);
    
    try {
      // Получаем зависимости из API
      let dependencies = await getProjectDependencies(item.id, selInst?.loader, selInst?.version);
      
      // Если API не вернул зависимости, используем известные зависимости
      if (dependencies.length === 0) {
        const knownDeps = getKnownDependencies(item.id, item.name);
        if (knownDeps.length > 0) {
          console.log(`📚 Using known dependencies for ${item.name}:`, knownDeps);
          
          // Получаем информацию о известных зависимостях
          const knownDependencies = await Promise.all(
            knownDeps.map(async (depId) => {
              try {
                const response = await fetch(`https://api.modrinth.com/v2/project/${depId}`);
                if (!response.ok) return null;
                
                const projectData = await response.json();
                return {
                  id: projectData.id,
                  name: projectData.title,
                  slug: projectData.slug,
                  description: projectData.description,
                  icon_url: projectData.icon_url,
                  loaders: projectData.loaders || [],
                  dependency_type: 'required' as const,
                  isAlreadyInstalled: false
                } as ModDependency;
              } catch (err) {
                console.error(`Failed to fetch known dependency ${depId}:`, err);
                return null;
              }
            })
          );
          
          dependencies = knownDependencies.filter(dep => dep !== null) as ModDependency[];
        }
      }
      
      if (dependencies.length === 0) {
        console.log(`✅ No dependencies found for ${item.name}`);
        return [];
      }
      
      // Проверяем, какие зависимости уже установлены
      const checkedDependencies = checkInstalledDependencies(dependencies, installedMods);
      const toInstall = getDependenciesToInstall(checkedDependencies);
      
      if (toInstall.length === 0) {
        console.log(`✅ All dependencies already installed for ${item.name}`);
        return [];
      }
      
      console.log(`📦 Installing ${toInstall.length} dependencies:`, toInstall.map(d => d.name));
      
      // Показываем уведомление пользователю
      toast(`Installing ${toInstall.length} dependencies for ${item.name}...`, "info");
      
      const installedDependencies: ModDependency[] = [];
      
      // Устанавливаем каждую зависимость
      for (const dependency of toInstall) {
        try {
          console.log(`📥 Installing dependency: ${dependency.name}`);
          
          // Получаем версии зависимости через Rust-прокси (избегаем CORS/зависаний в WebView)
          const versions = await apiFetch<any[]>('/project/' + dependency.id + '/version');
          if (!versions || versions.length === 0) {
            console.error(`Failed to fetch versions for dependency ${dependency.name}`);
            toast(`Skipped dependency ${dependency.name} (no versions found)`, "warn");
            continue;
          }
          
          const compatibleVersion = findCompatibleVersion(versions, selInst?.loader, selInst?.version, 'mod');
          
          if (!compatibleVersion) {
            console.error(`No compatible version found for dependency ${dependency.name}`);
            toast(`Skipped dependency ${dependency.name} (no compatible version)`, "warn");
            continue;
          }
          
          const primaryFile = compatibleVersion.files?.find((f: any) => f.primary) || compatibleVersion.files?.[0];
          if (!primaryFile) {
            console.error(`No download file found for dependency ${dependency.name}`);
            continue;
          }
          
          // Скачиваем зависимость
          const { invoke } = await import('@tauri-apps/api/core');
          await invoke('download_mod', {
            url: primaryFile.url,
            instanceId: selInst!.id.toString(),
            instanceName: selInst!.name,
            modType: 'mod',
            filename: primaryFile.filename,
            buildPath: selInst!.buildPath || gameDir || null
          });
          
          // Добавляем в список установленных
          const dependencyMod = {
            id: dependency.id,
            name: dependency.name,
            loader: compatibleVersion.loaders?.[0] ?? selInst?.loader ?? "fabric",
            iconUrl: dependency.icon_url,
            desc: dependency.description,
            ver: compatibleVersion.version_number,
            filename: primaryFile.filename,
            downloadUrl: primaryFile.url,
            type: 'mod',
            author: dependency.name // Для зависимостей используем имя проекта как автора
          };
          
          updateInstance(selInst!.id, {
            installedMods: [...selInst!.installedMods, dependencyMod]
          });
          
          addHistory({
            id: Date.now() + Math.random(), // Уникальный ID
            action: "install",
            modId: dependency.id,
            modName: dependency.name,
            modIcon: dependency.icon_url,
            instId: selInst!.id,
            instName: selInst!.name,
            ver: compatibleVersion.version_number,
            date: new Date().toISOString()
          });
          
          installedDependencies.push(dependency);
          console.log(`✅ Installed dependency: ${dependency.name}`);
          
        } catch (err) {
          console.error(`Failed to install dependency ${dependency.name}:`, err);
          toast(`Failed to install dependency ${dependency.name}`, "warn");
        }
      }
      
      if (installedDependencies.length > 0) {
        toast(`Installed ${installedDependencies.length} dependencies: ${installedDependencies.map(d => d.name).join(', ')}`, "success");
      }
      
      return installedDependencies;
      
    } catch (err) {
      console.error('Failed to install dependencies:', err);
      return [];
    }
  }

  async function handleInstall(item: MrItem) {
    if (!selInst) { toast("Select an instance first", "warn"); return; }
    
    // Отладочная информация о модах в инстансе
    console.log('📋 Current installed mods:', selInst.installedMods.map(m => ({
      id: m.id,
      name: m.name,
      filename: m.filename,
      hasFilename: !!m.filename,
      type: m.type || 'mod'
    })));
    
    // Проверяем, есть ли файл в папке
    const foundFile = hasFileInFolder(item);
    
    if (isInstalled(item.id)) {
      // Удаление мода
      const modToRemove = selInst.installedMods.find((m) => m.id === item.id && (!m.type || m.type === 'mod'));
      console.log('🗑️ Attempting to remove mod:', {
        modId: item.id,
        modName: item.name,
        modToRemove: modToRemove,
        hasFilename: !!modToRemove?.filename
      });
      
      if (modToRemove?.filename) {
        try {
          console.log('🗑️ Deleting mod file:', modToRemove.filename);
          console.log('🗑️ Mod details:', {
            id: modToRemove.id,
            name: modToRemove.name,
            filename: modToRemove.filename,
            type: modToRemove.type || 'mod'
          });
          console.log('🗑️ Instance details:', {
            id: selInst.id,
            name: selInst.name,
            buildPath: selInst.buildPath || gameDir || null
          });
          
          const { invoke } = await import('@tauri-apps/api/core');
          const result = await invoke('delete_mod', {
            instanceId: selInst.id.toString(),
            instanceName: selInst.name,
            modType: 'mod',
            filename: modToRemove.filename,
            buildPath: selInst.buildPath || gameDir || null
          });
          console.log('✅ Mod file deletion result:', result);
          
          // Проверяем, действительно ли файл удален
          try {
            const isDeleted = await invoke('verify_file_deleted', {
              instanceId: selInst.id.toString(),
              instanceName: selInst.name,
              modType: 'mod',
              filename: modToRemove.filename,
              buildPath: selInst.buildPath || gameDir || null
            });
            
            if (isDeleted) {
              console.log('✅ Confirmed: file successfully deleted');
              // Удаляем файл из foundFiles
              setFoundFiles(prev => {
                const newSet = new Set(prev);
                newSet.delete(modToRemove.filename);
                return newSet;
              });
              toast(`File deleted: ${result}`, "success");
            } else {
              console.error('❌ CRITICAL: File still exists after deletion!');
              toast(`WARNING: File deletion failed - file still exists`, "warn");
            }
          } catch (verifyErr) {
            console.warn('⚠️ Could not verify file deletion:', verifyErr);
            toast(`File deleted: ${result}`, "success");
          }
        } catch (err) {
          console.error('❌ Failed to delete mod file:', err);
          toast(`Failed to delete mod file: ${err}`, "warn");
          // Не прерываем выполнение - удаляем из списка в любом случае
        }
      } else {
        // Попытаться найти файл по имени мода
        const foundFile = hasFileInFolder(item);
        if (foundFile) {
          try {
            console.log('🔍 Found file by mod name, attempting to delete:', foundFile);
            const { invoke } = await import('@tauri-apps/api/core');
            const result = await invoke('delete_mod', {
              instanceId: selInst.id.toString(),
              instanceName: selInst.name,
              modType: 'mod',
              filename: foundFile,
              buildPath: selInst.buildPath || gameDir || null
            });
            console.log('✅ Mod file deletion result:', result);
            
            // Проверяем, действительно ли файл удален
            try {
              const isDeleted = await invoke('verify_file_deleted', {
                instanceId: selInst.id.toString(),
                instanceName: selInst.name,
                modType: 'mod',
                filename: foundFile,
                buildPath: selInst.buildPath || gameDir || null
              });
              
              if (isDeleted) {
                console.log('✅ Confirmed: found file successfully deleted');
                // Удаляем файл из foundFiles
                setFoundFiles(prev => {
                  const newSet = new Set(prev);
                  newSet.delete(foundFile);
                  return newSet;
                });
                toast(`File deleted: ${result}`, "success");
              } else {
                console.error('❌ CRITICAL: Found file still exists after deletion!');
                toast(`WARNING: File deletion failed - file still exists`, "warn");
              }
            } catch (verifyErr) {
              console.warn('⚠️ Could not verify found file deletion:', verifyErr);
              toast(`File deleted: ${result}`, "success");
            }
          } catch (err) {
            console.error('❌ Failed to delete found file:', err);
            toast(`Failed to delete file: ${err}`, "warn");
          }
        } else {
          console.warn('⚠️ No filename found for mod and no file found in folder');
          console.warn('⚠️ Mod details:', {
            id: item.id,
            name: item.name,
            modToRemove: modToRemove
          });
          toast(`Warning: Mod file not deleted (no filename stored)`, "warn");
        }
      }
      updateInstance(selInst.id, { installedMods: selInst.installedMods.filter((m) => m.id !== item.id || (m.type && m.type !== 'mod')) });
      toast(`Removed ${item.name}`, "info");
    } else if (foundFile) {
      // Файл найден в папке - просто добавляем в список без скачивания
      console.log('📁 File found in folder, adding to tracked:', foundFile);
      updateInstance(selInst.id, {
        installedMods: [...selInst.installedMods, { 
          id: item.id, 
          name: item.name, 
          loader: item.loaders?.[0] ?? "fabric", 
          iconUrl: item.iconUrl, 
          desc: item.desc, 
          ver: item.ver,
          filename: foundFile,
          type: 'mod',
          author: item.author
        }]
      });
      addHistory({ 
        id: Date.now(), 
        action: "install", 
        modId: item.id, 
        modName: item.name, 
        modIcon: item.iconUrl, 
        instId: selInst.id, 
        instName: selInst.name, 
        ver: item.ver ?? "", 
        date: new Date().toISOString() 
      });
      toast(`Added ${item.name} to tracked mods`, "success");
    } else {
      // Установка мода - показываем прогресс-бар
      setInstallingMod(item.id, true);
      setInstallProgress(item.id, 0);
      
      // Симуляция прогресса во время загрузки
      let progressVal = 0;
      const progressInterval = setInterval(() => {
        progressVal += Math.random() * 8 + 3;
        if (progressVal >= 85) progressVal = 85;
        setInstallProgress(item.id, progressVal);
      }, 150);
      
      try {
        console.log('🔍 Fetching version info for quick install:', item.id);
        
        // Сначала устанавливаем зависимости
        await installDependencies(item, selInst.installedMods);
        
        // Получаем обновленный список модов после установки зависимостей
        const currentInstance = instances.find(i => i.id === selInst.id);
        if (!currentInstance) {
          throw new Error('Instance not found after dependency installation');
        }
        
        // Получаем информацию о проекте для получения версий через Rust-прокси
        const versions = await apiFetch<any[]>('/project/' + item.id + '/version');
        if (!versions || versions.length === 0) throw new Error('No versions available');
        
        console.log('📋 Available versions:', versions.length);
        
        // Ищем совместимую версию
        const compatibleVersion = findCompatibleVersion(versions, selInst?.loader, selInst?.version, 'mod');
        if (!compatibleVersion) {
          const availableLoaders = Array.from(new Set(versions.flatMap((v: any) => v.loaders ?? [])));
          const availableVersions = Array.from(new Set(versions.flatMap((v: any) => v.game_versions ?? [])));
          
          throw new Error(`Нет совместимых версий для ${selInst?.loader} ${selInst?.version}. Доступные версии: ${availableVersions.slice(0, 5).join(', ')}${availableVersions.length > 5 ? '...' : ''} для ${availableLoaders.join(', ')}`);
        }
        
        const primaryFile = compatibleVersion.files?.find((f: any) => f.primary) || compatibleVersion.files?.[0];
        
        if (!primaryFile) {
          throw new Error('No download file found');
        }
        
        console.log('📥 Downloading:', primaryFile.filename);
        
        // Скачиваем файл
        const { invoke } = await import('@tauri-apps/api/core');
        const result = await invoke('download_mod', {
          url: primaryFile.url,
          instanceId: selInst.id.toString(),
          instanceName: selInst.name,
          modType: item.type || 'mod',
          filename: primaryFile.filename,
          buildPath: selInst.buildPath || gameDir || null
        });
        
        clearInterval(progressInterval);
        console.log('✅ Quick install complete, file path:', result);
        console.log('📝 Filename:', primaryFile.filename);
        
        // Проверяем что файл действительно существует перед обновлением UI
        const fileExists = await invoke('check_mod_exists', {
          instanceId: selInst.id.toString(),
          instanceName: selInst.name,
          modType: item.type || 'mod',
          filename: primaryFile.filename,
          buildPath: selInst.buildPath || gameDir || null
        });
        
        console.log('🔍 File exists check:', fileExists);
        
        if (!fileExists) {
          console.error('❌ File was not created on disk!');
          setInstallingMod(item.id, false);
          setInstallProgress(item.id, 0);
          toast(`Failed to save file: ${primaryFile.filename}`, "error");
          return;
        }
        
        setInstallProgress(item.id, 100);
        
        // Даем файлу время "устояться" на диске перед обновлением UI
        await new Promise(resolve => setTimeout(resolve, 100));
        
        // Финальная проверка через 2 секунды
        setTimeout(async () => {
          const stillExists = await invoke('check_mod_exists', {
            instanceId: selInst.id.toString(),
            instanceName: selInst.name,
            modType: item.type || 'mod',
            filename: primaryFile.filename,
            buildPath: selInst.buildPath || gameDir || null
          });
          console.log('🔍 File still exists after 2 seconds:', stillExists);
          if (!stillExists) {
            console.error('❌ FILE WAS DELETED AFTER DOWNLOAD!');
          }
        }, 2000);
        
        // Обновляем foundFiles чтобы мод сразу показывался как установленный
        setFoundFiles(prev => new Set([...prev, primaryFile.filename]));
        
        // Добавляем в список установленных с информацией о файле
        updateInstance(selInst.id, {
          installedMods: [...currentInstance.installedMods, { 
            id: item.id, 
            name: item.name, 
            loader: item.loaders?.[0] ?? "fabric", 
            iconUrl: item.iconUrl, 
            desc: item.desc, 
            ver: compatibleVersion.version_number,
            filename: primaryFile.filename,
            downloadUrl: primaryFile.url,
            type: 'mod',
            author: item.author
          }]
        });
        addHistory({ 
          id: Date.now(), 
          action: "install", 
          modId: item.id, 
          modName: item.name, 
          modIcon: item.iconUrl, 
          instId: selInst.id, 
          instName: selInst.name, 
          ver: compatibleVersion.version_number ?? "", 
          date: new Date().toISOString() 
        });
        toast(`Installed ${item.name}`, "success");
        
        // Держим 100% видимым 1.5 секунды, потом скрываем
        setTimeout(() => {
          setInstallingMod(item.id, false);
          setInstallProgress(item.id, 0);
        }, 1500);
      } catch (err) {
        clearInterval(progressInterval);
        console.error('❌ Quick install failed:', err);
        toast(`Failed to install: ${err}`, "warn");
        setTimeout(() => {
          setInstallingMod(item.id, false);
          setInstallProgress(item.id, 0);
        }, 800);
      }
    }
  }
  // Применяем поиск для вкладки "all" через API
  React.useEffect(() => {
    if (activeTab === "all") {
      setQuery(searchQuery);
    }
  }, [searchQuery, activeTab, setQuery]);

  // Фильтруем и сортируем в зависимости от активной вкладки
  const { displayItems, totalItems, currentPage, setCurrentPage } = React.useMemo(() => {
    if (activeTab === "installed") {
      // Для Installed используем локальные данные
      let installed = [...allInstalledMods];
      
      // Применяем локальный поиск для installed модов
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase().trim();
        installed = installed.filter(mod => {
          // Поиск по имени
          if (mod.name.toLowerCase().includes(query)) return true;
          
          // Поиск по описанию
          if (mod.desc && mod.desc.toLowerCase().includes(query)) return true;
          
          return false;
        });
      }
      
      // Применяем фильтры из FilterPanel
      if (state.facets && state.facets.length > 0) {
        // Собираем все фильтры
        const allFacets = state.facets.flat();
        
        // Фильтр по loader (fabric, forge, neoforge, quilt)
        const loaderFacets = allFacets
          .filter(f => f.startsWith('categories:'))
          .map(f => f.replace('categories:', ''))
          .filter(l => ['fabric', 'forge', 'neoforge', 'quilt'].includes(l));
        
        if (loaderFacets.length > 0) {
          // Мод должен поддерживать ВСЕ выбранные лоадеры
          installed = installed.filter(mod => 
            mod.loaders && loaderFacets.every(selectedLoader => 
              mod.loaders!.some(modLoader => modLoader.toLowerCase() === selectedLoader.toLowerCase())
            )
          );
        }
        
        // Фильтр по категориям (performance, technology, etc.)
        const categoryFacets = allFacets
          .filter(f => f.startsWith('categories:'))
          .map(f => f.replace('categories:', ''))
          .filter(c => !['fabric', 'forge', 'neoforge', 'quilt'].includes(c));
        
        if (categoryFacets.length > 0) {
          installed = installed.filter(mod => 
            mod.categories && mod.categories.some(c => categoryFacets.includes(c.toLowerCase()))
          );
        }
        
        // Фильтр по версии Minecraft
        const versionFacets = allFacets
          .filter(f => f.startsWith('versions:'))
          .map(f => f.replace('versions:', ''));
        
        if (versionFacets.length > 0) {
          installed = installed.filter(mod => {
            // Получаем данные из API для этого мода
            const apiData = installedModsData.get(mod.id);
            if (!apiData || !apiData.game_versions) return false;
            
            // Проверяем, поддерживает ли мод хотя бы одну из выбранных версий
            return versionFacets.some(v => apiData.game_versions!.includes(v));
          });
        }
      }
      
      // Применяем сортировку
      // Сначала проверяем локальную сортировку (sortBy), затем сортировку из FilterPanel (state.sort)
      console.log('Sorting installed mods, state.sort:', state.sort, 'sortBy:', sortBy);
      
      if (sortBy === "Name A-Z") {
        console.log('Sorting by Name A-Z');
        installed.sort((a, b) => a.name.localeCompare(b.name));
      } else if (sortBy === "Name Z-A") {
        console.log('Sorting by Name Z-A');
        installed.sort((a, b) => b.name.localeCompare(a.name));
      } else if (state.sort === "downloads") {
        console.log('Sorting by downloads');
        installed.sort((a, b) => {
          const aDownloads = parseDownloads(a.dl || '0');
          const bDownloads = parseDownloads(b.dl || '0');
          console.log(`${a.name}: ${a.dl} (${aDownloads}) vs ${b.name}: ${b.dl} (${bDownloads})`);
          return bDownloads - aDownloads;
        });
      } else if (state.sort === "follows") {
        console.log('Sorting by follows');
        installed.sort((a, b) => {
          const aFollows = parseDownloads(a.r || '0');
          const bFollows = parseDownloads(b.r || '0');
          return bFollows - aFollows;
        });
      }
      // Для "newest" и "updated" у нас нет данных в установленных модах
      
      console.log('Sorted installed mods:', installed.map(m => ({ name: m.name, dl: m.dl, r: m.r })));
      
      // Пагинация
      const start = localPage * effectivePerPage;
      const end = start + effectivePerPage;
      const paginatedItems = installed.slice(start, end);
      
      return {
        displayItems: paginatedItems,
        totalItems: installed.length,
        currentPage: localPage,
        setCurrentPage: setLocalPage,
      };
    } else if (activeTab === "updates") {
      // Показываем только моды, для которых есть обновления
      let updatable = allInstalledMods.filter(mod => updatesInfo.has(mod.id));
      
      // Применяем локальный поиск
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase().trim();
        updatable = updatable.filter(mod => {
          if (mod.name.toLowerCase().includes(query)) return true;
          if (mod.desc && mod.desc.toLowerCase().includes(query)) return true;
          return false;
        });
      }
      
      // Применяем сортировку
      if (sortBy === "Name A-Z") {
        updatable.sort((a, b) => a.name.localeCompare(b.name));
      } else if (sortBy === "Name Z-A") {
        updatable.sort((a, b) => b.name.localeCompare(a.name));
      }
      
      // Пагинация
      const start = (localPage) * effectivePerPage;
      const end = start + effectivePerPage;
      const paginatedItems = updatable.slice(start, end);
      
      return {
        displayItems: paginatedItems,
        totalItems: updatable.length,
        currentPage: localPage,
        setCurrentPage: setLocalPage,
      };
    } else if (activeTab === "disabled") {
      // Для Disabled показываем только выключенные моды
      let disabled = allInstalledMods.filter(mod => {
        const installedMod = selInst?.installedMods.find(m => m.id === mod.id && (!m.type || m.type === 'mod'));
        return installedMod?.disabled === true;
      });
      
      // Применяем локальный поиск
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase().trim();
        disabled = disabled.filter(mod => {
          if (mod.name.toLowerCase().includes(query)) return true;
          if (mod.desc && mod.desc.toLowerCase().includes(query)) return true;
          return false;
        });
      }
      
      // Применяем фильтры из FilterPanel
      if (state.facets && state.facets.length > 0) {
        const allFacets = state.facets.flat();
        
        // Фильтр по loader
        const loaderFacets = allFacets
          .filter(f => f.startsWith('categories:'))
          .map(f => f.replace('categories:', ''))
          .filter(l => ['fabric', 'forge', 'neoforge', 'quilt'].includes(l));
        
        if (loaderFacets.length > 0) {
          disabled = disabled.filter(mod => 
            mod.loaders && loaderFacets.every(selectedLoader => 
              mod.loaders!.some(modLoader => modLoader.toLowerCase() === selectedLoader.toLowerCase())
            )
          );
        }
        
        // Фильтр по категориям
        const categoryFacets = allFacets
          .filter(f => f.startsWith('categories:'))
          .map(f => f.replace('categories:', ''))
          .filter(c => !['fabric', 'forge', 'neoforge', 'quilt'].includes(c));
        
        if (categoryFacets.length > 0) {
          disabled = disabled.filter(mod => 
            mod.categories && mod.categories.some(c => categoryFacets.includes(c.toLowerCase()))
          );
        }
        
        // Фильтр по версии Minecraft
        const versionFacets = allFacets
          .filter(f => f.startsWith('versions:'))
          .map(f => f.replace('versions:', ''));
        
        if (versionFacets.length > 0) {
          disabled = disabled.filter(mod => {
            const apiData = installedModsData.get(mod.id);
            if (!apiData || !apiData.game_versions) return false;
            return versionFacets.some(v => apiData.game_versions!.includes(v));
          });
        }
      }
      
      // Применяем сортировку
      if (sortBy === "Name A-Z") {
        disabled.sort((a, b) => a.name.localeCompare(b.name));
      } else if (sortBy === "Name Z-A") {
        disabled.sort((a, b) => b.name.localeCompare(a.name));
      } else if (state.sort === "downloads") {
        disabled.sort((a, b) => {
          const aDownloads = parseDownloads(a.dl || '0');
          const bDownloads = parseDownloads(b.dl || '0');
          return bDownloads - aDownloads;
        });
      } else if (state.sort === "follows") {
        disabled.sort((a, b) => {
          const aFollows = parseDownloads(a.r || '0');
          const bFollows = parseDownloads(b.r || '0');
          return bFollows - aFollows;
        });
      }
      
      // Пагинация
      const start = localPage * effectivePerPage;
      const end = start + effectivePerPage;
      const paginatedItems = disabled.slice(start, end);
      
      return {
        displayItems: paginatedItems,
        totalItems: disabled.length,
        currentPage: localPage,
        setCurrentPage: setLocalPage,
      };
    } else {
      // Для All используем данные из API
      let filtered = [...items];
      
      // Локальная сортировка для Name A-Z и Name Z-A
      if (sortBy === "Name A-Z") {
        filtered.sort((a, b) => a.name.localeCompare(b.name));
      } else if (sortBy === "Name Z-A") {
        filtered.sort((a, b) => b.name.localeCompare(a.name));
      }
      // Для "None" оставляем порядок из API без изменений
      
      return {
        displayItems: filtered,
        totalItems: state.total,
        currentPage: state.page,
        setCurrentPage: setPage,
      };
    }
  }, [activeTab, items, allInstalledMods, sortBy, localPage, state.page, state.total, state.facets, state.sort, effectivePerPage, setPage, searchQuery, updatesInfo]);

  const installedCount = selInst?.installedMods.filter(m => !m.type || m.type === 'mod').length || 0;
  const disabledCount = selInst?.installedMods.filter(m => (!m.type || m.type === 'mod') && m.disabled === true).length || 0;
  const updatesCount = updatesInfo.size;

  // Функция экспорта списка модов
  const exportModList = async () => {
    if (!selInst) {
      toast("No instance selected", "error");
      return;
    }

    const installedMods = selInst.installedMods.filter(m => !m.type || m.type === 'mod');
    
    if (installedMods.length === 0) {
      toast("No mods to export", "info");
      return;
    }

    try {
      // Импортируем Tauri dialog API
      const { save } = await import('@tauri-apps/plugin-dialog');
      const { writeTextFile } = await import('@tauri-apps/plugin-fs');

      // Открываем диалог выбора места сохранения
      const filePath = await save({
        defaultPath: `${selInst.name.replace(/[^a-z0-9]/gi, '_')}_mods.json`,
        filters: [{
          name: 'JSON',
          extensions: ['json']
        }],
        title: 'Export Mod List'
      });

      if (!filePath) {
        // Пользователь отменил сохранение
        return;
      }

      // Создаем JSON с полной информацией
      const modListJson = {
        instance: selInst.name,
        minecraft_version: selInst.version,
        loader: selInst.loader,
        exported_at: new Date().toISOString(),
        mod_count: installedMods.length,
        mods: installedMods.map(mod => {
          const apiData = installedModsData.get(mod.id);
          return {
            id: mod.id,
            name: mod.name,
            filename: mod.filename,
            version: apiData?.ver || mod.ver,
            loaders: apiData?.loaders || [],
            url: `https://modrinth.com/mod/${mod.id}`
          };
        })
      };

      // Сохраняем файл
      await writeTextFile(filePath, JSON.stringify(modListJson, null, 2));

      toast(`Exported ${installedMods.length} mods to ${filePath}`, "success");
    } catch (err) {
      console.error('Failed to export mod list:', err);
      toast("Failed to export mod list", "error");
    }
  };

  // Функция обновления списка модов
  const refreshModList = async () => {
    if (!selInst) return;
    setMoreMenuOpen(false);

    try {
      const { clearApiCache } = await import('../store');
      clearApiCache();

      // Reset pagination
      setPage(0);
      setLocalPage(0);

      // Clear installed mods data to force reload
      setInstalledModsData(new Map());

      // Force-rescan the mods folder and re-sync installed mods
      await forceSyncMods();

      // Force-refresh the search API results for "All Mods" tab
      refresh();

      toast("Mod list refreshed", "success");
    } catch (err) {
      console.error('Failed to refresh mod list:', err);
      toast("Failed to refresh mod list", "error");
    }
  };

  // Функция для переключения состояния мода (включен/выключен)
  async function handleToggle(item: MrItem) {
    if (!selInst) { toast("Select an instance first", "warn"); return; }
    
    const mod = selInst.installedMods.find(m => m.id === item.id && (!m.type || m.type === 'mod'));
    if (!mod || !mod.filename) {
      toast("Mod file not found", "warn");
      return;
    }
    
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      
      // Определяем текущее имя файла с учётом disabled состояния
      const currentFilename = mod.disabled 
        ? `${mod.filename}.disabled` 
        : mod.filename;
      
      // Вызываем команду toggle_mod
      const newDisabledState: boolean = await invoke('toggle_mod', {
        instanceId: selInst.id.toString(),
        instanceName: selInst.name,
        modType: 'mod',
        filename: currentFilename,
        buildPath: selInst.buildPath || gameDir || null
      });
      
      // Обновляем disabled состояние в store (filename остаётся без .disabled)
      const updatedMods = selInst.installedMods.map(m => 
        m.id === item.id && (!m.type || m.type === 'mod')
          ? { ...m, disabled: newDisabledState }
          : m
      );
      
      updateInstance(selInst.id, { installedMods: updatedMods });
      
      toast(newDisabledState ? `Disabled ${item.name}` : `Enabled ${item.name}`, "success");
    } catch (err) {
      console.error('Failed to toggle mod:', err);
      toast(`Failed to toggle mod: ${err}`, "warn");
    }
  }

  return (
    <>
    <style>{`@keyframes spin { 100% { transform: rotate(360deg); } }`}</style>
    <div className="page active" id="pg-mods">
      {/* Header */}
      <div className="mods-page-header">
        {/* Tabs and controls */}
        <div className="mods-page-header-bottom">
          <div className="mods-tabs">
            {TABS.map((tab) => (
              <button
                key={tab.val}
                className={`mods-tab ${activeTab === tab.val ? "active" : ""}`}
                onClick={() => setActiveTab(tab.val)}
              >
                {tab.label}
                {tab.val === "installed" && installedCount > 0 && (
                  <span className="mods-tab-count">{installedCount}</span>
                )}
                {tab.val === "updates" && updatesCount > 0 && (
                  <span className="mods-tab-count updates">{updatesCount}</span>
                )}
                {tab.val === "disabled" && disabledCount > 0 && (
                  <span className="mods-tab-count">{disabledCount}</span>
                )}
              </button>
            ))}
          </div>

          {/* Search bar */}
          <div className="mods-search-wrapper">
            <svg className="mods-search-icon" width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.35-4.35" />
            </svg>
            <input
              type="text"
              className="mods-search-input"
              placeholder="Search mods by name, description, author..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button 
                className="mods-search-clear"
                onClick={() => setSearchQuery("")}
                title="Clear search"
              >
                <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            )}
            </div>

            {/* Update All button for Updates tab */}
            {activeTab === "updates" && updatesCount > 0 && (
              <button
                className="btn btn-accent"
                onClick={handleUpdateAll}
                disabled={!!updateProgress}
                style={{
                  height: 34,
                  padding: "0 16px",
                  borderRadius: 8,
                  border: "none",
                  background: "var(--accent)",
                  color: "#000",
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: updateProgress ? "default" : "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  opacity: updateProgress ? 0.7 : 1,
                  whiteSpace: "nowrap",
                }}
              >
                {updateProgress ? (
                  <>
                    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} style={{ animation: "spin 1s linear infinite" }}>
                      <path d="M21 12a9 9 0 1 1-9-9" />
                    </svg>
                    {updateProgress.current}/{updateProgress.total} {updateProgress.modName}
                  </>
                ) : (
                  <>
                    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
                      <polyline points="23 4 23 10 17 10" />
                      <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                    </svg>
                    Update All ({updatesCount})
                  </>
                )}
              </button>
            )}

            <div className="mods-controls">
              <div className="mods-view-toggle">
              <button 
                className={`mods-view-btn ${viewMode === "grid" ? "active" : ""}`}
                onClick={() => setViewMode("grid")}
                title="Grid view"
              >
                <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                  <rect x="3" y="3" width="7" height="7" rx="1" />
                  <rect x="14" y="3" width="7" height="7" rx="1" />
                  <rect x="3" y="14" width="7" height="7" rx="1" />
                  <rect x="14" y="14" width="7" height="7" rx="1" />
                </svg>
              </button>
              <button 
                className={`mods-view-btn ${viewMode === "list" ? "active" : ""}`}
                onClick={() => setViewMode("list")}
                title="List view"
              >
                <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                  <line x1="8" y1="6" x2="21" y2="6" />
                  <line x1="8" y1="12" x2="21" y2="12" />
                  <line x1="8" y1="18" x2="21" y2="18" />
                  <line x1="3" y1="6" x2="3.01" y2="6" />
                  <line x1="3" y1="12" x2="3.01" y2="12" />
                  <line x1="3" y1="18" x2="3.01" y2="18" />
                </svg>
              </button>
            </div>

            <div className="mods-sort-wrapper">
              <label className="mods-sort-label">Sort by</label>
              <div className="mods-sort-dropdown">
                <button 
                  className="mods-sort-select"
                  onClick={() => setSortDropdownOpen(!sortDropdownOpen)}
                >
                  {sortBy}
                  <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </button>
                {sortDropdownOpen && (
                  <div className="mods-sort-menu">
                    {sortOptions.map((option) => (
                      <button
                        key={option}
                        className={`mods-sort-option ${sortBy === option ? "active" : ""}`}
                        onClick={() => {
                          setSortBy(option);
                          setSortDropdownOpen(false);
                        }}
                      >
                        {option}
                        {sortBy === option && (
                          <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="mods-more-menu-wrapper">
              <button 
                className="btn btn-ghost" 
                title="More options"
                onClick={() => setMoreMenuOpen(!moreMenuOpen)}
              >
                <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                  <circle cx="12" cy="12" r="1" />
                  <circle cx="5" cy="12" r="1" />
                  <circle cx="19" cy="12" r="1" />
                </svg>
              </button>
              
              {moreMenuOpen && (
                <div className="mods-more-menu">
                  <div className="mods-more-section">
                    <div className="mods-more-section-title">Display</div>
                    
                    <button className="mods-more-option" onClick={() => setCompactView(!compactView)}>
                      <div className="mods-more-option-content">
                        <span className="mods-more-option-label">Compact View</span>
                        <span className="mods-more-option-desc">Show more mods in the list</span>
                      </div>
                      <div className={`mods-toggle ${compactView ? "active" : ""}`}>
                        <div className="mods-toggle-thumb" />
                      </div>
                    </button>
                    
                    <button className="mods-more-option" onClick={() => setShowBackgrounds(!showBackgrounds)}>
                      <div className="mods-more-option-content">
                        <span className="mods-more-option-label">Show Backgrounds</span>
                        <span className="mods-more-option-desc">Display mod backgrounds</span>
                      </div>
                      <div className={`mods-toggle ${showBackgrounds ? "active" : ""}`}>
                        <div className="mods-toggle-thumb" />
                      </div>
                    </button>
                  </div>
                  
                  <div className="mods-more-section">
                    <div className="mods-more-section-title">Other</div>
                    
                    <button className="mods-more-option" onClick={exportModList}>
                      <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                        <polyline points="7 10 12 15 17 10" />
                        <line x1="12" y1="15" x2="12" y2="3" />
                      </svg>
                      <div className="mods-more-option-content">
                        <span className="mods-more-option-label">Export Mod List</span>
                        <span className="mods-more-option-desc">Save mod list to file</span>
                      </div>
                    </button>
                    
                    <button className="mods-more-option" onClick={refreshModList}>
                      <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                        <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
                        <path d="M21 3v5h-5" />
                      </svg>
                      <div className="mods-more-option-content">
                        <span className="mods-more-option-label">Refresh List</span>
                        <span className="mods-more-option-desc">Reload mods from sources</span>
                      </div>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Mods Grid */}
      <div className={`mods-grid ${viewMode === "list" ? "mods-list" : ""}`}>
        {loading && activeTab === "all" ? <SkeletonGrid count={effectivePerPage} /> :
         error ? <div style={{ color: "var(--red)", padding: 20, gridColumn: "1/-1" }}>⚠ {error}</div> :
         !displayItems.length ? (
           <div style={{ color: "var(--text-muted)", padding: 40, gridColumn: "1/-1", textAlign: "center" }}>
             {activeTab === "updates" && updatesLoading ? "Checking for updates..." :
              activeTab === "updates" && updatesInfo.size === 0 && !updatesLoading ? "All mods are up to date!" :
              activeTab === "installed" ? "No mods installed yet." : "No mods found."}
           </div>
         ) :
         displayItems.map((item) => {
           // Get update info for Updates tab
           const updateData = updatesInfo.get(item.id);
           const isCurrentlyUpdating = updateData?.isUpdating || false;
           const hasUpdate = !!updateData && activeTab === "updates";
           const mod = selInst?.installedMods.find(m => m.id === item.id && (!m.type || m.type === 'mod'));
           const isDisabled = mod?.disabled || false;
           
           return (
             <ModCard 
               key={item.id} 
               item={item} 
               installed={isInstalled(item.id) && !hasUpdate}
               onInstall={() => hasUpdate ? handleSingleUpdate(item.id, item) : handleInstall(item)}
               onClick={() => openModDetail(item, "mods", currentPage)}
               compactView={compactView}
               showBackgrounds={showBackgrounds}
               disabled={isDisabled}
               onToggle={isInstalled(item.id) ? () => handleToggle(item) : undefined}
             />
           );
         })}
      </div>

      {/* Pagination */}
      <div style={{ marginTop: "auto" }}>
        <Pagination page={currentPage} total={totalItems} perPage={effectivePerPage} onPage={setCurrentPage} />
      </div>
    </div>
    </>
  );
}

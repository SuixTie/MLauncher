import React from "react";
import { useStore, MrItem, mrSearch } from "../store";
import { useSearch } from "../hooks/useSearch";
import { useFilterSync } from "../hooks/useFilterSync";
import { ShaderCard, SkeletonGrid, Pagination, PerfCategory, PERF_CATEGORIES, PERF_MAP, getPerfCategory } from "./UI";
import { searchModByFilename, findCompatibleVersion, isVersionNewer } from "../utils/modSearch";
import { getProjectDependencies, checkInstalledDependencies, getDependenciesToInstall, getKnownDependencies, ModDependency } from "../utils/dependencies";
import { invoke } from '@tauri-apps/api/core';

const CDN_API = "https://api.modrinth.com/v2";

async function apiFetch<T = any>(path: string): Promise<T | null> {
  const fullUrl = `${CDN_API}${path}`;
  try {
    const jsonStr = await invoke<string>('fetch_modrinth_api', { url: fullUrl });
    return JSON.parse(jsonStr) as T;
  } catch (err) {
    console.error(`❌ apiFetch failed for ${fullUrl}:`, err);
    return null;
  }
}

function extractVersionFromFilename(filename: string): string {
  const s = filename.replace(/\.(jar|zip)$/i, '');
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
  if (nonMc.length > 0) return nonMc[nonMc.length - 1].ver;
  return allMatches[allMatches.length - 1].ver;
}

const TABS = [
  { label: "All Shaders", val: "all" },
  { label: "Installed", val: "installed" },
  { label: "Updates", val: "updates" },
  { label: "Disabled", val: "disabled" },
];

export default function ShadersPage() {
  const { instances, selectedInstId, perPage, updateInstance, addHistory, openModDetail, toast, gameDir, setInstallingMod, setInstallProgress, setUpdateCount } = useStore();
  
  // Initialize with actual window dimensions so first render is correct
  const getInitialLayout = () => {
    if (typeof window === 'undefined') return { cards: 25, cols: 5 };
    const containerWidth = window.innerWidth - 280;
    const cardMinWidth = 300;
    const gap = 14;
    const cols = Math.max(2, Math.floor((containerWidth + gap) / (cardMinWidth + gap)));
    const containerHeight = window.innerHeight - 300;
    const cardHeight = 144;
    const rows = Math.max(1, Math.floor((containerHeight + gap) / (cardHeight + gap)) + 1);
    return { cards: cols * rows, cols };
  };
  const initialLayout = getInitialLayout();
  const [autoCardsPerPage, setAutoCardsPerPage] = React.useState(initialLayout.cards);
  const [autoColumns, setAutoColumns] = React.useState(initialLayout.cols);
  
  // Always track columns, regardless of auto/manual mode
  React.useLayoutEffect(() => {
    const calculateColumns = () => {
      const containerWidth = window.innerWidth - 280;
      // Shader cards are ~1.5x narrower than mod cards (450/1.5 = 300)
      const cardMinWidth = 300;
      const gap = 14;
      // CSS auto-fill computes cols as floor((containerWidth + gap) / (minmax + gap))
      const cols = Math.max(2, Math.floor((containerWidth + gap) / (cardMinWidth + gap)));
      setAutoColumns(cols);
      if (perPage.shaders === 'auto') {
        const containerHeight = window.innerHeight - 300;
        const cardHeight = 144;
        const rows = Math.max(1, Math.floor((containerHeight + gap) / (cardHeight + gap)) + 1);
        const total = cols * rows;
        // Always keep total as a multiple of columns
        setAutoCardsPerPage(total);
      }
    };
    calculateColumns();
    window.addEventListener('resize', calculateColumns);
    return () => window.removeEventListener('resize', calculateColumns);
  }, [perPage.shaders]);
  
  const effectivePerPage = React.useMemo(() => {
    const raw = perPage.shaders === 'auto' ? autoCardsPerPage : perPage.shaders;
    const cols = Math.max(2, autoColumns);
    // Round down to nearest multiple of columns so no row is incomplete
    const adjusted = Math.floor(raw / cols) * cols;
    return adjusted >= cols ? adjusted : cols;
  }, [perPage.shaders, autoCardsPerPage, autoColumns]);
  
  // ── When perf filter is active, fetch max items and show more per page ──
  const perfFilter = useStore((s) => s.filterState.cats[0] ?? "all");
  
  const { items, loading, error, state, setQuery, setPage, setCat, setSort, setFacets, setPerPage } = useSearch("shader", effectivePerPage);
  useFilterSync(setSort, setFacets, "shader");
  const selInst = instances.find((i) => i.id === selectedInstId);
  const [foundFiles, setFoundFiles] = React.useState<Set<string>>(new Set());
  const [activeTab, setActiveTab] = React.useState("all");
  // When performance filter is active on "all" tab, fetch max items at once for proper client-side filtering
  const apiPerPage = React.useMemo(() => {
    if (perfFilter !== "all" && activeTab === "all") {
      return Math.max(100, effectivePerPage);
    }
    return effectivePerPage;
  }, [perfFilter, effectivePerPage, activeTab]);
  React.useEffect(() => { setPerPage(apiPerPage); }, [apiPerPage, setPerPage]);

  // ── Accumulate ALL shaders when perf filter is active ──────────────────
  const [perfAccumulated, setPerfAccumulated] = React.useState<MrItem[]>([]);
  const [perfAccumulating, setPerfAccumulating] = React.useState(false);
  
  React.useEffect(() => {
    if (activeTab !== "all" || perfFilter === "all") {
      setPerfAccumulated([]);
      setPerfAccumulating(false);
      return;
    }
    
    let cancelled = false;
    setPerfAccumulated([]);
    setPerfAccumulating(true);
    
    (async () => {
      const allItems: MrItem[] = [];
      const BATCH = 100;
      const MAX_PAGES = 10; // 1000 items max — enough to fill perf categories
      const catFacets = state.cat && state.cat !== "All" ? [[`categories:${state.cat.toLowerCase()}`]] : [];
      const allFacets = [...catFacets, ...state.facets];
      const seenIds = new Set<string>();
      
      for (let page = 0; page < MAX_PAGES; page++) {
        if (cancelled) break;
        try {
          const result = await mrSearch("shader", state.query, allFacets, BATCH, page * BATCH, state.sort);
          if (cancelled || result.hits.length === 0) break;
          
          for (const item of result.hits) {
            if (!seenIds.has(item.id)) {
              seenIds.add(item.id);
              allItems.push(item);
            }
          }
          
          if (result.hits.length < BATCH) break; // exhausted results
          
          await new Promise(r => setTimeout(r, 100)); // rate limit breather
        } catch (err) {
          console.warn(`❌ Perf accumulation page ${page} failed:`, err);
          break;
        }
      }
      
      if (!cancelled) {
        setPerfAccumulated(allItems);
        setPerfAccumulating(false);
      }
    })();
    
    return () => { cancelled = true; };
  }, [perfFilter, activeTab, state.query, JSON.stringify(state.facets), state.sort]);
  const [viewMode, setViewMode] = React.useState<"grid" | "list">("grid");
  const [sortBy, setSortBy] = React.useState("None");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [sortDropdownOpen, setSortDropdownOpen] = React.useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = React.useState(false);
  const [compactView, setCompactView] = React.useState(false);
  const [showBackgrounds, setShowBackgrounds] = React.useState(true);
  const [localPage, setLocalPage] = React.useState(0);
  // ── Update checking state ──────────────────────────────────────
  const [updatesInfo, setUpdatesInfo] = React.useState<Map<string, { installedVer: string; latestVer: string; latestVersion: any; isUpdating: boolean }>>(new Map());
  const [updatesLoading, setUpdatesLoading] = React.useState(false);
  const [updateProgress, setUpdateProgress] = React.useState<{ current: number; total: number; modName: string } | null>(null);

  const sortOptions = ["None", "Name A-Z", "Name Z-A"];

  React.useEffect(() => {
    setLocalPage(0);
  }, [activeTab]);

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

  React.useEffect(() => {
    if (!selInst) return;
    async function updateFoundFiles() {
      const { invoke } = await import('@tauri-apps/api/core');
      try {
        const filesInFolder: string[] = await invoke('scan_mods_folder', {
          instanceId: selInst.id.toString(),
          instanceName: selInst.name,
          modType: 'shader',
          buildPath: selInst.buildPath || gameDir || null
        });
        setFoundFiles(new Set(filesInFolder));
      } catch (err) {
        console.error('❌ Failed to scan shaders folder:', err);
      }
    }
    updateFoundFiles();
  }, [selInst?.id, JSON.stringify(selInst?.installedMods), gameDir]);

  const forceSyncShaders = React.useCallback(async () => {
    if (!selInst) return;
    console.log('🔄 Force sync shaders triggered for instance:', selInst.name);
    sessionStorage.removeItem('lastShadersSync');
    const { invoke } = await import('@tauri-apps/api/core');
    try {
      const filesInFolder: string[] = await invoke('scan_mods_folder', {
        instanceId: selInst.id.toString(),
        instanceName: selInst.name,
        modType: 'shader',
        buildPath: selInst.buildPath || gameDir || null
      });
      setFoundFiles(new Set(filesInFolder));
      const modsToAdd: any[] = [];
      for (const filename of filesInFolder) {
        const existing = selInst.installedMods.find(m => m.filename === filename && m.type === 'shader');
        if (!existing) {
          const matchedItem = await searchModByFilename(filename, 'shader');
          if (matchedItem) {
            let detectedLoader = 'unknown';
            if (matchedItem.loaders && matchedItem.loaders.length > 0) {
              detectedLoader = matchedItem.loaders[0];
            }
            if (detectedLoader === 'unknown') {
              const filenameLower = filename.toLowerCase();
              if (filenameLower.includes('fabric')) detectedLoader = 'fabric';
              else if (filenameLower.includes('forge')) detectedLoader = 'forge';
              else if (filenameLower.includes('neoforge')) detectedLoader = 'neoforge';
              else if (filenameLower.includes('quilt')) detectedLoader = 'quilt';
              else if (selInst?.loader) detectedLoader = selInst.loader;
            }
            const extractedVersion = extractVersionFromFilename(filename);
            modsToAdd.push({
              id: matchedItem.id,
              name: matchedItem.name,
              loader: detectedLoader,
              iconUrl: matchedItem.iconUrl,
              desc: matchedItem.desc,
              ver: extractedVersion || matchedItem.ver || '',
              filename: filename,
              type: 'shader'
            });
          }
        }
      }
      if (modsToAdd.length > 0) {
        const updatedMods = selInst.installedMods.concat(modsToAdd);
        updateInstance(selInst.id, { installedMods: updatedMods });
        toast(`Force sync: updated ${modsToAdd.length} shaders`, "success");
      } else {
        toast("Force sync: no changes needed", "info");
      }
    } catch (err) {
      console.error('❌ Force sync failed:', err);
      toast(`Force sync failed: ${err}`, "warn");
    }
  }, [selInst, gameDir, updateInstance, toast]);

  React.useEffect(() => {
    (window as any).forceSyncShaders = forceSyncShaders;
  }, [forceSyncShaders]);

  function isInstalled(id: string) {
    if (!selInst) return false;
    const inList = selInst.installedMods.some((m) => {
      if (m.id === id && m.type === 'shader') return true;
      if (m.id.startsWith('file_') && m.type === 'shader') {
        const currentItem = items.find(i => i.id === id);
        if (currentItem && m.filename) {
          const itemNameLower = currentItem.name.toLowerCase().replace(/\s+/g, '-');
          const filenameLower = m.filename.toLowerCase();
          if (filenameLower.includes(itemNameLower)) return true;
        }
      }
      return false;
    });
    if (inList) return true;
    const item = items.find(i => i.id === id);
    if (item) return !!hasFileInFolder(item);
    return false;
  }
  
  function hasFileInFolder(item: MrItem): string | null {
    const itemNameLower = item.name.toLowerCase().replace(/\s+/g, '-');
    const found = Array.from(foundFiles).find(file => 
      file.toLowerCase().includes(itemNameLower)
    );
    return found || null;
  }

  // ──────── handleSingleUpdate: update a single shader ────────────────────
  async function handleSingleUpdate(modId: string, item: MrItem) {
    if (!selInst) return;

    const updateData = updatesInfo.get(modId);
    if (!updateData || updateData.isUpdating) return;

    setUpdatesInfo(prev => {
      const next = new Map(prev);
      next.set(modId, { ...next.get(modId)!, isUpdating: true });
      return next;
    });

    setInstallingMod(modId, true);
    setInstallProgress(modId, 0);

    try {
      const latestVersion = updateData.latestVersion;
      const primaryFile = latestVersion.files?.find((f: any) => f.primary) || latestVersion.files?.[0];
      if (!primaryFile) throw new Error('No download file found');

      const oldMod = selInst.installedMods.find(m => m.id === modId && m.type === 'shader');
      const oldFilename = oldMod?.filename;

      let p = 0;
      const pi = setInterval(() => {
        p += Math.random() * 8 + 3;
        if (p >= 85) p = 85;
        setInstallProgress(modId, p);
      }, 150);

      const { invoke } = await import('@tauri-apps/api/core');
      const result = await invoke('download_mod', {
        url: primaryFile.url,
        instanceId: selInst.id.toString(),
        instanceName: selInst.name,
        modType: 'shader',
        filename: primaryFile.filename,
        buildPath: selInst.buildPath || gameDir || null,
      });
      clearInterval(pi);

      if (oldFilename && oldFilename !== primaryFile.filename) {
        try {
          await invoke('delete_mod', {
            instanceId: selInst.id.toString(),
            instanceName: selInst.name,
            modType: 'shader',
            filename: oldFilename,
            buildPath: selInst.buildPath || gameDir || null,
          });
        } catch (err) {
          console.warn('Could not delete old file:', err);
        }
      }

      setInstallProgress(modId, 100);

      const updatedMods = selInst.installedMods
        .filter(m => m.id !== modId || m.type !== 'shader')
        .concat({
          id: item.id,
          name: item.name,
          loader: latestVersion.loaders?.[0] || item.loaders?.[0] || '',
          iconUrl: item.iconUrl,
          desc: item.desc,
          ver: latestVersion.version_number,
          filename: primaryFile.filename,
          downloadUrl: primaryFile.url,
          type: 'shader',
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

  // ──────── handleUpdateAll: update all available shaders ─────────────────
  async function handleUpdateAll() {
    if (!selInst) return;
    
    const updatableMods = allInstalledShaders.filter(m => updatesInfo.has(m.id));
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
    toast(`Updated all ${updatableMods.length} shaders`, "success");
  }

  async function installDependencies(item: MrItem, installedMods: any[]): Promise<ModDependency[]> {
    console.log(`🔗 Checking dependencies for ${item.name}...`);
    try {
      let dependencies = await getProjectDependencies(item.id, selInst?.loader, selInst?.version);
      if (dependencies.length === 0) {
        const knownDeps = getKnownDependencies(item.id, item.name);
        if (knownDeps.length > 0) {
          const knownDependencies = await Promise.all(
            knownDeps.map(async (depId) => {
              try {
                const projectData = await apiFetch('/project/' + depId);
                if (!projectData) return null;
                return {
                  id: projectData.id, name: projectData.title, slug: projectData.slug,
                  description: projectData.description, icon_url: projectData.icon_url,
                  loaders: projectData.loaders || [], dependency_type: 'required' as const,
                  isAlreadyInstalled: false
                } as ModDependency;
              } catch { return null; }
            })
          );
          dependencies = knownDependencies.filter(dep => dep !== null) as ModDependency[];
        }
      }
      if (dependencies.length === 0) return [];
      const checkedDependencies = checkInstalledDependencies(dependencies, installedMods);
      const toInstall = getDependenciesToInstall(checkedDependencies);
      if (toInstall.length === 0) return [];
      toast(`Installing ${toInstall.length} dependencies for ${item.name}...`, "info");
      const installedDependencies: ModDependency[] = [];
      for (const dependency of toInstall) {
        try {
          const versions = await apiFetch<any[]>('/project/' + dependency.id + '/version');
          if (!versions || versions.length === 0) continue;
          const compatibleVersion = findCompatibleVersion(versions, selInst?.loader, selInst?.version, 'shader');
          if (!compatibleVersion) continue;
          const primaryFile = compatibleVersion.files?.find((f: any) => f.primary) || compatibleVersion.files?.[0];
          if (!primaryFile) continue;
          const { invoke } = await import('@tauri-apps/api/core');
          await invoke('download_mod', {
            url: primaryFile.url, instanceId: selInst!.id.toString(), instanceName: selInst!.name,
            modType: 'shader', filename: primaryFile.filename, buildPath: selInst!.buildPath || gameDir || null
          });
          const dependencyMod = {
            id: dependency.id, name: dependency.name,
            loader: compatibleVersion.loaders?.[0] ?? selInst?.loader ?? "fabric",
            iconUrl: dependency.icon_url, desc: dependency.description,
            ver: compatibleVersion.version_number, filename: primaryFile.filename, downloadUrl: primaryFile.url,
            type: 'shader', author: dependency.name
          };
          updateInstance(selInst!.id, { installedMods: [...selInst!.installedMods, dependencyMod] });
          addHistory({
            id: Date.now() + Math.random(), action: "install", modId: dependency.id, modName: dependency.name,
            modIcon: dependency.icon_url, instId: selInst!.id, instName: selInst!.name,
            ver: compatibleVersion.version_number, date: new Date().toISOString()
          });
          installedDependencies.push(dependency);
        } catch (err) {
          console.error(`Failed to install dependency ${dependency.name}:`, err);
        }
      }
      if (installedDependencies.length > 0) {
        toast(`Installed ${installedDependencies.length} dependencies: ${installedDependencies.map(d => d.name).join(', ')}`, "success");
      }
      return installedDependencies;
    } catch { return []; }
  }

  async function handleInstall(item: MrItem) {
    if (!selInst) { toast("Select an instance first", "warn"); return; }
    const foundFile = hasFileInFolder(item);
    if (isInstalled(item.id)) {
      const modToRemove = selInst.installedMods.find((m) => m.id === item.id && m.type === 'shader');
      if (modToRemove?.filename) {
        try {
          const { invoke } = await import('@tauri-apps/api/core');
          const result = await invoke('delete_mod', {
            instanceId: selInst.id.toString(), instanceName: selInst.name,
            modType: 'shader', filename: modToRemove.filename, buildPath: selInst.buildPath || gameDir || null
          });
          try {
            const isDeleted = await invoke('verify_file_deleted', {
              instanceId: selInst.id.toString(), instanceName: selInst.name,
              modType: 'shader', filename: modToRemove.filename, buildPath: selInst.buildPath || gameDir || null
            });
            if (isDeleted) {
              setFoundFiles(prev => { const n = new Set(prev); n.delete(modToRemove.filename); return n; });
              toast(`File deleted: ${result}`, "success");
            } else {
              toast(`WARNING: File deletion failed - file still exists`, "warn");
            }
          } catch { toast(`File deleted: ${result}`, "success"); }
        } catch (err) {
          toast(`Failed to delete file: ${err}`, "warn");
        }
      } else {
        const foundFile = hasFileInFolder(item);
        if (foundFile) {
          try {
            const { invoke } = await import('@tauri-apps/api/core');
            const result = await invoke('delete_mod', {
              instanceId: selInst.id.toString(), instanceName: selInst.name,
              modType: 'shader', filename: foundFile, buildPath: selInst.buildPath || gameDir || null
            });
            try {
              const isDeleted = await invoke('verify_file_deleted', {
                instanceId: selInst.id.toString(), instanceName: selInst.name,
                modType: 'shader', filename: foundFile, buildPath: selInst.buildPath || gameDir || null
              });
              if (isDeleted) {
                setFoundFiles(prev => { const n = new Set(prev); n.delete(foundFile); return n; });
                toast(`File deleted: ${result}`, "success");
              } else { toast(`WARNING: File deletion failed - file still exists`, "warn"); }
            } catch { toast(`File deleted: ${result}`, "success"); }
          } catch (err) { toast(`Failed to delete file: ${err}`, "warn"); }
        } else { toast(`Warning: File not deleted (no filename stored)`, "warn"); }
      }
      updateInstance(selInst.id, { installedMods: selInst.installedMods.filter((m) => m.id !== item.id || m.type !== 'shader') });
      toast(`Removed ${item.name}`, "info");
    } else if (foundFile) {
      updateInstance(selInst.id, {
        installedMods: [...selInst.installedMods, { 
          id: item.id, name: item.name, loader: item.loaders?.[0] ?? "fabric", iconUrl: item.iconUrl,
          desc: item.desc, ver: item.ver, filename: foundFile, type: 'shader', author: item.author
        }]
      });
      addHistory({ id: Date.now(), action: "install", modId: item.id, modName: item.name, modIcon: item.iconUrl, instId: selInst.id, instName: selInst.name, ver: item.ver ?? "", date: new Date().toISOString() });
      toast(`Added ${item.name} to tracked shaders`, "success");
    } else {
      setInstallingMod(item.id, true);
      setInstallProgress(item.id, 0);
      let progressVal = 0;
      const progressInterval = setInterval(() => {
        progressVal += Math.random() * 8 + 3;
        if (progressVal >= 85) progressVal = 85;
        setInstallProgress(item.id, progressVal);
      }, 150);
      try {
        await installDependencies(item, selInst.installedMods);
        const currentInstance = instances.find(i => i.id === selInst.id);
        if (!currentInstance) throw new Error('Instance not found');
        const versions = await apiFetch<any[]>('/project/' + item.id + '/version');
        if (!versions || versions.length === 0) throw new Error('No versions available');
        const compatibleVersion = findCompatibleVersion(versions, selInst?.loader, selInst?.version, 'shader');
        if (!compatibleVersion) {
          const availableLoaders = Array.from(new Set(versions.flatMap((v: any) => v.loaders ?? [])));
          const availableVersions = Array.from(new Set(versions.flatMap((v: any) => v.game_versions ?? [])));
          throw new Error(`Нет совместимых версий для ${selInst?.loader} ${selInst?.version}. Доступные версии: ${availableVersions.slice(0, 5).join(', ')}${availableVersions.length > 5 ? '...' : ''} для ${availableLoaders.join(', ')}`);
        }
        const primaryFile = compatibleVersion.files?.find((f: any) => f.primary) || compatibleVersion.files?.[0];
        if (!primaryFile) throw new Error('No download file found');
        const { invoke } = await import('@tauri-apps/api/core');
        const result = await invoke('download_mod', {
          url: primaryFile.url, instanceId: selInst.id.toString(), instanceName: selInst.name,
          modType: 'shader', filename: primaryFile.filename, buildPath: selInst.buildPath || gameDir || null
        });
        clearInterval(progressInterval);
        const fileExists = await invoke('check_mod_exists', {
          instanceId: selInst.id.toString(), instanceName: selInst.name,
          modType: 'shader', filename: primaryFile.filename, buildPath: selInst.buildPath || gameDir || null
        });
        if (!fileExists) {
          setInstallingMod(item.id, false); setInstallProgress(item.id, 0);
          toast(`Failed to save file: ${primaryFile.filename}`, "error");
          return;
        }
        setInstallProgress(item.id, 100);
        await new Promise(resolve => setTimeout(resolve, 100));
        setFoundFiles(prev => new Set([...prev, primaryFile.filename]));
        updateInstance(selInst.id, {
          installedMods: [...currentInstance.installedMods, { 
            id: item.id, name: item.name, loader: item.loaders?.[0] ?? "fabric", iconUrl: item.iconUrl,
            desc: item.desc, ver: compatibleVersion.version_number, filename: primaryFile.filename,
            downloadUrl: primaryFile.url, type: 'shader', author: item.author
          }]
        });
        addHistory({ id: Date.now(), action: "install", modId: item.id, modName: item.name, modIcon: item.iconUrl, instId: selInst.id, instName: selInst.name, ver: compatibleVersion.version_number ?? "", date: new Date().toISOString() });
        toast(`Installed ${item.name}`, "success");
        setTimeout(() => { setInstallingMod(item.id, false); setInstallProgress(item.id, 0); }, 1500);
      } catch (err) {
        clearInterval(progressInterval);
        toast(`Failed to install: ${err}`, "warn");
        setTimeout(() => { setInstallingMod(item.id, false); setInstallProgress(item.id, 0); }, 800);
      }
    }
  }

  const [installedModsData, setInstalledModsData] = React.useState<Map<string, MrItem & { game_versions?: string[] }>>(new Map());
  
  React.useEffect(() => {
    if (!selInst || (activeTab !== "installed" && activeTab !== "disabled" && activeTab !== "updates")) return;
    const installedShaders = selInst.installedMods.filter(m => m.type === 'shader');
    if (installedShaders.length === 0) { setInstalledModsData(new Map()); return; }
    const loadModsData = async () => {
      const modIds = installedShaders.map(m => m.id).filter(id => !id.startsWith('file_'));
      if (modIds.length === 0) { setInstalledModsData(new Map()); return; }
      try {
        const { invoke } = await import('@tauri-apps/api/core');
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
        if (projects.length === 0) { console.error('Failed to load projects data'); return; }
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
            if (project.author) author = project.author;
            else if (project.team && Array.isArray(project.team) && project.team.length > 0) author = project.team[0].user?.username || project.team[0].username;
            else if (project.owner) author = project.owner;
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
          const dlFormatted = dl >= 1_000_000 ? (dl / 1_000_000).toFixed(1) + 'M' : (dl >= 1000 ? (dl / 1000).toFixed(0) + 'k' : String(dl));
          const followersFormatted = follows >= 1000 ? (follows / 1000).toFixed(1) + 'k' : String(follows);
          dataMap.set(project.id, {
            id: project.id, name: project.title, desc: project.description, iconUrl: project.icon_url,
            loaders: project.loaders || [], dl: dlFormatted, r: followersFormatted, type: 'shader',
            game_versions: project.game_versions || [],
            featured_image: featuredImage ?? project.featured_gallery ?? (galleryUrls.length > 0 ? galleryUrls[0] : undefined),
            gallery: galleryUrls.length > 0 ? galleryUrls : undefined, author: author,
          });
        }
        setInstalledModsData(dataMap);
      } catch (err) { console.error('Failed to load installed shaders data:', err); }
    };
    loadModsData();
  }, [selInst?.installedMods, activeTab]);

  // ──────── Effect: check for updates on installed shaders ────────────────
  // Runs whenever installed shaders change, regardless of active tab.
  React.useEffect(() => {
    if (!selInst) {
      setUpdatesInfo(new Map());
      setUpdateCount('shaders', 0);
      return;
    }

    const installedShaders = selInst.installedMods.filter(m => m.type === 'shader');
    if (installedShaders.length === 0) {
      setUpdatesInfo(new Map());
      return;
    }

    let cancelled = false;
    setUpdatesLoading(true);

    (async () => {
      const newInfo = new Map<string, { installedVer: string; latestVer: string; latestVersion: any; isUpdating: boolean }>();

      for (const mod of installedShaders) {
        if (cancelled) break;
        if (mod.id.startsWith('file_')) continue;
        // NOTE: do NOT skip disabled mods — they can still have updates
        
        const installedVer = mod.ver || extractVersionFromFilename(mod.filename || '') || '';

        try {
          const versions = await apiFetch<any[]>('/project/' + mod.id + '/version');
          if (!versions || versions.length === 0) continue;

          const compatibleVersion = findCompatibleVersion(versions, selInst?.loader, selInst?.version, 'shader');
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
        setUpdateCount('shaders', newInfo.size);
        setUpdatesLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [selInst?.installedMods, installedModsData, activeTab, selInst?.loader, selInst?.version]);


  
  function formatNumber(num: number): string {
    if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
    if (num >= 1000) return (num / 1000).toFixed(1) + 'k';
    return num.toString();
  }

  function parseDownloads(str: string): number {
    const match = str.match(/([\d.]+)([MKmk]?)/);
    if (!match) return 0;
    const num = parseFloat(match[1]);
    const suffix = match[2].toUpperCase();
    if (suffix === 'M') return num * 1000000;
    if (suffix === 'K') return num * 1000;
    return num;
  }

  const allInstalledShaders = React.useMemo(() => {
    if (!selInst) return [];
    return selInst.installedMods
      .filter(m => m.type === 'shader')
      .map(mod => {
        const apiData = installedModsData.get(mod.id);
        if (apiData) {
          const searchItem = items.find(i => i.id === mod.id);
          const result = { ...apiData } as MrItem;
          if (searchItem) { result.dl = searchItem.dl; result.r = searchItem.r; result.desc = searchItem.desc; }
          return result;
        }
        const searchItem = items.find(i => i.id === mod.id);
        return {
          id: mod.id, name: mod.name, desc: searchItem?.desc ?? mod.desc ?? '', iconUrl: mod.iconUrl,
          loaders: mod.loader ? [mod.loader] : [], ver: mod.ver,
          dl: searchItem?.dl ?? mod.dl, r: searchItem?.r ?? mod.r, type: 'shader', author: mod.author
        } as MrItem;
      });
  }, [selInst?.installedMods, installedModsData, items]);

  React.useEffect(() => {
    if (activeTab === "all") setQuery(searchQuery);
  }, [searchQuery, activeTab, setQuery]);

  // Apply perfFilter to a list of items
  const applyPerfFilter = React.useCallback((list: MrItem[]) => {
    if (perfFilter === "all") return list;
    return list.filter(item => getPerfCategory(item.id) === perfFilter);
  }, [perfFilter]);

  const { displayItems, totalItems, currentPage, setCurrentPage } = React.useMemo(() => {
    if (activeTab === "installed") {
      let installed = [...allInstalledShaders];
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        installed = installed.filter(mod => mod.name.toLowerCase().includes(q) || (mod.desc && mod.desc.toLowerCase().includes(q)));
      }
      if (state.facets && state.facets.length > 0) {
        const allFacets = state.facets.flat();
        const loaderFacets = allFacets.filter(f => f.startsWith('categories:')).map(f => f.replace('categories:', '')).filter(l => ['fabric','forge','neoforge','quilt'].includes(l));
        if (loaderFacets.length > 0) installed = installed.filter(mod => mod.loaders && loaderFacets.every(selected => mod.loaders!.some(l => l.toLowerCase() === selected.toLowerCase())));
        const categoryFacets = allFacets.filter(f => f.startsWith('categories:')).map(f => f.replace('categories:', '')).filter(c => !['fabric','forge','neoforge','quilt'].includes(c));
        if (categoryFacets.length > 0) installed = installed.filter(mod => mod.categories && mod.categories.some(c => categoryFacets.includes(c.toLowerCase())));
        const versionFacets = allFacets.filter(f => f.startsWith('versions:')).map(f => f.replace('versions:', ''));
        if (versionFacets.length > 0) installed = installed.filter(mod => { const apiData = installedModsData.get(mod.id); if (!apiData || !apiData.game_versions) return false; return versionFacets.some(v => apiData.game_versions!.includes(v)); });
      }
      if (sortBy === "Name A-Z") installed.sort((a,b) => a.name.localeCompare(b.name));
      else if (sortBy === "Name Z-A") installed.sort((a,b) => b.name.localeCompare(a.name));
      else if (state.sort === "downloads") installed.sort((a,b) => parseDownloads(b.dl || '0') - parseDownloads(a.dl || '0'));
      else if (state.sort === "follows") installed.sort((a,b) => parseDownloads(b.r || '0') - parseDownloads(a.r || '0'));
      installed = applyPerfFilter(installed);
      const start = localPage * effectivePerPage;
      return { displayItems: installed.slice(start, start + effectivePerPage), totalItems: installed.length, currentPage: localPage, setCurrentPage: setLocalPage };
    } else if (activeTab === "updates") {
      let updatable = allInstalledShaders.filter(mod => updatesInfo.has(mod.id));
      
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        updatable = updatable.filter(mod => mod.name.toLowerCase().includes(q) || (mod.desc && mod.desc.toLowerCase().includes(q)));
      }
      
      if (sortBy === "Name A-Z") updatable.sort((a,b) => a.name.localeCompare(b.name));
      else if (sortBy === "Name Z-A") updatable.sort((a,b) => b.name.localeCompare(a.name));
      
      updatable = applyPerfFilter(updatable);
      const start = localPage * effectivePerPage;
      return { displayItems: updatable.slice(start, start + effectivePerPage), totalItems: updatable.length, currentPage: localPage, setCurrentPage: setLocalPage };
    } else if (activeTab === "disabled") {
      let disabled = allInstalledShaders.filter(mod => { const m = selInst?.installedMods.find(x => x.id === mod.id && x.type === 'shader'); return m?.disabled === true; });
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        disabled = disabled.filter(mod => mod.name.toLowerCase().includes(q) || (mod.desc && mod.desc.toLowerCase().includes(q)));
      }
      if (state.facets && state.facets.length > 0) {
        const allFacets = state.facets.flat();
        const loaderFacets = allFacets.filter(f => f.startsWith('categories:')).map(f => f.replace('categories:', '')).filter(l => ['fabric','forge','neoforge','quilt'].includes(l));
        if (loaderFacets.length > 0) disabled = disabled.filter(mod => mod.loaders && loaderFacets.every(selected => mod.loaders!.some(l => l.toLowerCase() === selected.toLowerCase())));
        const categoryFacets = allFacets.filter(f => f.startsWith('categories:')).map(f => f.replace('categories:', '')).filter(c => !['fabric','forge','neoforge','quilt'].includes(c));
        if (categoryFacets.length > 0) disabled = disabled.filter(mod => mod.categories && mod.categories.some(c => categoryFacets.includes(c.toLowerCase())));
        const versionFacets = allFacets.filter(f => f.startsWith('versions:')).map(f => f.replace('versions:', ''));
        if (versionFacets.length > 0) disabled = disabled.filter(mod => { const apiData = installedModsData.get(mod.id); if (!apiData || !apiData.game_versions) return false; return versionFacets.some(v => apiData.game_versions!.includes(v)); });
      }
      if (sortBy === "Name A-Z") disabled.sort((a,b) => a.name.localeCompare(b.name));
      else if (sortBy === "Name Z-A") disabled.sort((a,b) => b.name.localeCompare(a.name));
      else if (state.sort === "downloads") disabled.sort((a,b) => parseDownloads(b.dl || '0') - parseDownloads(a.dl || '0'));
      else if (state.sort === "follows") disabled.sort((a,b) => parseDownloads(b.r || '0') - parseDownloads(a.r || '0'));
      disabled = applyPerfFilter(disabled);
      const start = localPage * effectivePerPage;
      return { displayItems: disabled.slice(start, start + effectivePerPage), totalItems: disabled.length, currentPage: localPage, setCurrentPage: setLocalPage };
    } else if (perfFilter !== "all" && perfAccumulated.length > 0) {
      // Perf filter active: client-side pagination over all accumulated items
      let filtered = [...perfAccumulated];

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        filtered = filtered.filter(item => item.name.toLowerCase().includes(q) || (item.desc && item.desc.toLowerCase().includes(q)));
      }

      if (sortBy === "Name A-Z") filtered.sort((a,b) => a.name.localeCompare(b.name));
      else if (sortBy === "Name Z-A") filtered.sort((a,b) => b.name.localeCompare(a.name));

      filtered = applyPerfFilter(filtered);

      const start = localPage * effectivePerPage;
      return { displayItems: filtered.slice(start, start + effectivePerPage), totalItems: filtered.length, currentPage: localPage, setCurrentPage: setLocalPage };
    } else {
      // No perf filter: normal API-backed pagination
      let filtered = [...items];
      if (sortBy === "Name A-Z") filtered.sort((a,b) => a.name.localeCompare(b.name));
      else if (sortBy === "Name Z-A") filtered.sort((a,b) => b.name.localeCompare(a.name));
      filtered = applyPerfFilter(filtered);
      return { displayItems: filtered, totalItems: state.total, currentPage: state.page, setCurrentPage: setPage };
    }
  }, [activeTab, items, allInstalledShaders, sortBy, localPage, state.page, state.total, state.facets, state.sort, effectivePerPage, setPage, searchQuery, updatesInfo, perfFilter, applyPerfFilter, perfAccumulated]);

  const installedCount = selInst?.installedMods.filter(m => m.type === 'shader').length || 0;
  const disabledCount = selInst?.installedMods.filter(m => (m.type === 'shader') && m.disabled === true).length || 0;
  const updatesCount = updatesInfo.size;

  const exportShaderList = async () => {
    if (!selInst) { toast("No instance selected", "error"); return; }
    const installed = selInst.installedMods.filter(m => m.type === 'shader');
    if (installed.length === 0) { toast("No shaders to export", "info"); return; }
    try {
      const { save } = await import('@tauri-apps/plugin-dialog');
      const { writeTextFile } = await import('@tauri-apps/plugin-fs');
      const filePath = await save({ defaultPath: `${selInst.name.replace(/[^a-z0-9]/gi, '_')}_shaders.json`, filters: [{ name: 'JSON', extensions: ['json'] }], title: 'Export Shader List' });
      if (!filePath) return;
      const json = { instance: selInst.name, minecraft_version: selInst.version, exported_at: new Date().toISOString(), shader_count: installed.length, shaders: installed.map(mod => ({ id: mod.id, name: mod.name, filename: mod.filename, version: installedModsData.get(mod.id)?.ver || mod.ver, loaders: installedModsData.get(mod.id)?.loaders || [], url: `https://modrinth.com/shader/${mod.id}` })) };
      await writeTextFile(filePath, JSON.stringify(json, null, 2));
      toast(`Exported ${installed.length} shaders to ${filePath}`, "success");
    } catch (err) { toast("Failed to export shader list", "error"); }
  };

  const refreshShaderList = async () => {
    try {
      setMoreMenuOpen(false);
      const { clearApiCache } = await import('../store');
      clearApiCache();
      setPage(0); setLocalPage(0);
      setInstalledModsData(new Map());
      toast("Shader list refreshed", "success");
    } catch (err) { toast("Failed to refresh shader list", "error"); }
  };

  async function handleToggle(item: MrItem) {
    if (!selInst) { toast("Select an instance first", "warn"); return; }
    const mod = selInst.installedMods.find(m => m.id === item.id && m.type === 'shader');
    if (!mod || !mod.filename) { toast("Shader file not found", "warn"); return; }
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const currentFilename = mod.disabled ? `${mod.filename}.disabled` : mod.filename;
      const newDisabledState: boolean = await invoke('toggle_mod', {
        instanceId: selInst.id.toString(), instanceName: selInst.name, modType: 'shader',
        filename: currentFilename, buildPath: selInst.buildPath || gameDir || null
      });
      updateInstance(selInst.id, { installedMods: selInst.installedMods.map(m => m.id === item.id && m.type === 'shader' ? { ...m, disabled: newDisabledState } : m) });
      toast(newDisabledState ? `Disabled ${item.name}` : `Enabled ${item.name}`, "success");
    } catch (err) { toast(`Failed to toggle shader: ${err}`, "warn"); }
  }

  return (
    <>
    <style>{`@keyframes spin { 100% { transform: rotate(360deg); } }`}</style>
    <div className="page active" id="pg-shaders">
      <div className="mods-page-header">
        <div className="mods-page-header-bottom">
          <div className="mods-tabs">
            {TABS.map((tab) => (
              <button key={tab.val} className={`mods-tab ${activeTab === tab.val ? "active" : ""}`} onClick={() => setActiveTab(tab.val)}>
                {tab.label}
                {tab.val === "installed" && installedCount > 0 && <span className="mods-tab-count">{installedCount}</span>}
                {tab.val === "updates" && updatesCount > 0 && <span className="mods-tab-count updates">{updatesCount}</span>}
                {tab.val === "disabled" && disabledCount > 0 && <span className="mods-tab-count">{disabledCount}</span>}
              </button>
            ))}
          </div>

          <div className="mods-search-wrapper" style={{ flexShrink: 0 }}>
            <svg className="mods-search-icon" width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" />
            </svg>
            <input type="text" className="mods-search-input" placeholder="Search shaders by name, description, author..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
            {searchQuery && (
              <button className="mods-search-clear" onClick={() => setSearchQuery("")} title="Clear search">
                <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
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
              <button className={`mods-view-btn ${viewMode === "grid" ? "active" : ""}`} onClick={() => setViewMode("grid")} title="Grid view">
                <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="14" y="14" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /></svg>
              </button>
              <button className={`mods-view-btn ${viewMode === "list" ? "active" : ""}`} onClick={() => setViewMode("list")} title="List view">
                <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><line x1="8" y1="6" x2="21" y2="6" /><line x1="8" y1="12" x2="21" y2="12" /><line x1="8" y1="18" x2="21" y2="18" /><line x1="3" y1="6" x2="3.01" y2="6" /><line x1="3" y1="12" x2="3.01" y2="12" /><line x1="3" y1="18" x2="3.01" y2="18" /></svg>
              </button>
            </div>

            <div className="mods-sort-wrapper">
              <label className="mods-sort-label">Sort by</label>
              <div className="mods-sort-dropdown">
                <button className="mods-sort-select" onClick={() => setSortDropdownOpen(!sortDropdownOpen)}>
                  {sortBy}<svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><polyline points="6 9 12 15 18 9" /></svg>
                </button>
                {sortDropdownOpen && (
                  <div className="mods-sort-menu">
                    {sortOptions.map((opt) => (
                      <button
                        key={opt}
                        className={`mods-sort-option ${sortBy === opt ? "active" : ""}`}
                        onClick={() => {
                          setSortBy(opt);
                          setSortDropdownOpen(false);
                        }}
                      >
                        {opt}
                        {sortBy === opt && (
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
                        <span className="mods-more-option-desc">Show more in the list</span>
                      </div>
                      <div className={`mods-toggle ${compactView ? "active" : ""}`}>
                        <div className="mods-toggle-thumb" />
                      </div>
                    </button>

                    <button className="mods-more-option" onClick={() => setShowBackgrounds(!showBackgrounds)}>
                      <div className="mods-more-option-content">
                        <span className="mods-more-option-label">Show Backgrounds</span>
                        <span className="mods-more-option-desc">Display backgrounds</span>
                      </div>
                      <div className={`mods-toggle ${showBackgrounds ? "active" : ""}`}>
                        <div className="mods-toggle-thumb" />
                      </div>
                    </button>
                  </div>

                  <div className="mods-more-section">
                    <div className="mods-more-section-title">Other</div>

                    <button className="mods-more-option" onClick={exportShaderList}>
                      <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                        <polyline points="7 10 12 15 17 10" />
                        <line x1="12" y1="15" x2="12" y2="3" />
                      </svg>
                      <div className="mods-more-option-content">
                        <span className="mods-more-option-label">Export List</span>
                        <span className="mods-more-option-desc">Save shader list to file</span>
                      </div>
                    </button>

                    <button className="mods-more-option" onClick={refreshShaderList}>
                      <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                        <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
                        <path d="M21 3v5h-5" />
                      </svg>
                      <div className="mods-more-option-content">
                        <span className="mods-more-option-label">Refresh List</span>
                        <span className="mods-more-option-desc">Reload from sources</span>
                      </div>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Grid */}
      <div className={`mods-grid${viewMode === "list" ? " list-view" : ""}`} style={{ flex: 1, overflow: "auto", scrollBehavior: "smooth", padding: "0 2px 2px" }}>
        {loading ? (
          <SkeletonGrid count={effectivePerPage} variant="shader" />
        ) : error ? (
          <div style={{ color: "var(--red)", padding: 20, gridColumn: "1 / -1" }}>⚠ {error}</div>
        ) : displayItems.length === 0 ? (
          <div className="mods-empty">
            {searchQuery ? "No shaders matching your search" : activeTab === "installed" ? "No shaders installed" : activeTab === "updates" ? "All shaders up to date" : activeTab === "disabled" ? "No disabled shaders" : "No shaders found"}
          </div>
        ) : (
          displayItems.map((item) => {
            const mod = selInst?.installedMods.find(m => m.id === item.id && m.type === 'shader');
            const isDisabled = mod?.disabled || false;
            return (
              <ShaderCard
                key={item.id}
                item={item}
                installed={isInstalled(item.id)}
                onInstall={() => handleInstall(item)}
                onClick={() => openModDetail(item, "shaders", localPage)}
                compactView={compactView}
                showBackgrounds={showBackgrounds}
                disabled={isDisabled}
                onToggle={isInstalled(item.id) ? () => handleToggle(item) : undefined}
              />
            );
          })
        )}
      </div>

      {/* Pagination */}
      <div style={{ marginTop: "auto" }}>
        <Pagination page={currentPage} total={totalItems} perPage={effectivePerPage} onPage={setCurrentPage} />
      </div>
    </div>
    </>
  );
}

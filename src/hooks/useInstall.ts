import { useCallback } from "react";
import { useStore, MrItem } from "../store";
import { searchModByFilename, findCompatibleVersion } from "../utils/modSearch";
import { getProjectDependencies, checkInstalledDependencies, getDependenciesToInstall, getKnownDependencies, ModDependency } from "../utils/dependencies";
import { extractVersionFromFilename } from "../utils/versionUtils";
import { invoke } from '@tauri-apps/api/core';

const CDN_API = "https://api.modrinth.com/v2";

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

function detectLoader(filename: string, fallback?: string): string {
  const f = filename.toLowerCase();
  if (f.includes('neoforge')) return 'neoforge';
  if (f.includes('fabric')) return 'fabric';
  if (f.includes('forge')) return 'forge';
  if (f.includes('quilt')) return 'quilt';
  return fallback || 'unknown';
}

function createModEntry(item: MrItem, filename: string, modType: string, extractedVersion: string, instanceLoader?: string) {
  const detectedLoader = item.loaders?.[0] || detectLoader(filename, instanceLoader) || 'unknown';
  return {
    id: item.id,
    name: item.name,
    loader: detectedLoader,
    iconUrl: item.iconUrl,
    desc: item.desc,
    ver: extractedVersion || item.ver || '',
    filename,
    type: modType,
    author: item.author,
  };
}

export function useInstall(modType: string) {
  const {
    instances, selectedInstId, updateInstance, addHistory,
    toast, gameDir, setInstallingMod, setInstallProgress,
  } = useStore();
  
  const selInst = instances.find((i) => i.id === selectedInstId);

  const installDependencies = useCallback(async (
    item: MrItem,
    installedMods: any[],
  ): Promise<ModDependency[]> => {
    console.log(`🔗 Checking dependencies for ${item.name}...`);
    const loader = selInst?.loader;
    const version = selInst?.version;

    try {
      let dependencies = await getProjectDependencies(item.id, loader, version);
      
      if (dependencies.length === 0) {
        const knownDeps = getKnownDependencies(item.id, item.name);
        if (knownDeps.length > 0) {
          const knownDependencies = await Promise.all(
            knownDeps.map(async (depId) => {
              try {
                const projectData = await apiFetch<any>('/project/' + depId);
                if (!projectData) return null;
                return {
                  id: projectData.id, name: projectData.title, slug: projectData.slug,
                  description: projectData.description, icon_url: projectData.icon_url,
                  loaders: projectData.loaders || [], dependency_type: 'required' as const,
                  isAlreadyInstalled: false,
                } as ModDependency;
              } catch {
                return null;
              }
            }),
          );
          dependencies = knownDependencies.filter(Boolean) as ModDependency[];
        }
      }

      if (dependencies.length === 0) return [];

      const checkedDependencies = checkInstalledDependencies(dependencies, installedMods);
      const toInstall = getDependenciesToInstall(checkedDependencies);
      if (toInstall.length === 0) return [];

      toast(`Installing ${toInstall.length} dependencies for ${item.name}...`, "info");

      const installedDependencies: ModDependency[] = [];
      // Track additions locally — selInst.installedMods from the closure goes stale
      // after the first updateInstance, so a second dependency would overwrite the first.
      let modsSnapshot = [...selInst!.installedMods];
      for (const dependency of toInstall) {
        try {
          const versions = await apiFetch<any[]>('/project/' + dependency.id + '/version');
          if (!versions || versions.length === 0) continue;
          const compatibleVersion = findCompatibleVersion(versions, loader, version, modType);
          if (!compatibleVersion) continue;
          const primaryFile = compatibleVersion.files?.find((f: any) => f.primary) || compatibleVersion.files?.[0];
          if (!primaryFile) continue;

          await invoke('download_mod', {
            url: primaryFile.url, instanceId: selInst!.id.toString(), instanceName: selInst!.name,
            modType, filename: primaryFile.filename, buildPath: selInst!.buildPath || gameDir || null,
          });

          modsSnapshot = [...modsSnapshot, {
            id: dependency.id, name: dependency.name,
            loader: compatibleVersion.loaders?.[0] ?? loader ?? "fabric",
            iconUrl: dependency.icon_url, desc: dependency.description,
            ver: compatibleVersion.version_number, filename: primaryFile.filename,
            downloadUrl: primaryFile.url, type: modType, author: dependency.name,
          }];
          updateInstance(selInst!.id, { installedMods: modsSnapshot });

          addHistory({
            id: Date.now() + Math.random(), action: "install",
            modId: dependency.id, modName: dependency.name, modIcon: dependency.icon_url,
            instId: selInst!.id, instName: selInst!.name,
            ver: compatibleVersion.version_number, date: new Date().toISOString(),
          });

          installedDependencies.push(dependency);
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
  }, [selInst, gameDir, updateInstance, addHistory, toast, modType]);

  const hasFileInFolder = useCallback((item: MrItem, foundFiles: Set<string>): string | null => {
    const itemNameLower = item.name.toLowerCase().replace(/\s+/g, '-');
    const found = Array.from(foundFiles).find(file =>
      file.toLowerCase().includes(itemNameLower)
    );
    return found || null;
  }, []);

  const isInstalledCheck = useCallback((itemId: string, foundFiles: Set<string>, items: MrItem[], selInstMods: any[]): boolean => {
    const inList = selInstMods.some((m) => m.id === itemId && (!m.type || m.type === modType));
    if (inList) return true;
    const item = items.find(i => i.id === itemId);
    if (item) return !!hasFileInFolder(item, foundFiles);
    return false;
  }, [hasFileInFolder, modType]);

  const handleInstall = useCallback(async (
    item: MrItem,
    foundFiles: Set<string>,
    setFoundFiles: React.Dispatch<React.SetStateAction<Set<string>>>,
    items: MrItem[],
  ) => {
    if (!selInst) { toast("Select an instance first", "warn"); return; }

    const foundFile = hasFileInFolder(item, foundFiles);
    const isAlreadyInstalled = isInstalledCheck(item.id, foundFiles, items, selInst.installedMods);

    if (isAlreadyInstalled) {
      // Remove mod
      const modToRemove = selInst.installedMods.find((m) => m.id === item.id && (!m.type || m.type === modType));

      if (modToRemove?.filename) {
        try {
          await invoke('delete_mod', {
            instanceId: selInst.id.toString(), instanceName: selInst.name,
            modType, filename: modToRemove.filename, buildPath: selInst.buildPath || gameDir || null,
          });
          setFoundFiles(prev => { const n = new Set(prev); n.delete(modToRemove.filename); return n; });
          toast(`File deleted`, "success");
        } catch (err) {
          toast(`Failed to delete file: ${err}`, "warn");
        }
      } else if (foundFile) {
        // Try to delete by found file name
        try {
          await invoke('delete_mod', {
            instanceId: selInst.id.toString(), instanceName: selInst.name,
            modType, filename: foundFile, buildPath: selInst.buildPath || gameDir || null,
          });
          setFoundFiles(prev => { const n = new Set(prev); n.delete(foundFile); return n; });
          toast(`File deleted`, "success");
        } catch (err) {
          toast(`Failed to delete file: ${err}`, "warn");
        }
      } else {
        toast(`Warning: File not deleted (no filename stored)`, "warn");
      }

      updateInstance(selInst.id, {
        installedMods: selInst.installedMods.filter((m) => m.id !== item.id || (m.type && m.type !== modType)),
      });
      toast(`Removed ${item.name}`, "info");
    } else if (foundFile) {
      // File found in folder - add to tracking
      const modEntry = createModEntry(item, foundFile, modType, extractVersionFromFilename(foundFile), selInst.loader);
      updateInstance(selInst.id, { installedMods: [...selInst.installedMods, modEntry] });
      addHistory({
        id: Date.now(), action: "install", modId: item.id, modName: item.name, modIcon: item.iconUrl,
        instId: selInst.id, instName: selInst.name, ver: item.ver ?? "", date: new Date().toISOString(),
      });
      toast(`Added ${item.name} to tracked`, "success");
    } else {
      // Install mod - show progress
      setInstallingMod(item.id, true);
      setInstallProgress(item.id, 0);

      let progressVal = 0;
      const progressInterval = setInterval(() => {
        progressVal += Math.random() * 8 + 3;
        if (progressVal >= 85) progressVal = 85;
        setInstallProgress(item.id, progressVal);
      }, 150);

      try {
        // First install dependencies
        const currentMods = [...selInst.installedMods];
        await installDependencies(item, currentMods);

        // Fetch versions
        const versions = await apiFetch<any[]>('/project/' + item.id + '/version');
        if (!versions || versions.length === 0) throw new Error('No versions available');

        const compatibleVersion = findCompatibleVersion(versions, selInst?.loader, selInst?.version, modType);
        if (!compatibleVersion) {
          const availableLoaders = Array.from(new Set(versions.flatMap((v: any) => v.loaders ?? [])));
          const availableVersions = Array.from(new Set(versions.flatMap((v: any) => v.game_versions ?? [])));
          throw new Error(`Нет совместимых версий для ${selInst?.loader} ${selInst?.version}. Доступные версии: ${availableVersions.slice(0, 5).join(', ')}${availableVersions.length > 5 ? '...' : ''} для ${availableLoaders.join(', ')}`);
        }

        const primaryFile = compatibleVersion.files?.find((f: any) => f.primary) || compatibleVersion.files?.[0];
        if (!primaryFile) throw new Error('No download file found');

        // Download
        const result = await invoke('download_mod', {
          url: primaryFile.url, instanceId: selInst.id.toString(), instanceName: selInst.name,
          modType, filename: primaryFile.filename, buildPath: selInst.buildPath || gameDir || null,
        });

        clearInterval(progressInterval);

        // Verify file exists
        const fileExists = await invoke('check_mod_exists', {
          instanceId: selInst.id.toString(), instanceName: selInst.name,
          modType, filename: primaryFile.filename, buildPath: selInst.buildPath || gameDir || null,
        });

        if (!fileExists) {
          setInstallingMod(item.id, false); setInstallProgress(item.id, 0);
          toast(`Failed to save file: ${primaryFile.filename}`, "error");
          return;
        }

        setInstallProgress(item.id, 100);
        await new Promise(resolve => setTimeout(resolve, 100));
        setFoundFiles(prev => new Set([...prev, primaryFile.filename]));

        // Re-read the instance from the store — dependency installs above may have
        // changed installedMods after this closure was created.
        const currentInstance = useStore.getState().instances.find(i => i.id === selInst.id);
        updateInstance(selInst.id, {
          installedMods: [...(currentInstance?.installedMods || selInst.installedMods), {
            id: item.id, name: item.name, loader: item.loaders?.[0] ?? "fabric", iconUrl: item.iconUrl,
            desc: item.desc, ver: compatibleVersion.version_number, filename: primaryFile.filename,
            downloadUrl: primaryFile.url, type: modType, author: item.author,
          }],
        });

        addHistory({
          id: Date.now(), action: "install", modId: item.id, modName: item.name, modIcon: item.iconUrl,
          instId: selInst.id, instName: selInst.name, ver: compatibleVersion.version_number ?? "",
          date: new Date().toISOString(),
        });
        toast(`Installed ${item.name}`, "success");
        setTimeout(() => { setInstallingMod(item.id, false); setInstallProgress(item.id, 0); }, 1500);
      } catch (err) {
        clearInterval(progressInterval);
        toast(`Failed to install: ${err}`, "warn");
        setTimeout(() => { setInstallingMod(item.id, false); setInstallProgress(item.id, 0); }, 800);
      }
    }
  }, [selInst, gameDir, updateInstance, addHistory, toast, setInstallingMod, setInstallProgress, modType, installDependencies, hasFileInFolder, isInstalledCheck, instances, extractVersionFromFilename]);

  return {
    installDependencies,
    handleInstall,
    hasFileInFolder,
    isInstalled: (itemId: string, foundFiles: Set<string>, items: MrItem[], selInstMods: any[]) => isInstalledCheck(itemId, foundFiles, items, selInstMods),
  };
}
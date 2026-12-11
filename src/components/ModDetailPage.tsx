import React, { useEffect, useState } from "react";
import { useStore, MrItem } from "../store";
import { LoaderTags } from "./UI";
import ModDetailHeader from "./ModDetailHeader";
import { open } from '@tauri-apps/plugin-shell';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';
import { invoke } from '@tauri-apps/api/core';
import { findCompatibleVersion } from "../utils/modSearch";
import { getProjectDependencies, checkInstalledDependencies, getDependenciesToInstall, getKnownDependencies, ModDependency } from "../utils/dependencies";

const CDN_API = "https://api.modrinth.com/v2";
const MODRINTH_URL = "https://modrinth.com";
const CURSEFORGE_URL = "https://www.curseforge.com";

// Хелпер: выполняет запрос     
// Modrinth API через Rust-прокси (избегает CORS/ERR_CONNECTION_CLOSED в WebView)
async function apiFetch<T = any>(path: string, options?: { base?: string }): Promise<T | null> {
  const base = options?.base ?? CDN_API;
  const fullUrl = `${base}${path}`;
  try {
    const jsonStr = await invoke<string>('fetch_modrinth_api', { url: fullUrl });
    return JSON.parse(jsonStr) as T;
  } catch (err) {
    console.error(`❌ apiFetch failed for ${fullUrl}:`, err);
    return null;
  }
}

function DescriptionContent({ src, onViewImage }: { src: string; onViewImage?: (url: string) => void }) {
  const descRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const el = descRef.current;
    if (!el) return;

    const handler = (e: MouseEvent) => {
      const anchor = (e.target as HTMLElement).closest('a');
      if (!anchor) return;
      // Если клик был по <img> внутри <a> — ищем родительский <a> и открываем ссылку
      const href = anchor.getAttribute('href');
      if (!href || href.startsWith('#') || href.startsWith('javascript:')) return;
      e.preventDefault();
      e.stopPropagation();
      open(href);
    };
    el.addEventListener('click', handler);

    // Удаляем утечку атрибута node="[object Object]" из DOM
    const allWithNode = el.querySelectorAll('[node]');
    for (const n of allWithNode) n.removeAttribute('node');

    return () => el.removeEventListener('click', handler);
  }, [src]);

  return (
    <div ref={descRef} className="mod-description">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeRaw]}
        urlTransform={(url) => url}
        components={{
          p: ({ children, node, ...props }) => {
            // Используем node.children — оригинальный hAST от rehypeRaw,
            // НЕ React.Children.toArray (который теряет сырые узлы!)
            let hasText = false;
            let hasImage = false;

            const scan = (nodes: any[] | undefined) => {
              if (!nodes) return;
              for (const n of nodes) {
                if (n.type === 'text' && n.value?.trim().length > 0) hasText = true;
                if (n.type === 'element') {
                  if (n.tagName === 'img') hasImage = true;
                  if (n.tagName === 'a' && n.children) {
                    for (const c of n.children) {
                      if (c.tagName === 'img') hasImage = true;
                    }
                  }
                }
              }
            };
            scan(node?.children);

            return (
              <p {...props} style={{
                ...(hasText && hasImage ? { display: 'flex', flexDirection: 'column', gap: '8px' } : {}),
                ...((props as any).style || {})
              }}>
                {children}
              </p>
            );
          },
          a: ({ href, children, node: _n, ...props }) => (
            <a href={href} rel="noopener" {...props}>{children}</a>
          ),
          img: ({ src, alt, node: _n, ...props }) => (
            <img
              src={src}
              alt={alt || ''}
              loading="lazy"
              style={{ borderRadius: 8, display: 'inline-block', verticalAlign: 'top', margin: 4, cursor: 'zoom-in' }}
              onClick={(e) => {
                e.stopPropagation();
                onViewImage?.(src);
              }}
              {...props}
            />
          ),
        }}
      >
        {src}
      </ReactMarkdown>
    </div>
  );
}

function preprocessMarkdown(md: string): string {
  if (!md) return '';
  // Modrinth иногда использует HTML-сущности в markdown
  return md;
}

function formatNum(n: string | number | undefined): string {
  if (n == null) return "?";
  const num = typeof n === "string" ? parseFloat(n.replace(/[^0-9.]/g, "")) : n;
  if (isNaN(num)) return String(n);
  if (num >= 1_000_000) return (num / 1_000_000).toFixed(1) + "M";
  if (num >= 1_000) return (num / 1_000).toFixed(0) + "K";
  return String(num);
}

const LOADER_COLORS: Record<string, string> = {
  fabric: "#a78bfa", neoforge: "#f4845f", quilt: "#7ec8e3",
  forge: "#60a5fa", datapack: "#86efac",
};

export default function ModDetailPage() {
  const { detailItem, detailFromPage, detailHistory, setPage, instances, selectedInstId, updateInstance, addHistory, toast, openModDetail, goBackFromDetail, gameDir } = useStore();
  const [tab, setTab] = useState<"description" | "changelog" | "versions" | "screenshots" | "dependencies">("description");
  const [changelog, setChangelog] = useState<any[] | null>(null);
  const [loadingCL, setLoadingCL] = useState(false);
  const [changelogPage, setChangelogPage] = useState(0);
  const [changelogTotal, setChangelogTotal] = useState(0);
  const CHANGELOG_PER_PAGE = 10;
  const [fullDesc, setFullDesc] = useState<string | null>(null);
  const [projectData, setProjectData] = useState<any | null>(null);
  const [projectMembers, setProjectMembers] = useState<{ authors: string[]; organization: string | null } | null>(null);
  const [loadingProject, setLoadingProject] = useState(true);
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const progressRef = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const isLoadingNow = loadingProject || (detailItem?.id !== loadedId);
  const [viewingScreenshot, setViewingScreenshot] = useState<string | null>(null);
  const [hoveredScreenshot, setHoveredScreenshot] = useState<number | null>(null);
  const [ssZoom, setSsZoom] = useState(1);
  const [ssPos, setSsPos] = useState({ x: 0, y: 0 });
  const [ssDragging, setSsDragging] = useState(false);
  const ssDragStart = React.useRef<{ mx: number; my: number; px: number; py: number } | null>(null);
  const [isHoveringInstall, setIsHoveringInstall] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installProgress, setInstallProgress] = useState(0);
  const [installingVersionId, setInstallingVersionId] = useState<string | null>(null);
  const [versionList, setVersionList] = useState<any[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [dependencies, setDependencies] = useState<any[] | null>(null);
  const [loadingDeps, setLoadingDeps] = useState(false);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [versionsPage, setVersionsPage] = useState(0);
  const VERSIONS_PER_PAGE = 15;
  const [filterGameVer, setFilterGameVer] = useState<string | null>(null);
  const [filterChannel, setFilterChannel] = useState<string | null>(null);
  const [filterDropdown, setFilterDropdown] = useState<"gameVer" | "channel" | null>(null);
  const [gameVerSearch, setGameVerSearch] = useState("");
  const [clFilterGameVer, setClFilterGameVer] = useState<string | null>(null);
  const [clFilterChannel, setClFilterChannel] = useState<string | null>(null);
  const [clFilterDropdown, setClFilterDropdown] = useState<"gameVer" | "channel" | null>(null);
  const [clGameVerSearch, setClGameVerSearch] = useState("");
  const installBtnRef = React.useRef<HTMLButtonElement>(null);


  // Close screenshot viewer on Escape key
  useEffect(() => {
    if (!viewingScreenshot) return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setViewingScreenshot(null); setSsZoom(1); setSsPos({ x: 0, y: 0 }); }
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [viewingScreenshot]);

  const selInst = instances.find((i) => i.id === selectedInstId);
  const installed = selInst?.installedMods.some((m) => m.id === detailItem?.id) ?? false;
  const installedModVer = selInst?.installedMods.find((m) => m.id === detailItem?.id)?.ver ?? null;
  const installedMod = selInst?.installedMods.find((m) => m.id === detailItem?.id);
  const disabled = installedMod?.disabled ?? false;

  const bestVersion = React.useMemo(() => {
    if (!versionList.length) return null;
    const instLoader = selInst?.loader?.toLowerCase() ?? "";
    const instVer = selInst?.version ?? "";
    
    // Определяем тип проекта (mod, shader, resourcepack)
    const projectType = detailItem?.type || 'mod';
    
    console.log('🔍 Finding best version for:', { loader: instLoader, version: instVer, type: projectType });
    
    // Используем функцию findCompatibleVersion с правильным типом проекта
    const compatible = findCompatibleVersion(versionList, instLoader, instVer, projectType);
    
    if (!compatible) {
      console.warn(`⚠️ No compatible versions found for ${instLoader} ${instVer} (type: ${projectType})`);
      console.warn('   Available loaders:', Array.from(new Set(versionList.flatMap(v => v.loaders ?? []))).join(', '));
      console.warn('   Available game versions:', Array.from(new Set(versionList.flatMap(v => v.game_versions ?? []))).join(', '));
      return null;
    }
    
    console.log('✅ Selected best version:', compatible.version_number);
    return compatible;
  }, [versionList, selInst?.loader, selInst?.version, detailItem?.type]);

  const filteredVersionList = React.useMemo(() => {
    return versionList.filter(v => {
      if (filterGameVer && !(v.game_versions ?? []).includes(filterGameVer)) return false;
      if (filterChannel && (v.version_type ?? "release") !== filterChannel) return false;
      return true;
    });
  }, [versionList, filterGameVer, filterChannel]);

  const filteredChangelog = React.useMemo(() => {
    if (!changelog) return [];
    return changelog.filter(v => {
      if (clFilterGameVer && !(v.game_versions ?? []).includes(clFilterGameVer)) return false;
      if (clFilterChannel && (v.version_type ?? "release") !== clFilterChannel) return false;
      return true;
    });
  }, [changelog, clFilterGameVer, clFilterChannel]);

  // The currently active version (manually selected or best match)
  const activeVersion = React.useMemo(() => {
    if (selectedVersionId) return versionList.find(v => v.id === selectedVersionId) ?? bestVersion;
    return bestVersion;
  }, [selectedVersionId, versionList, bestVersion]);

  // Is a different version selected than what's installed?
  const isDifferentVersion = installed && selectedVersionId !== null && activeVersion?.version_number !== installedModVer;

  useEffect(() => {
    if (!detailItem) return;
    setTab("description");
    setChangelog(null);
    setChangelogPage(0);
    setChangelogTotal(0);
    setClFilterGameVer(null);
    setClFilterChannel(null);
    setVersionList([]);
    setDependencies(null);
    setSelectedVersionId(null);
    setVersionsPage(0);
    setFilterGameVer(null);
    setFilterChannel(null);
    setFullDesc(null);
    setProjectData(null);
    setProjectMembers(null);
    setLoadingProject(true);
    setProgress(0);
    if (progressRef.current) clearInterval(progressRef.current);
    let p = 0;
    progressRef.current = setInterval(() => {
      p += Math.random() * 8;
      if (p >= 85) { p = 85; clearInterval(progressRef.current!); }
      setProgress(p);
    }, 120);
    const startTime = Date.now();
    (async () => {
      try {
        const data = await apiFetch<any>(`/project/${detailItem.id}`);
        if (data) { 
          setProjectData(data); 
          if (data.body) setFullDesc(data.body); 
          
          // Загружаем участников проекта для получения авторов и организации
          try {
            const members = await apiFetch<any[]>(`/project/${detailItem.id}/members`);
            if (members) {
              const authors: string[] = [];
              let orgName: string | null = null;
              
              for (const m of members) {
                const username = m.user?.username;
                if (username) {
                  authors.push(username);
                }
                // Если у проекта есть организация, ищем её имя
                if (data.organization && m.role === 'Organization' && m.user?.username) {
                  orgName = m.user.username;
                }
              }
              
              // Если организация есть в projectData но не найдена в members,
              // пытаемся определить её через поле data.organization
              if (data.organization && !orgName) {
                try {
                  const searchData = await apiFetch<any>(
                    `/search?limit=1&facets=${encodeURIComponent(JSON.stringify([["project_id:" + detailItem.id]]))}`
                  );
                  if (searchData?.hits?.[0]?.organization && typeof searchData.hits[0].organization === 'string') {
                    orgName = searchData.hits[0].organization;
                  }
                } catch {}
              }
              
              setProjectMembers({ authors, organization: orgName });
            }
          } catch {}
        }
        setLoadedId(detailItem?.id ?? null);
        if (progressRef.current) clearInterval(progressRef.current);
        setProgress(100);
        const elapsed = Date.now() - startTime;
        setTimeout(() => { setLoadingProject(false); setProgress(0); }, Math.max(0, 400 - elapsed) + 300);
      } catch {
        setLoadingProject(false);
      }
    })();
  }, [detailItem?.id]);

  useEffect(() => {
    if (tab !== "changelog" || !detailItem || changelog) return;
    setLoadingCL(true);
    (async () => {
      const data = await apiFetch<any[]>(`/project/${detailItem.id}/version`);
      const arr = Array.isArray(data) ? data : [];
      setChangelog(arr);
      setChangelogTotal(arr.length);
      setLoadingCL(false);
    })();
  }, [tab, detailItem]);

  useEffect(() => {
    if (tab !== "dependencies" || !detailItem || dependencies !== null) return;
    setLoadingDeps(true);
    (async () => {
      const data = await apiFetch<any>(`/project/${detailItem.id}/dependencies`);
      setDependencies(data?.projects ?? []);
      setLoadingDeps(false);
    })();
  }, [tab, detailItem]);

  useEffect(() => {
    if (!detailItem) return;
    setLoadingVersions(true);
    (async () => {
      const data = await apiFetch<any[]>(`/project/${detailItem.id}/version`);
      console.log('📋 Loaded versions:', data);
      if (data && data.length > 0) {
        console.log('📄 First version files:', data[0].files);
      }
      setVersionList(Array.isArray(data) ? data : []); 
      setLoadingVersions(false); 
    })();
  }, [detailItem?.id]);

  if (!detailItem) {
    setPage(detailFromPage || "mods");
    return null;
  }

  // Функция для установки зависимостей (аналогично ModsPage.tsx)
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
                const projectData = await apiFetch('/project/' + depId);
                if (!projectData) return null;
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
          
          // Получаем версии зависимости
          const versions = await apiFetch('/project/' + dependency.id + '/version');
          if (!versions) {
            console.error(`Failed to fetch versions for dependency ${dependency.name}`);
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

  async function toggleDisabled() {
    if (!selInst || !installed || !installedMod) return;
    
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      
      // Определяем текущее имя файла с учётом disabled состояния
      const currentFilename = disabled 
        ? `${installedMod.filename}.disabled` 
        : installedMod.filename;
      
      // Переименовываем файл (добавляем/убираем .disabled)
      const newDisabledState = await invoke<boolean>('toggle_mod', {
        instanceId: selInst.id.toString(),
        instanceName: selInst.name,
        modType: installedMod.type || detailItem?.type || 'mod',
        filename: currentFilename,
        buildPath: selInst.buildPath || gameDir || null
      });
      
      // Обновляем состояние в store
      const updatedMods = selInst.installedMods.map((m) =>
        m.id === detailItem!.id ? { ...m, disabled: newDisabledState } : m
      );
      updateInstance(selInst.id, { installedMods: updatedMods });
      
      toast(`${detailItem!.name} ${newDisabledState ? 'disabled' : 'enabled'}`, "info");
    } catch (err) {
      console.error('Failed to toggle mod:', err);
      toast(`Failed to ${disabled ? 'enable' : 'disable'} mod: ${err}`, "warn");
    }
  }

  async function toggleInstall() {
    if (!selInst) { toast("Select an instance first", "warn"); return; }
    if (installed) {
      // Удаляем мод из списка и файл
      const modToRemove = selInst.installedMods.find((m) => m.id === detailItem!.id);
      console.log('🗑️ Attempting to remove mod:', {
        modId: detailItem!.id,
        modName: detailItem!.name,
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
            modType: detailItem!.type || 'mod',
            filename: modToRemove.filename,
            buildPath: selInst.buildPath || gameDir || null
          });
          console.log('✅ Mod file deletion result:', result);
          toast(`File deleted: ${result}`, "success");
        } catch (err) {
          console.error('❌ Failed to delete mod file:', err);
          toast(`Failed to delete mod file: ${err}`, "warn");
          // Не прерываем выполнение - удаляем из списка в любом случае
        }
      } else {
        console.warn('⚠️ No filename found for mod, cannot delete file');
        console.warn('⚠️ Mod details:', {
          id: detailItem!.id,
          name: detailItem!.name,
          modToRemove: modToRemove
        });
        toast(`Warning: Mod file not deleted (no filename stored)`, "warn");
      }
      updateInstance(selInst.id, { installedMods: selInst.installedMods.filter((m) => m.id !== detailItem!.id) });
      toast(`Removed ${detailItem!.name}`, "info");
    } else {
      console.log('📦 Starting mod installation...');
      console.log('🏗️ Instance ID:', selInst.id);
      console.log('🏗️ Instance Name:', selInst.name);
      console.log('🏗️ Instance buildPath:', selInst.buildPath);
      setInstalling(true);
      setInstallProgress(0);
      
      try {
        // Сначала устанавливаем зависимости
        await installDependencies(detailItem!, selInst.installedMods);
        
        // Получаем обновленный список модов после установки зависимостей
        const currentInstance = instances.find(i => i.id === selInst.id);
        if (!currentInstance) {
          throw new Error('Instance not found after dependency installation');
        }
        
        const targetVer = activeVersion?.version_number ?? detailItem!.ver;
        const targetLoader = activeVersion?.loaders?.[0] ?? detailItem!.loaders?.[0] ?? "";
        
        console.log('🔍 Active version:', activeVersion);
        console.log('🔍 Detail item:', detailItem);
        
        // Получаем URL для скачивания
        let downloadUrl = '';
        let filename = '';
        
        if (activeVersion) {
          // Ищем файл для скачивания в версии
          const primaryFile = activeVersion.files?.find((f: any) => f.primary) || activeVersion.files?.[0];
          console.log('📄 Primary file:', primaryFile);
          if (primaryFile) {
            downloadUrl = primaryFile.url;
            filename = primaryFile.filename;
          }
        }
        
        console.log('🔗 Download URL:', downloadUrl);
        console.log('📝 Filename:', filename);
        
        if (!downloadUrl) {
          throw new Error('Download URL not found');
        }
        
        // Симуляция прогресса
        let p = 0;
        const progressInterval = setInterval(() => {
          p += Math.random() * 15 + 5;
          if (p >= 90) p = 90;
          setInstallProgress(p);
        }, 100);
        
        // Скачиваем файл
        console.log('🚀 Invoking download_mod with params:', {
          url: downloadUrl,
          instanceId: selInst!.id.toString(),
          instanceName: selInst!.name,
          modType: detailItem!.type || 'mod',
          filename: filename,
          buildPath: selInst!.buildPath || gameDir || null
        });
        const { invoke } = await import('@tauri-apps/api/core');
        const filePath = await invoke('download_mod', {
          url: downloadUrl,
          instanceId: selInst!.id.toString(),
          instanceName: selInst!.name,
          modType: detailItem!.type || 'mod',
          filename: filename,
          buildPath: selInst!.buildPath || gameDir || null
        });
        
        console.log('✅ File downloaded to:', filePath);
        
        clearInterval(progressInterval);
        setInstallProgress(100);
        
        setTimeout(() => {
          const withoutThis = currentInstance!.installedMods.filter((m) => m.id !== detailItem!.id);
          updateInstance(selInst!.id, {
            installedMods: [...withoutThis, { 
              id: detailItem!.id, 
              name: detailItem!.name, 
              loader: targetLoader, 
              iconUrl: detailItem!.iconUrl, 
              desc: detailItem!.desc, 
              ver: targetVer,
              filename: filename,
              downloadUrl: downloadUrl,
              type: detailItem!.type,
              author: detailItem!.author
            }]
          });
          addHistory({ id: Date.now(), action: "install", modId: detailItem!.id, modName: detailItem!.name, modIcon: detailItem!.iconUrl, instId: selInst!.id, instName: selInst!.name, ver: targetVer ?? "", date: new Date().toISOString() });
          toast(`${isDifferentVersion ? "Switched to" : "Installed"} ${detailItem!.name} ${targetVer ?? ""}`, "success");
          setInstalling(false);
          setInstallProgress(0);
          setSelectedVersionId(null);
          setIsHoveringInstall(installBtnRef.current?.matches(':hover') ?? false);
        }, 1500);
      } catch (err) {
        console.error('❌ Installation failed:', err);
        console.error('Error type:', typeof err);
        console.error('Error details:', err);
        toast(`Failed to install: ${err}`, "warn");
        setInstalling(false);
        setInstallProgress(0);
      }
    }
  }

  const hasDeps = dependencies !== null && dependencies.length > 0;
  const gallery: any[] = projectData?.gallery ?? [];
  const hasScreenshots = gallery.length > 0;
  const tabs = ["description", "changelog", "versions", ...(hasScreenshots ? ["screenshots"] : []), ...(hasDeps ? ["dependencies"] : [])] as const;
  const categories: string[] = projectData?.categories ?? [];
  const license: string = projectData?.license?.id ?? null;
  const sourceUrl: string = projectData?.source_url ?? null;
  const showRemove = installed && isHoveringInstall;

  function relativeTime(dateStr: string) {
    const days = Math.floor((Date.now() - new Date(dateStr).getTime()) / 86400000);
    if (days === 0) return "today";
    if (days === 1) return "yesterday";
    if (days < 7) return `${days} days ago`;
    if (days < 14) return "last week";
    if (days < 30) return `${Math.floor(days / 7)} weeks ago`;
    if (days < 60) return "last month";
    return `${Math.floor(days / 30)} months ago`;
  }

  return (
    <>
    <style>{`
      @keyframes install-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.7; } }
      .cl-btn-install:hover { background: var(--accent) !important; color: #000 !important; transform: translateY(-1px); box-shadow: 0 4px 12px color-mix(in srgb, var(--accent) 40%, transparent); }
      .cl-btn-switch:hover { background: color-mix(in srgb, var(--accent) 20%, var(--bg-raised)) !important; transform: translateY(-1px); box-shadow: 0 4px 12px color-mix(in srgb, var(--accent) 30%, transparent); }
      .cl-btn-remove:hover { background: color-mix(in srgb, #f87171 20%, var(--bg-raised)) !important; transform: translateY(-1px); box-shadow: 0 4px 12px rgba(248,113,113,0.3); }
      .cl-btn-install, .cl-btn-switch, .cl-btn-remove { transition: all .15s ease !important; }
      @keyframes shimmer { 0% { background-position: -600px 0; } 100% { background-position: 600px 0; } }
      .skeleton {
        background: linear-gradient(90deg, var(--bg-raised) 25%, color-mix(in srgb, var(--bg-raised) 60%, var(--border)) 50%, var(--bg-raised) 75%);
        background-size: 600px 100%; animation: shimmer 1.4s infinite linear; border-radius: 6px;
      }
      .mod-description { font-size: 13px; line-height: 1.75; color: var(--text-secondary); }
      .mod-description h2 { font-size: 18px; font-weight: 800; color: var(--text-primary); margin: 22px 0 10px; }
      .mod-description h3 { font-size: 15px; font-weight: 700; color: var(--text-primary); margin: 18px 0 8px; }
      .mod-description h4 { font-size: 14px; font-weight: 700; color: var(--text-primary); margin: 14px 0 6px; }
      .mod-description h5 { font-size: 13px; font-weight: 700; color: var(--text-primary); margin: 12px 0 4px; }
      .mod-description p { margin-bottom: 8px; }
      .mod-description ul { padding-left: 20px; margin: 8px 0; list-style: disc; }
      .mod-description li { margin-bottom: 4px; }
      .mod-description a { color: var(--accent); text-decoration: underline; overflow-wrap: break-word; word-break: break-word; }
      .mod-description a:hover { opacity: 0.8; }
      .mod-description iframe { max-width: 100%; border: 1px solid var(--border); border-radius: 8px; }
      .mod-description strong { font-weight: 700; color: var(--text-primary); }
      .mod-description em { font-style: italic; }
      .mod-description code { background: var(--bg-raised); padding: 1px 6px; border-radius: 4px; font-size: 12px; font-family: 'JetBrains Mono', monospace; color: var(--text-primary); }
      .mod-description img { max-width: 100%; height: auto; border-radius: 8px; border: 1px solid var(--border); margin: 4px; display: inline-block; vertical-align: top; }
      .mod-description hr { border: none; border-top: 1px solid var(--border); margin: 16px 0; }
      .mod-description center { text-align: center; }
      .mod-description sup { font-size: 10px; vertical-align: super; }
      .mod-description sub { font-size: 10px; vertical-align: sub; }
      .mod-description blockquote { border-left: 3px solid var(--accent); padding-left: 12px; color: var(--text-muted); margin: 12px 0; font-style: italic; }
      .mod-description table { border-collapse: collapse; width: 100%; margin: 12px 0; font-size: 12px; }
      .mod-description th, .mod-description td { border: 1px solid var(--border); padding: 6px 10px; text-align: left; }
      .mod-description th { background: var(--bg-raised); font-weight: 700; color: var(--text-primary); }
      .ver-row { transition: background .12s; }
      .ver-row:hover { background: color-mix(in srgb, var(--accent) 5%, var(--bg-raised)) !important; }
      .ver-row.selected { background: color-mix(in srgb, var(--accent) 8%, var(--bg-raised)) !important; border-left: 3px solid var(--accent); }
    `}</style>
    <div className="page active" id="pg-mod-detail" style={{ padding: "20px 24px", width: "100%" }}>
      <button
        className="btn btn-ghost"
        onClick={() => goBackFromDetail()}
        style={{ marginBottom: 16, display: "flex", alignItems: "center", gap: 6, fontSize: 13, padding: "6px 12px" }}
      >
        <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
        {detailHistory.length > 0 ? "Back to previous mod" : detailFromPage === "instance-edit" ? "Instance Settings" : detailFromPage === "mod-detail" ? "Back" : detailFromPage || "Home"}
      </button>

      {/* Hero */}
      <ModDetailHeader
        item={detailItem}
        installed={installed}
        installedModVer={installedModVer}
        bestVersion={bestVersion}
        isLoading={isLoadingNow}
        projectData={projectData}
        isHoveringInstall={isHoveringInstall}
        setIsHoveringInstall={setIsHoveringInstall}
        installing={installing}
        installProgress={installProgress}
        showRemove={showRemove}
        disabled={disabled}
        onInstall={toggleInstall}
        onToggleDisabled={toggleDisabled}
        onShowFile={async () => {
          try {
            const installedMod = selInst?.installedMods.find((m) => m.id === detailItem?.id);
            if (!installedMod?.filename) return;
            const { invoke } = await import('@tauri-apps/api/core');
            const filePath = await invoke<string>('get_mod_file_path', {
              instanceId: selInst!.id.toString(),
              instanceName: selInst!.name,
              modType: installedMod.type || detailItem?.type || 'mod',
              filename: installedMod.filename,
              buildPath: selInst!.buildPath || gameDir || null
            });
            await invoke('reveal_file', { path: filePath });
          } catch (err) {
            toast(`Failed to open folder: ${err}`, "warn");
          }
        }}
      />

      {!bestVersion && !installed && versionList.length > 0 && (
        <div style={{ 
          background: "var(--bg-surface)", 
          border: "1px solid var(--border)",
          borderTop: "none",
          padding: "12px 24px",
          marginTop: 0,
        }}>
          <div style={{ 
            padding: "12px 16px", 
            background: "color-mix(in srgb, #f59e0b 10%, var(--bg-raised))", 
            border: "1px solid color-mix(in srgb, #f59e0b 30%, transparent)", 
            borderRadius: 8, 
            fontSize: 12, 
            color: "#fbbf24",
            display: "flex",
            alignItems: "flex-start",
            gap: 10
          }}>
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} style={{ flexShrink: 0, marginTop: 1 }}>
              <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/>
              <line x1="12" y1="9" x2="12" y2="13"/>
              <line x1="12" y1="17" x2="12.01" y2="17"/>
            </svg>
            <div>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>Несовместимые версии</div>
              <div style={{ lineHeight: 1.4 }}>
                Мод не имеет версий, совместимых с <strong>{selInst?.loader} {selInst?.version}</strong>.
                <br />
                Доступные версии: {Array.from(new Set(versionList.flatMap(v => v.game_versions ?? []))).slice(0, 5).join(', ')}
                {Array.from(new Set(versionList.flatMap(v => v.game_versions ?? []))).length > 5 && '...'}
                <br />
                Перейдите на вкладку "Versions" для ручного выбора версии.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Install progress bar */}
      <div style={{ background: "var(--bg-surface)", border: "1px solid var(--border)", borderTop: "none", borderBottom: "none", height: installing ? 4 : 0, overflow: "hidden" }}>
        <div style={{ height: 4, width: `${installProgress}%`, background: "linear-gradient(90deg, var(--accent), color-mix(in srgb, var(--accent) 70%, #fff))", boxShadow: "0 0 10px var(--accent)", transition: "width 0.06s ease-out" }} />
      </div>

      {/* Tabs */}
      <div style={{ display: "flex", background: "var(--bg-surface)", border: "1px solid var(--border)", borderTop: "1px solid var(--border-light)", borderBottom: "none", padding: "0 16px", marginTop: 16, borderRadius: "12px 12px 0 0" }}>
        {tabs.map((t) => (
          <div key={t} onClick={() => setTab(t as typeof tab)} style={{ padding: "11px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer", borderBottom: `2px solid ${tab === t ? "var(--accent)" : "transparent"}`, color: tab === t ? "var(--accent)" : "var(--text-secondary)", transition: "all .15s", textTransform: "capitalize", userSelect: "none" }}>
            {t.charAt(0).toUpperCase() + t.slice(1)}
          </div>
        ))}
      </div>

      {/* Main content + sidebar */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 260px", overflow: "hidden", borderRadius: "0 0 12px 12px" }}>
        <div style={{ background: "var(--bg-surface)", border: "1px solid var(--border)", borderRight: "none", borderTop: "1px solid var(--border-light)", padding: 24, minHeight: "calc(100vh - 300px)", borderRadius: "0 0 0 12px" }}>

          {tab === "description" && (
            isLoadingNow ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {[90,75,85,60,8,80,70,88,8,200,8,65,78,50].map((w, i) => (
                  <div key={i} className="skeleton" style={{ height: w > 50 ? 16 : w, width: w > 50 ? `${w}%` : "100%", borderRadius: w > 50 ? 4 : 8 }} />
                ))}
              </div>
            ) : <DescriptionContent src={fullDesc ?? detailItem.desc ?? ""} onViewImage={(url) => setViewingScreenshot(url)} />
          )}

          {tab === "changelog" && (
            <div>
              {loadingCL ? (
                <div style={{ color: "var(--text-muted)", padding: 40, textAlign: "center" }}>Loading changelog…</div>
              ) : !changelog?.length ? (
                <div style={{ color: "var(--text-muted)", padding: 40, textAlign: "center" }}>No versions found.</div>
              ) : (() => {
                let allGV: string[] = [];
                let allCh: string[] = [];
                let totalPages = 1;
                let error: any = null;
                try {
                  allGV = Array.from(new Set(changelog.flatMap((v: any) => (v.game_versions || []) as string[]))).sort((a: any, b: any) => b.localeCompare(a, undefined, { numeric: true })) as string[];
                  allCh = Array.from(new Set(changelog.map((v: any) => v.version_type ?? "release"))) as string[];
                  totalPages = Math.ceil(filteredChangelog.length / CHANGELOG_PER_PAGE) || 1;
                } catch (e) { error = e; }

                if (error) {
                  return <div style={{ color: "var(--text-muted)", padding: 40, textAlign: "center" }}>Changelog error: {String(error)}</div>;
                }

                const paginationPill = (label: React.ReactNode, onClick: () => void, active = false, disabled = false) => (
                  <button onClick={onClick} disabled={disabled} style={{ height: 30, padding: "0 11px", borderRadius: 8, border: "1px solid var(--border)", background: active ? "var(--accent)" : "var(--bg-raised)", color: active ? "#000" : disabled ? "var(--text-muted)" : "var(--text-secondary)", cursor: disabled ? "default" : "pointer", fontSize: 12, fontWeight: active ? 700 : 500, display: "flex", alignItems: "center", gap: 5, whiteSpace: "nowrap" }}>{label}</button>
                );
                const pages: (number | "...")[] = [];
                for (let i = 0; i < totalPages; i++) {
                  if (i === 0 || i === totalPages - 1 || Math.abs(i - changelogPage) <= 1) pages.push(i);
                  else if (pages[pages.length - 1] !== "...") pages.push("...");
                }
                    return (
                    <>
                    {/* Filter bar + pagination in one row */}
                    <div style={{ display: "flex", alignItems: "center", marginBottom: 16 }}>
                      {/* Filters */}
                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        {/* Game version dropdown */}
                        <div style={{ position: "relative" }}>
                          <button onClick={() => { setClFilterDropdown(clFilterDropdown === "gameVer" ? null : "gameVer"); setClGameVerSearch(""); }} style={{ height: 34, padding: "0 12px", borderRadius: 8, cursor: "pointer", border: `1px solid ${clFilterGameVer ? "var(--accent)" : "var(--border)"}`, background: clFilterGameVer ? "color-mix(in srgb, var(--accent) 12%, var(--bg-raised))" : "var(--bg-raised)", color: clFilterGameVer ? "var(--accent)" : "var(--text-secondary)", fontSize: 13, fontWeight: 600, display: "flex", alignItems: "center", gap: 7 }}>
                            <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
                            {clFilterGameVer ?? "Game versions"}
                            <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}><path d="M6 9l6 6 6-6"/></svg>
                          </button>
                          {clFilterDropdown === "gameVer" && (
                            <div style={{ position: "absolute", top: 38, left: 0, zIndex: 100, background: "var(--bg-surface)", border: "1px solid var(--border)", borderRadius: 10, padding: 6, minWidth: 180, boxShadow: "0 8px 24px rgba(0,0,0,0.4)" }}>
                              <div style={{ position: "relative", marginBottom: 4 }}>
                                <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" strokeWidth={2} style={{ position: "absolute", left: 9, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>
                                <input autoFocus value={clGameVerSearch} onChange={e => setClGameVerSearch(e.target.value)} placeholder="Search versions..." style={{ width: "100%", padding: "6px 8px 6px 28px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--bg-raised)", color: "var(--text-primary)", fontSize: 12, outline: "none", boxSizing: "border-box" }} />
                              </div>
                              <div style={{ maxHeight: 220, overflowY: "auto" }}>
                                <div onClick={() => { setClFilterGameVer(null); setClFilterDropdown(null); setChangelogPage(0); setClGameVerSearch(""); }} style={{ padding: "7px 10px", borderRadius: 6, cursor: "pointer", fontSize: 12, color: !clFilterGameVer ? "var(--accent)" : "var(--text-secondary)", fontWeight: !clFilterGameVer ? 700 : 400, background: !clFilterGameVer ? "color-mix(in srgb, var(--accent) 10%, transparent)" : "transparent" }}>All versions</div>
                                {allGV.filter(gv => gv.includes(clGameVerSearch)).map(gv => (
                                  <div key={gv} onClick={() => { setClFilterGameVer(gv); setClFilterDropdown(null); setChangelogPage(0); setClGameVerSearch(""); }} style={{ padding: "7px 10px", borderRadius: 6, cursor: "pointer", fontSize: 12, fontFamily: "'JetBrains Mono',monospace", color: clFilterGameVer === gv ? "var(--accent)" : "var(--text-secondary)", fontWeight: clFilterGameVer === gv ? 700 : 400, background: clFilterGameVer === gv ? "color-mix(in srgb, var(--accent) 10%, transparent)" : "transparent" }}>{gv}</div>
                                ))}
                                {allGV.filter(gv => gv.includes(clGameVerSearch)).length === 0 && <div style={{ padding: "7px 10px", fontSize: 12, color: "var(--text-muted)", fontStyle: "italic" }}>No versions found</div>}
                              </div>
                            </div>
                          )}
                        </div>
                        {/* Channel dropdown */}
                        <div style={{ position: "relative" }}>
                          <button onClick={() => setClFilterDropdown(clFilterDropdown === "channel" ? null : "channel")} style={{ height: 34, padding: "0 12px", borderRadius: 8, cursor: "pointer", border: `1px solid ${clFilterChannel ? "var(--accent)" : "var(--border)"}`, background: clFilterChannel ? "color-mix(in srgb, var(--accent) 12%, var(--bg-raised))" : "var(--bg-raised)", color: clFilterChannel ? "var(--accent)" : "var(--text-secondary)", fontSize: 13, fontWeight: 600, display: "flex", alignItems: "center", gap: 7 }}>
                            <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
                            {clFilterChannel ? clFilterChannel.charAt(0).toUpperCase() + clFilterChannel.slice(1) : "Channels"}
                            <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}><path d="M6 9l6 6 6-6"/></svg>
                          </button>
                          {clFilterDropdown === "channel" && (
                            <div style={{ position: "absolute", top: 38, left: 0, zIndex: 100, background: "var(--bg-surface)", border: "1px solid var(--border)", borderRadius: 10, padding: 6, minWidth: 140, boxShadow: "0 8px 24px rgba(0,0,0,0.4)" }}>
                              <div onClick={() => { setClFilterChannel(null); setClFilterDropdown(null); setChangelogPage(0); }} style={{ padding: "7px 10px", borderRadius: 6, cursor: "pointer", fontSize: 12, color: !clFilterChannel ? "var(--accent)" : "var(--text-secondary)", fontWeight: !clFilterChannel ? 700 : 400, background: !clFilterChannel ? "color-mix(in srgb, var(--accent) 10%, transparent)" : "transparent" }}>All channels</div>
                              {allCh.map(ch => <div key={ch} onClick={() => { setClFilterChannel(ch); setClFilterDropdown(null); setChangelogPage(0); }} style={{ padding: "7px 10px", borderRadius: 6, cursor: "pointer", fontSize: 12, color: clFilterChannel === ch ? "var(--accent)" : "var(--text-secondary)", fontWeight: clFilterChannel === ch ? 700 : 400, background: clFilterChannel === ch ? "color-mix(in srgb, var(--accent) 10%, transparent)" : "transparent", textTransform: "capitalize" }}>{ch}</div>)}
                            </div>
                          )}
                        </div>
                        {(clFilterGameVer || clFilterChannel) && (
                          <button onClick={() => { setClFilterGameVer(null); setClFilterChannel(null); setChangelogPage(0); }} style={{ height: 34, padding: "0 10px", borderRadius: 8, cursor: "pointer", border: "1px solid var(--border)", background: "transparent", color: "var(--text-muted)", fontSize: 12 }}>✕ Clear</button>
                        )}
                        {clFilterDropdown && <div style={{ position: "fixed", inset: 0, zIndex: 99 }} onClick={() => setClFilterDropdown(null)} />}
                      </div>
                      {/* Pagination right */}
                      {totalPages > 1 && (
                        <div style={{ flex: 1, display: "flex", justifyContent: "flex-end", gap: 4 }}>
                          {paginationPill(<><svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}><path d="M15 18l-6-6 6-6"/></svg> Prev</>, () => setChangelogPage(p => Math.max(0, p - 1)), false, changelogPage === 0)}
                          {pages.map((p, idx) => p === "..." ? <span key={`e${idx}`} style={{ padding: "0 4px", fontSize: 12, color: "var(--text-muted)", display: "flex", alignItems: "center" }}>…</span> : <React.Fragment key={p}>{paginationPill(String((p as number) + 1), () => setChangelogPage(p as number), p === changelogPage)}</React.Fragment>)}
                          {paginationPill(<>Next <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}><path d="M9 18l6-6-6-6"/></svg></>, () => setChangelogPage(p => Math.min(totalPages - 1, p + 1)), false, changelogPage >= totalPages - 1)}
                        </div>
                      )}
                    </div>

                    {/* Entries */}
                    {filteredChangelog.length === 0 ? (
                      <div style={{ color: "var(--text-muted)", padding: 40, textAlign: "center", fontSize: 13 }}>No versions match the selected filters.</div>
                    ) : filteredChangelog.slice(changelogPage * CHANGELOG_PER_PAGE, (changelogPage + 1) * CHANGELOG_PER_PAGE).map((v: any, idx: number) => {
                      const installedMod = selInst?.installedMods.find((m: any) => m.id === detailItem!.id);
                      const isThisVersionInstalled = installedMod?.ver === v.version_number;
                      const isAnyVersionInstalled = !!installedMod;
                      const isLatest = idx === 0 && changelogPage === 0 && !clFilterGameVer && !clFilterChannel;

                      async function installVersion() {
                        if (!selInst) { toast("Select an instance first", "warn"); return; }
                        if (installingVersionId) return;
                        setInstallingVersionId(v.id);
                        setInstalling(true);
                        setInstallProgress(0);
                        
                        try {
                          // Получаем URL для скачивания
                          const primaryFile = v.files?.find((f: any) => f.primary) || v.files?.[0];
                          if (!primaryFile) {
                            throw new Error('Download file not found');
                          }
                          
                          const downloadUrl = primaryFile.url;
                          const filename = primaryFile.filename;
                          
                          // Симуляция прогресса
                          let p = 0;
                          const progressInterval = setInterval(() => {
                            p += Math.random() * 15 + 5;
                            if (p >= 90) p = 90;
                            setInstallProgress(p);
                          }, 100);
                          
                          // Скачиваем файл
                          const { invoke } = await import('@tauri-apps/api/core');
                          await invoke('download_mod', {
                            url: downloadUrl,
                            instanceId: selInst!.id.toString(),
                            instanceName: selInst!.name,
                            modType: detailItem!.type || 'mod',
                            filename: filename,
                            buildPath: selInst!.buildPath || gameDir || null
                          });
                          
                          clearInterval(progressInterval);
                          setInstallProgress(100);
                          
                          setTimeout(() => {
                            const withoutThis = selInst!.installedMods.filter((m: any) => m.id !== detailItem!.id);
                            updateInstance(selInst!.id, { 
                              installedMods: [...withoutThis, { 
                                id: detailItem!.id, 
                                name: detailItem!.name, 
                                loader: v.loaders?.[0] ?? detailItem!.loaders?.[0] ?? "", 
                                iconUrl: detailItem!.iconUrl, 
                                desc: detailItem!.desc, 
                                ver: v.version_number,
                                filename: filename,
                                downloadUrl: downloadUrl,
                                type: detailItem!.type,
                                author: detailItem!.author
                              }] 
                            });
                            addHistory({ id: Date.now(), action: "install", modId: detailItem!.id, modName: detailItem!.name, modIcon: detailItem!.iconUrl, instId: selInst!.id, instName: selInst!.name, ver: v.version_number, date: new Date().toISOString() });
                            toast(`Installed ${detailItem!.name} ${v.version_number}`, "success");
                            setInstalling(false); 
                            setInstallProgress(0); 
                            setInstallingVersionId(null);
                          }, 1500);
                        } catch (err) {
                          console.error('Installation failed:', err);
                          toast(`Failed to install: ${err}`, "warn");
                          setInstalling(false);
                          setInstallProgress(0);
                          setInstallingVersionId(null);
                        }
                      }

                      async function removeVersion() {
                        if (!selInst) return;
                        const modToRemove = selInst.installedMods.find((m: any) => m.id === detailItem!.id);
                        console.log('🗑️ Attempting to remove version:', {
                          modId: detailItem!.id,
                          modName: detailItem!.name,
                          modToRemove: modToRemove,
                          hasFilename: !!modToRemove?.filename
                        });
                        
                        if (modToRemove?.filename) {
                          try {
                            console.log('🗑️ Deleting mod file:', modToRemove.filename);
                            const { invoke } = await import('@tauri-apps/api/core');
                            await invoke('delete_mod', {
                              instanceId: selInst.id.toString(),
                              instanceName: selInst.name,
                              modType: detailItem!.type || 'mod',
                              filename: modToRemove.filename,
                              buildPath: selInst.buildPath || gameDir || null
                            });
                            console.log('✅ Mod file deleted successfully');
                          } catch (err) {
                            console.error('❌ Failed to delete mod file:', err);
                            toast(`Failed to delete mod file: ${err}`, "warn");
                          }
                        } else {
                          console.warn('⚠️ No filename found for mod, cannot delete file');
                          toast(`Warning: Mod file not deleted (no filename stored)`, "warn");
                        }
                        updateInstance(selInst.id, { installedMods: selInst.installedMods.filter((m: any) => m.id !== detailItem!.id) });
                        toast(`Removed ${detailItem!.name}`, "info");
                      }

                      return (
                        <div key={v.id} style={{ paddingBottom: 24, marginBottom: 24, borderBottom: "1px solid var(--border-light)" }}>
                          <div style={{ display: "flex", alignItems: "flex-start", gap: 12, marginBottom: 12 }}>
                            {/* Green dot for latest version */}
                            {isLatest && (
                              <div style={{ 
                                width: 8, 
                                height: 8, 
                                borderRadius: "50%", 
                                background: "var(--accent)", 
                                marginTop: 6,
                                boxShadow: "0 0 8px var(--accent)",
                                flexShrink: 0
                              }} />
                            )}
                            
                            <div style={{ flex: 1, minWidth: 0 }}>
                              {/* Version info row */}
                              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
                                <span style={{ fontSize: 15, fontWeight: 800, padding: "4px 12px", borderRadius: 8, background: "color-mix(in srgb, var(--accent) 15%, var(--bg-raised))", border: "1px solid var(--accent)", color: "var(--accent)", fontFamily: "'JetBrains Mono',monospace" }}>{v.version_number}</span>
                                {isLatest && (
                                  <span style={{ fontSize: 11, fontWeight: 700, padding: "3px 8px", borderRadius: 6, background: "color-mix(in srgb, var(--accent) 20%, var(--bg-raised))", border: "1px solid color-mix(in srgb, var(--accent) 50%, transparent)", color: "var(--accent)", textTransform: "uppercase", letterSpacing: "0.03em" }}>Latest</span>
                                )}
                                <span style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 500 }}>Released {relativeTime(v.date_published)}</span>
                                <div style={{ marginLeft: "auto" }}>
                                  {isThisVersionInstalled ? (
                                    <button className="cl-btn-remove" onClick={removeVersion} style={{ height: 32, padding: "0 14px", borderRadius: 7, border: "1px solid #f87171", background: "color-mix(in srgb, #f87171 10%, var(--bg-raised))", color: "#f87171", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}>
                                      <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="#f87171" strokeWidth={2}><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
                                      Remove
                                    </button>
                                  ) : installingVersionId === v.id ? (
                                    <button disabled style={{ height: 32, padding: "0 14px", borderRadius: 7, border: "1px solid var(--accent)", background: "var(--accent)", color: "#000", fontSize: 13, fontWeight: 700, cursor: "default", display: "flex", alignItems: "center", gap: 6, animation: "install-pulse 0.8s ease-in-out infinite", minWidth: 100 }}>
                                      {Math.round(installProgress)}%
                                    </button>
                                  ) : (
                                    <button className={isAnyVersionInstalled ? "cl-btn-switch" : "cl-btn-install"} onClick={installVersion} disabled={!!installingVersionId} style={{ height: 32, padding: "0 14px", borderRadius: 7, border: "1px solid var(--accent)", background: isAnyVersionInstalled ? "color-mix(in srgb, var(--accent) 10%, var(--bg-raised))" : "var(--accent)", color: isAnyVersionInstalled ? "var(--accent)" : "#000", fontSize: 13, fontWeight: 700, cursor: installingVersionId ? "default" : "pointer", display: "flex", alignItems: "center", gap: 6, opacity: installingVersionId ? 0.5 : 1 }}>
                                      <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}><path d="M12 3v13M6 11l6 6 6-6"/><path d="M4 20h16"/></svg>
                                      {isAnyVersionInstalled ? "Switch" : "Install"}
                                    </button>
                                  )}
                                </div>
                              </div>

                              {/* Game versions + Loaders row */}
                              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
                                {/* Minecraft versions */}
                                {(v.game_versions ?? []).slice(0, 4).map((gv: string) => (
                                  <span key={gv} style={{ fontSize: 11, fontWeight: 600, padding: "3px 8px", borderRadius: 5, background: "var(--bg-raised)", border: "1px solid var(--border)", color: "var(--text-secondary)", fontFamily: "'JetBrains Mono',monospace" }}>
                                    {gv}
                                  </span>
                                ))}
                                {(v.game_versions ?? []).length > 4 && (
                                  <span style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 600, padding: "3px 6px" }}>
                                    +{v.game_versions.length - 4} more
                                  </span>
                                )}
                                
                                {/* Loaders */}
                                {v.loaders?.map((l: string) => {
                                  const col = LOADER_COLORS[l.toLowerCase()] ?? "#94a3b8";
                                  return (
                                    <span key={l} style={{ fontSize: 10, fontWeight: 700, padding: "3px 8px", borderRadius: 5, background: col + "22", border: `1px solid ${col}88`, color: col, textTransform: "uppercase", letterSpacing: "0.03em" }}>
                                      {l}
                                    </span>
                                  );
                                })}
                              </div>

                              {/* Changelog content */}
                              {v.changelog
                                ? <div className="mod-description" style={{ fontSize: 13, lineHeight: 1.65, color: "var(--text-secondary)" }}><ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeRaw]}>{preprocessMarkdown(v.changelog)}</ReactMarkdown></div>
                                : <div style={{ fontSize: 13, color: "var(--text-muted)", fontStyle: "italic" }}>No changelog provided.</div>
                              }
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </>
                );
              })()}
            </div>
          )}

          {tab === "versions" && (
            <div>
              {/* Filter bar */}
              {(() => {
                const allGameVers = Array.from(new Set(versionList.flatMap(v => v.game_versions ?? []))).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
                const allChannels = Array.from(new Set(versionList.map(v => v.version_type ?? "release")));
                const filteredList = versionList.filter(v => {
                  if (filterGameVer && !(v.game_versions ?? []).includes(filterGameVer)) return false;
                  if (filterChannel && (v.version_type ?? "release") !== filterChannel) return false;
                  return true;
                });

                return (
                  <>
                    <div style={{ display: "flex", alignItems: "center", marginBottom: 16 }}>
                    <div style={{ display: "flex", gap: 8, position: "relative", alignItems: "center" }}>
                      {/* Game versions filter */}
                      <div style={{ position: "relative" }}>
                        <button
                          onClick={() => { setFilterDropdown(filterDropdown === "gameVer" ? null : "gameVer"); setGameVerSearch(""); }}
                          style={{
                            height: 34, padding: "0 12px", borderRadius: 8, cursor: "pointer",
                            border: `1px solid ${filterGameVer ? "var(--accent)" : "var(--border)"}`,
                            background: filterGameVer ? "color-mix(in srgb, var(--accent) 12%, var(--bg-raised))" : "var(--bg-raised)",
                            color: filterGameVer ? "var(--accent)" : "var(--text-secondary)",
                            fontSize: 13, fontWeight: 600, display: "flex", alignItems: "center", gap: 7,
                          }}
                        >
                          <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
                          {filterGameVer ?? "Game versions"}
                          <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}><path d="M6 9l6 6 6-6"/></svg>
                        </button>
                        {filterDropdown === "gameVer" && (
                          <div style={{ position: "absolute", top: 38, left: 0, zIndex: 100, background: "var(--bg-surface)", border: "1px solid var(--border)", borderRadius: 10, padding: 6, minWidth: 180, boxShadow: "0 8px 24px rgba(0,0,0,0.4)" }}>
                            {/* Search input */}
                            <div style={{ position: "relative", marginBottom: 4 }}>
                              <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" strokeWidth={2} style={{ position: "absolute", left: 9, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}>
                                <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
                              </svg>
                              <input
                                autoFocus
                                value={gameVerSearch}
                                onChange={e => setGameVerSearch(e.target.value)}
                                placeholder="Search versions..."
                                style={{ width: "100%", padding: "6px 8px 6px 28px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--bg-raised)", color: "var(--text-primary)", fontSize: 12, outline: "none", boxSizing: "border-box" }}
                              />
                            </div>
                            <div style={{ maxHeight: 220, overflowY: "auto" }}>
                              <div
                                onClick={() => { setFilterGameVer(null); setFilterDropdown(null); setVersionsPage(0); setGameVerSearch(""); }}
                                style={{ padding: "7px 10px", borderRadius: 6, cursor: "pointer", fontSize: 12, color: !filterGameVer ? "var(--accent)" : "var(--text-secondary)", fontWeight: !filterGameVer ? 700 : 400, background: !filterGameVer ? "color-mix(in srgb, var(--accent) 10%, transparent)" : "transparent" }}
                              >All versions</div>
                              {allGameVers.filter(gv => gv.includes(gameVerSearch)).map(gv => (
                                <div key={gv}
                                  onClick={() => { setFilterGameVer(gv); setFilterDropdown(null); setVersionsPage(0); setGameVerSearch(""); }}
                                  style={{ padding: "7px 10px", borderRadius: 6, cursor: "pointer", fontSize: 12, fontFamily: "'JetBrains Mono',monospace", color: filterGameVer === gv ? "var(--accent)" : "var(--text-secondary)", fontWeight: filterGameVer === gv ? 700 : 400, background: filterGameVer === gv ? "color-mix(in srgb, var(--accent) 10%, transparent)" : "transparent" }}
                                >{gv}</div>
                              ))}
                              {allGameVers.filter(gv => gv.includes(gameVerSearch)).length === 0 && (
                                <div style={{ padding: "7px 10px", fontSize: 12, color: "var(--text-muted)", fontStyle: "italic" }}>No versions found</div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Channel filter */}
                      <div style={{ position: "relative" }}>
                        <button
                          onClick={() => setFilterDropdown(filterDropdown === "channel" ? null : "channel")}
                          style={{
                            height: 34, padding: "0 12px", borderRadius: 8, cursor: "pointer",
                            border: `1px solid ${filterChannel ? "var(--accent)" : "var(--border)"}`,
                            background: filterChannel ? "color-mix(in srgb, var(--accent) 12%, var(--bg-raised))" : "var(--bg-raised)",
                            color: filterChannel ? "var(--accent)" : "var(--text-secondary)",
                            fontSize: 13, fontWeight: 600, display: "flex", alignItems: "center", gap: 7,
                          }}
                        >
                          <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
                          {filterChannel ? filterChannel.charAt(0).toUpperCase() + filterChannel.slice(1) : "Channels"}
                          <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}><path d="M6 9l6 6 6-6"/></svg>
                        </button>
                        {filterDropdown === "channel" && (
                          <div style={{ position: "absolute", top: 38, left: 0, zIndex: 100, background: "var(--bg-surface)", border: "1px solid var(--border)", borderRadius: 10, padding: 6, minWidth: 140, boxShadow: "0 8px 24px rgba(0,0,0,0.4)" }}>
                            <div
                              onClick={() => { setFilterChannel(null); setFilterDropdown(null); setVersionsPage(0); }}
                              style={{ padding: "7px 10px", borderRadius: 6, cursor: "pointer", fontSize: 12, color: !filterChannel ? "var(--accent)" : "var(--text-secondary)", fontWeight: !filterChannel ? 700 : 400, background: !filterChannel ? "color-mix(in srgb, var(--accent) 10%, transparent)" : "transparent" }}
                            >All channels</div>
                            {allChannels.map(ch => (
                              <div key={ch}
                                onClick={() => { setFilterChannel(ch); setFilterDropdown(null); setVersionsPage(0); }}
                                style={{ padding: "7px 10px", borderRadius: 6, cursor: "pointer", fontSize: 12, color: filterChannel === ch ? "var(--accent)" : "var(--text-secondary)", fontWeight: filterChannel === ch ? 700 : 400, background: filterChannel === ch ? "color-mix(in srgb, var(--accent) 10%, transparent)" : "transparent", textTransform: "capitalize" }}
                              >{ch}</div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Clear filters */}
                      {(filterGameVer || filterChannel) && (
                        <button
                          onClick={() => { setFilterGameVer(null); setFilterChannel(null); setVersionsPage(0); }}
                          style={{ height: 34, padding: "0 10px", borderRadius: 8, cursor: "pointer", border: "1px solid var(--border)", background: "transparent", color: "var(--text-muted)", fontSize: 12 }}
                        >✕ Clear</button>
                      )}

                      {/* Close dropdown on outside click */}
                      {filterDropdown && (
                        <div style={{ position: "fixed", inset: 0, zIndex: 99 }} onClick={() => setFilterDropdown(null)} />
                      )}
                    </div>{/* end inner filters */}

                      {/* Pagination — sibling of filters, pushed right */}
                      <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "flex-end" }}>
                        {(() => {
                          const totalPages = Math.ceil(filteredVersionList.length / VERSIONS_PER_PAGE);
                          if (totalPages <= 1) return null;

                          const pill = (content2: React.ReactNode, onClick: () => void, active = false, disabled = false) => (
                            <button
                              onClick={onClick}
                              disabled={disabled}
                              style={{
                                height: 32, padding: "0 12px", borderRadius: 8,
                                border: "1px solid var(--border)",
                                background: active ? "var(--accent)" : "var(--bg-raised)",
                                color: active ? "#000" : disabled ? "var(--text-muted)" : "var(--text-secondary)",
                                cursor: disabled ? "default" : "pointer",
                                fontSize: 12, fontWeight: active ? 700 : 500,
                                display: "flex", alignItems: "center", gap: 5,
                                transition: "background .12s, color .12s",
                                whiteSpace: "nowrap",
                              }}
                            >{content2}</button>
                          );

                          const pages: (number | "...")[] = [];
                          for (let i = 0; i < totalPages; i++) {
                            if (i === 0 || i === totalPages - 1 || Math.abs(i - versionsPage) <= 1) {
                              pages.push(i);
                            } else if (pages[pages.length - 1] !== "...") {
                              pages.push("...");
                            }
                          }

                          const from = versionsPage * VERSIONS_PER_PAGE + 1;
                          const to = Math.min((versionsPage + 1) * VERSIONS_PER_PAGE, filteredVersionList.length);

                          return (
                            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                              {pill(<><svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}><path d="M15 18l-6-6 6-6"/></svg> Prev</>, () => setVersionsPage(p => Math.max(0, p - 1)), false, versionsPage === 0)}
                              {pages.map((p, idx) =>
                                p === "..." ? (
                                  <span key={`e${idx}`} style={{ padding: "0 4px", fontSize: 12, color: "var(--text-muted)" }}>…</span>
                                ) : (
                                  pill(String((p as number) + 1), () => setVersionsPage(p as number), p === versionsPage)
                                )
                              )}
                              {pill(<>Next <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}><path d="M9 18l6-6-6-6"/></svg></>, () => setVersionsPage(p => Math.min(totalPages - 1, p + 1)), false, versionsPage >= totalPages - 1)}

                            </div>
                          );
                        })()}
                      </div>
                    </div>{/* outer row */}
                  </>
                );
              })()}



              {loadingVersions ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                  {[...Array(8)].map((_, i) => <div key={i} className="skeleton" style={{ height: 56, borderRadius: 6, marginBottom: 1 }} />)}
                </div>
              ) : versionList.length === 0 ? (
                <div style={{ color: "var(--text-muted)", padding: 60, textAlign: "center", fontSize: 13 }}>No versions found.</div>
              ) : filteredVersionList.length === 0 ? (
                <div style={{ color: "var(--text-muted)", padding: 60, textAlign: "center", fontSize: 13 }}>No versions match the selected filters.</div>
              ) : (
                <div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 140px 120px 100px 100px", padding: "0 14px 8px", borderBottom: "1px solid var(--border)", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.07em", color: "var(--text-muted)", gap: 12 }}>
                    <div>Name</div><div>Game version</div><div>Platforms</div><div>Published</div><div style={{ textAlign: "right" }}></div>
                  </div>

                  {filteredVersionList.slice(versionsPage * VERSIONS_PER_PAGE, (versionsPage + 1) * VERSIONS_PER_PAGE).map((v) => {
                    const installedMod = selInst?.installedMods.find((m: any) => m.id === detailItem!.id);
                    const isThisInstalled = installedMod?.ver === v.version_number;
                    const isAnyInstalled = !!installedMod;

                    async function installVer() {
                      if (!selInst) { toast("Select an instance first", "warn"); return; }
                      if (installingVersionId) return;
                      setInstallingVersionId(v.id);
                      setInstalling(true);
                      setInstallProgress(0);
                      
                      try {
                        // Получаем URL для скачивания
                        const primaryFile = v.files?.find((f: any) => f.primary) || v.files?.[0];
                        if (!primaryFile) {
                          throw new Error('Download file not found');
                        }
                        
                        const downloadUrl = primaryFile.url;
                        const filename = primaryFile.filename;
                        
                        // Симуляция прогресса
                        let p = 0;
                        const progressInterval = setInterval(() => {
                          p += Math.random() * 15 + 5;
                          if (p >= 90) p = 90;
                          setInstallProgress(p);
                        }, 100);
                        
                        // Скачиваем файл
                        const { invoke } = await import('@tauri-apps/api/core');
                        await invoke('download_mod', {
                          url: downloadUrl,
                          instanceId: selInst!.id.toString(),
                          instanceName: selInst!.name,
                          modType: detailItem!.type || 'mod',
                          filename: filename,
                          buildPath: selInst!.buildPath || gameDir || null
                        });
                        
                        clearInterval(progressInterval);
                        setInstallProgress(100);
                        
                        setTimeout(() => {
                          const without = selInst!.installedMods.filter((m: any) => m.id !== detailItem!.id);
                          updateInstance(selInst!.id, { 
                            installedMods: [...without, { 
                              id: detailItem!.id, 
                              name: detailItem!.name, 
                              loader: v.loaders?.[0] ?? detailItem!.loaders?.[0] ?? "", 
                              iconUrl: detailItem!.iconUrl, 
                              desc: detailItem!.desc, 
                              ver: v.version_number,
                              filename: filename,
                              downloadUrl: downloadUrl,
                              type: detailItem!.type,
                              author: detailItem!.author
                            }] 
                          });
                          addHistory({ id: Date.now(), action: "install", modId: detailItem!.id, modName: detailItem!.name, modIcon: detailItem!.iconUrl, instId: selInst!.id, instName: selInst!.name, ver: v.version_number, date: new Date().toISOString() });
                          toast(`${isAnyInstalled ? "Switched to" : "Installed"} ${detailItem!.name} ${v.version_number}`, "success");
                          setInstalling(false); 
                          setInstallProgress(0); 
                          setInstallingVersionId(null);
                        }, 1500);
                      } catch (err) {
                        console.error('Installation failed:', err);
                        toast(`Failed to install: ${err}`, "warn");
                        setInstalling(false);
                        setInstallProgress(0);
                        setInstallingVersionId(null);
                      }
                    }

                    async function removeVer() {
                      if (!selInst) return;
                      const modToRemove = selInst.installedMods.find((m: any) => m.id === detailItem!.id);
                      if (modToRemove?.filename) {
                        try {
                          const { invoke } = await import('@tauri-apps/api/core');
                          await invoke('delete_mod', {
                            instanceId: selInst.id.toString(),
                            instanceName: selInst.name,
                            modType: detailItem!.type || 'mod',
                            filename: modToRemove.filename,
                            buildPath: selInst.buildPath || gameDir || null
                          });
                        } catch (err) {
                          console.error('Failed to delete mod file:', err);
                        }
                      }
                      updateInstance(selInst.id, { installedMods: selInst.installedMods.filter((m: any) => m.id !== detailItem!.id) });
                      toast(`Removed ${detailItem!.name}`, "info");
                    }

                    return (
                      <div
                        key={v.id}
                        className="ver-row"
                        style={{
                          display: "grid", gridTemplateColumns: "1fr 140px 120px 100px 100px",
                          padding: "11px 14px", gap: 12, alignItems: "center",
                          borderBottom: "1px solid var(--border-light)",
                          borderLeft: isThisInstalled ? "3px solid var(--accent)" : "3px solid transparent",
                          background: isThisInstalled ? "color-mix(in srgb, var(--accent) 6%, var(--bg-raised))" : "transparent",
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 2 }}>
                            <span style={{ fontSize: 13, fontWeight: 700, color: isThisInstalled ? "var(--accent)" : "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {v.version_number}
                            </span>
                            {isThisInstalled && <span style={{ fontSize: 10, fontWeight: 700, padding: "1px 5px", borderRadius: 3, background: "color-mix(in srgb, var(--accent) 20%, var(--bg-raised))", color: "var(--accent)", flexShrink: 0 }}>installed</span>}
                          </div>
                          <div style={{ fontSize: 11, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {v.name !== v.version_number ? v.name : ""}
                          </div>
                        </div>

                        <div style={{ display: "flex", flexWrap: "wrap", gap: 3 }}>
                          {(v.game_versions ?? []).slice(0, 2).map((gv: string) => (
                            <span key={gv} style={{ fontSize: 10, fontWeight: 600, padding: "2px 6px", borderRadius: 4, background: "var(--bg-raised)", border: "1px solid var(--border)", color: "var(--text-secondary)", fontFamily: "'JetBrains Mono',monospace" }}>{gv}</span>
                          ))}
                          {(v.game_versions ?? []).length > 2 && <span style={{ fontSize: 10, color: "var(--text-muted)", padding: "2px 4px" }}>+{v.game_versions.length - 2}</span>}
                        </div>

                        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                          {(v.loaders ?? []).map((l: string) => {
                            const col = LOADER_COLORS[l.toLowerCase()] ?? "#94a3b8";
                            return <span key={l} style={{ fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 4, background: col + "22", border: `1px solid ${col}66`, color: col, textTransform: "capitalize" }}>{l}</span>;
                          })}
                        </div>

                        <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{relativeTime(v.date_published)}</div>

                        <div style={{ display: "flex", justifyContent: "flex-end" }}>
                          {isThisInstalled ? (
                            <button className="cl-btn-remove" onClick={removeVer} style={{ height: 28, padding: "0 12px", borderRadius: 6, border: "1px solid #f87171", background: "color-mix(in srgb, #f87171 10%, var(--bg-raised))", color: "#f87171", fontSize: 12, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 5 }}>
                              <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="#f87171" strokeWidth={2}><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
                              Remove
                            </button>
                          ) : installingVersionId === v.id ? (
                            <button disabled style={{ height: 28, padding: "0 12px", borderRadius: 6, border: "1px solid var(--accent)", background: "var(--accent)", color: "#000", fontSize: 12, fontWeight: 700, cursor: "default", display: "flex", alignItems: "center", animation: "install-pulse 0.8s ease-in-out infinite", minWidth: 80 }}>
                              {Math.round(installProgress)}%
                            </button>
                          ) : (
                            <button className={isAnyInstalled ? "cl-btn-switch" : "cl-btn-install"} onClick={installVer} disabled={!!installingVersionId} style={{ height: 28, padding: "0 12px", borderRadius: 6, border: "1px solid var(--accent)", background: isAnyInstalled ? "color-mix(in srgb, var(--accent) 10%, var(--bg-raised))" : "var(--accent)", color: isAnyInstalled ? "var(--accent)" : "#000", fontSize: 12, fontWeight: 700, cursor: installingVersionId ? "default" : "pointer", display: "flex", alignItems: "center", gap: 5, opacity: installingVersionId ? 0.5 : 1 }}>
                              <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}><path d="M12 3v13M6 11l6 6 6-6"/><path d="M4 20h16"/></svg>
                              {isAnyInstalled ? "Switch" : "Install"}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === "screenshots" && (
            <div>
              {gallery.length > 0 ? (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  {gallery.map((img: any, idx: number) => (
                    <div 
                      key={idx} 
                      style={{ 
                        borderRadius: 8, 
                        overflow: "hidden", 
                        border: "1px solid var(--border)",
                        cursor: "pointer",
                        transition: "transform 0.2s ease, box-shadow 0.2s ease",
                        transform: hoveredScreenshot === idx ? "scale(1.02)" : "scale(1)",
                        boxShadow: hoveredScreenshot === idx ? "0 8px 24px rgba(0,0,0,0.3)" : "none"
                      }}
                      onClick={() => setViewingScreenshot(img.url)}
                      onMouseEnter={() => setHoveredScreenshot(idx)}
                      onMouseLeave={() => setHoveredScreenshot(null)}
                    >
                      <img src={img.url} alt={img.title || "Screenshot"} style={{ width: "100%", display: "block" }} />
                      {img.title && <div style={{ padding: "8px 10px", fontSize: 12, color: "var(--text-secondary)", borderTop: "1px solid var(--border)" }}>{img.title}</div>}
                    </div>
                  ))}
                </div>
              ) : detailItem.featured_image ? (
                <div 
                  style={{ 
                    cursor: "pointer",
                    transition: "transform 0.2s ease",
                    transform: hoveredScreenshot === -1 ? "scale(1.01)" : "scale(1)"
                  }}
                  onClick={() => setViewingScreenshot(detailItem.featured_image)}
                  onMouseEnter={() => setHoveredScreenshot(-1)}
                  onMouseLeave={() => setHoveredScreenshot(null)}
                >
                  <img src={detailItem.featured_image} style={{ width: "100%", borderRadius: 8, border: "1px solid var(--border)" }} alt="Screenshot" />
                </div>
              ) : (
                <div style={{ color: "var(--text-muted)", padding: 60, textAlign: "center", fontSize: 13 }}>No screenshots available.</div>
              )}
            </div>
          )}

          {tab === "dependencies" && (
            <div>
              {loadingDeps ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {[...Array(3)].map((_, i) => <div key={i} className="skeleton" style={{ height: 64, borderRadius: 8 }} />)}
                </div>
              ) : !dependencies?.length ? (
                <div style={{ color: "var(--text-muted)", padding: 60, textAlign: "center", fontSize: 13 }}>No dependencies listed.</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {dependencies.map((dep: any) => (
                    <div 
                      key={dep.id} 
                      style={{ 
                        display: "flex", 
                        alignItems: "center", 
                        gap: 14, 
                        padding: "12px 14px", 
                        borderRadius: 10, 
                        background: "var(--bg-raised)", 
                        border: "1px solid var(--border)",
                        cursor: "pointer",
                        transition: "all 0.15s ease"
                      }}
                      onClick={() => {
                        // Convert dependency to MrItem format and open detail page
                        const depItem = {
                          id: dep.id,
                          name: dep.title,
                          desc: dep.description,
                          iconUrl: dep.icon_url,
                          loaders: dep.loaders || [],
                          dl: dep.downloads || 0,
                          r: dep.followers || 0,
                          ver: "",
                          featured_image: dep.featured_gallery || dep.icon_url
                        };
                        openModDetail(depItem, "mod-detail");
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.background = "var(--bg-hover)";
                        e.currentTarget.style.borderColor = "var(--border-light)";
                        e.currentTarget.style.transform = "translateX(4px)";
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.background = "var(--bg-raised)";
                        e.currentTarget.style.borderColor = "var(--border)";
                        e.currentTarget.style.transform = "translateX(0)";
                      }}
                    >
                      {dep.icon_url ? (
                        <img src={dep.icon_url} style={{ width: 44, height: 44, borderRadius: 8, flexShrink: 0, objectFit: "cover" }} alt={dep.title} />
                      ) : (
                        <div style={{ width: 44, height: 44, borderRadius: 8, flexShrink: 0, background: "var(--bg-surface)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                          <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" strokeWidth={1.5}><path d="M12.5 2H8a2 2 0 00-2 2v16a2 2 0 002 2h8a2 2 0 002-2V9.5L12.5 2z"/><polyline points="12 2 12 10 20 10"/></svg>
                        </div>
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text-primary)", marginBottom: 3 }}>{dep.title}</div>
                        <div style={{ fontSize: 12, color: "var(--text-secondary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{dep.description}</div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                        <span style={{ fontSize: 11, fontWeight: 700, padding: "3px 8px", borderRadius: 5, background: "color-mix(in srgb, var(--accent) 15%, var(--bg-raised))", color: "var(--accent)", border: "1px solid color-mix(in srgb, var(--accent) 40%, var(--border))" }}>required</span>
                        <button 
                          className="btn btn-ghost" 
                          style={{ fontSize: 12 }} 
                          onClick={(e) => { 
                            e.stopPropagation(); 
                            (async () => { try { await open(`${MODRINTH_URL}/mod/${dep.slug ?? dep.id}`); } catch {} })();
                          }}
                        >
                          <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} style={{ marginRight: 4 }}><path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6M15 3h6v6M10 14L21 3"/></svg>
                          Modrinth
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sidebar */}
        <div style={{ background: "var(--bg-surface)", border: "1px solid var(--border)", borderTop: "1px solid var(--border-light)", borderLeft: "none", padding: "20px 16px", display: "flex", flexDirection: "column", gap: 20, borderRadius: "0 0 12px 0" }}>
          
          {/* Details section */}
          <section>
            <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.1em", color: "var(--text-muted)", textTransform: "uppercase", marginBottom: 12 }}>Details</div>
            {isLoadingNow ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {[90, 70, 80, 60, 75].map((w, i) => (
                  <div key={i} style={{ display: "flex", justifyContent: "space-between", padding: "4px 0" }}>
                    <div className="skeleton" style={{ height: 12, width: "40%" }} />
                    <div className="skeleton" style={{ height: 12, width: `${w * 0.35}%` }} />
                  </div>
                ))}
              </div>
            ) : (
              <>
                {/* License row */}
                {license && (
                  <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid var(--border-light)", fontSize: 13 }}>
                    <span style={{ color: "var(--text-muted)", fontWeight: 500 }}>License</span>
                    <span style={{ color: "var(--text-primary)", fontWeight: 600, textAlign: "right", maxWidth: 130, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 13 }} title={license}>{license}</span>
                  </div>
                )}

                {/* Compatibility chip */}
                <div style={{ padding: "8px 0", borderBottom: "1px solid var(--border-light)" }}>
                  <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.1em", color: "var(--text-muted)", textTransform: "uppercase", marginBottom: 8 }}>Compatibility</div>
                  {(() => {
                    const allGV = Array.from(new Set(versionList.flatMap(v => v.game_versions ?? [])));
                    if (allGV.length === 0) return <span style={{ fontSize: 12, color: "var(--text-muted)" }}>N/A</span>;
                    const topVersions = allGV.slice(0, 5);
                    return (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                        {topVersions.map(gv => (
                          <span key={gv} style={{ fontSize: 10, fontWeight: 700, padding: "3px 8px", borderRadius: 5, background: "#1a1e2a", border: "1px solid #2a2f42", color: "#7d92a8", fontFamily: "'JetBrains Mono',monospace" }}>{gv}</span>
                        ))}
                        {allGV.length > 5 && <span style={{ fontSize: 10, fontWeight: 600, padding: "3px 8px", borderRadius: 5, background: "var(--bg-raised)", border: "1px solid var(--border)", color: "var(--text-muted)" }}>+{allGV.length - 5}</span>}
                      </div>
                    );
                  })()}
                </div>

                {/* Supported environments chip */}
                <div style={{ padding: "8px 0", borderBottom: "1px solid var(--border-light)" }}>
                  <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.1em", color: "var(--text-muted)", textTransform: "uppercase", marginBottom: 8 }}>Supported environments</div>
                  {(() => {
                    const clientSide = projectData?.client_side ?? null;
                    const serverSide = projectData?.server_side ?? null;
                    const envParts: { label: string; supported: boolean }[] = [];
                    envParts.push({ label: 'Client', supported: clientSide && clientSide !== 'unsupported' });
                    envParts.push({ label: 'Server', supported: serverSide && serverSide !== 'unsupported' });
                    if (!envParts.some(e => e.supported)) return <span style={{ fontSize: 12, color: "var(--text-muted)" }}>N/A</span>;
                    return (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                        {envParts.map(e => (
                          <span key={e.label} style={{ fontSize: 10, fontWeight: 700, padding: "3px 8px", borderRadius: 5, background: "#1a1e2a", border: "1px solid #2a2f42", color: "#7d92a8", fontFamily: "'JetBrains Mono',monospace" }}>{e.label}</span>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              </>
            )}
          </section>

          {/* Loaders section — only for mods */}
          {detailItem.type !== 'resourcepack' && detailItem.type !== 'shader' && detailItem.loaders && detailItem.loaders.filter(l => l.toLowerCase() !== 'optimization').length > 0 && (
            <section>
              <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.1em", color: "var(--text-muted)", textTransform: "uppercase", marginBottom: 12 }}>Loaders</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {detailItem.loaders.filter(l => l.toLowerCase() !== 'optimization').map((loader) => {
                  const col = LOADER_COLORS[loader.toLowerCase()] ?? "#94a3b8";
                  return (
                    <span key={loader} style={{ fontSize: 11, fontWeight: 700, padding: "4px 10px", borderRadius: 6, background: col + "22", border: `1px solid ${col}88`, color: col, textTransform: "uppercase", letterSpacing: "0.03em" }}>{loader}</span>
                  );
                })}
              </div>
            </section>
          )}

          {/* Categories section */}
          {categories.length > 0 && (
            <section>
              <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.1em", color: "var(--text-muted)", textTransform: "uppercase", marginBottom: 12 }}>Categories</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {categories.map((c) => (
                  <span key={c} style={{ fontSize: 11, fontWeight: 600, padding: "4px 10px", borderRadius: 6, background: "var(--bg-raised)", border: "1px solid var(--border)", color: "var(--text-secondary)", textTransform: "capitalize" }}>{c}</span>
                ))}
              </div>
            </section>
          )}

          {/* Links section */}
          <section>
            <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.1em", color: "var(--text-muted)", textTransform: "uppercase", marginBottom: 12 }}>Links</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <button 
                onClick={async () => { 
                  try { 
                    await open(`${MODRINTH_URL}/mod/${detailItem!.id}`); 
                  } catch {} 
                }}
                style={{ 
                  width: "100%", 
                  height: 32, 
                  borderRadius: 6, 
                  border: "1px solid var(--border)", 
                  background: "var(--bg-raised)", 
                  color: "var(--text-secondary)", 
                  fontSize: 12, 
                  fontWeight: 600, 
                  cursor: "pointer", 
                  display: "flex", 
                  alignItems: "center", 
                  gap: 8,
                  padding: "0 10px",
                  transition: "all 0.15s ease"
                }}
                onMouseEnter={e => { e.currentTarget.style.background = "var(--bg-hover)"; e.currentTarget.style.color = "var(--text-primary)"; }}
                onMouseLeave={e => { e.currentTarget.style.background = "var(--bg-raised)"; e.currentTarget.style.color = "var(--text-secondary)"; }}
              >
                <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                  <circle cx="12" cy="12" r="10"/>
                </svg>
                Modrinth
                <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} style={{ marginLeft: "auto" }}>
                  <path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6M15 3h6v6M10 14L21 3"/>
                </svg>
              </button>

              {/* CurseForge link - opens mod page */}
              <button 
                onClick={async () => { 
                  try {
                    // Use project slug from Modrinth API, or generate from name
                    const slug = (projectData?.slug || detailItem!.name)
                      .toLowerCase()
                      .replace(/[^a-z0-9-]/g, '-')
                      .replace(/-+/g, '-')
                      .replace(/^-|-$/g, '');
                    await open(`${CURSEFORGE_URL}/minecraft/mc-mods/${slug}`);
                  } catch {} 
                }}
                style={{ 
                  width: "100%", 
                  height: 32, 
                  borderRadius: 6, 
                  border: "1px solid var(--border)", 
                  background: "var(--bg-raised)", 
                  color: "var(--text-secondary)", 
                  fontSize: 12, 
                  fontWeight: 600, 
                  cursor: "pointer", 
                  display: "flex", 
                  alignItems: "center", 
                  gap: 8,
                  padding: "0 10px",
                  transition: "all 0.15s ease"
                }}
                onMouseEnter={e => { e.currentTarget.style.background = "var(--bg-hover)"; e.currentTarget.style.color = "var(--text-primary)"; }}
                onMouseLeave={e => { e.currentTarget.style.background = "var(--bg-raised)"; e.currentTarget.style.color = "var(--text-secondary)"; }}
              >
                <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                  <rect x="2" y="3" width="20" height="14" rx="2" ry="2"/>
                  <path d="M8 21h8"/>
                  <path d="M12 17v4"/>
                </svg>
                CurseForge
                <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} style={{ marginLeft: "auto" }}>
                  <path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6M15 3h6v6M10 14L21 3"/>
                </svg>
              </button>
              
              {sourceUrl && (
                <button 
                  onClick={async () => { 
                    try { 
                      await open(sourceUrl); 
                    } catch {} 
                  }}
                  style={{ 
                    width: "100%", 
                    height: 32, 
                    borderRadius: 6, 
                    border: "1px solid var(--border)", 
                    background: "var(--bg-raised)", 
                    color: "var(--text-secondary)", 
                    fontSize: 12, 
                    fontWeight: 600, 
                    cursor: "pointer", 
                    display: "flex", 
                    alignItems: "center", 
                    gap: 8,
                    padding: "0 10px",
                    transition: "all 0.15s ease"
                  }}
                  onMouseEnter={e => { e.currentTarget.style.background = "var(--bg-hover)"; e.currentTarget.style.color = "var(--text-primary)"; }}
                  onMouseLeave={e => { e.currentTarget.style.background = "var(--bg-raised)"; e.currentTarget.style.color = "var(--text-secondary)"; }}
                >
                  <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                    <path d="M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 00-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0020 4.77 5.07 5.07 0 0019.91 1S18.73.65 16 2.48a13.38 13.38 0 00-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 005 4.77a5.44 5.44 0 00-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 009 18.13V22"/>
                  </svg>
                  Github
                  <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} style={{ marginLeft: "auto" }}>
                    <path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6M15 3h6v6M10 14L21 3"/>
                  </svg>
                </button>
              )}
            </div>
          </section>

          {/* Authors & Organization section */}
          {((projectMembers?.authors && projectMembers.authors.length > 0) || detailItem.author || projectMembers?.organization || detailItem.organization) && (
            <section>
              <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.1em", color: "var(--text-muted)", textTransform: "uppercase", marginBottom: 12 }}>
                Creators
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {/* Organization card */}
                {(projectMembers?.organization || detailItem.organization) && (
                  <div style={{ 
                    display: "flex", 
                    alignItems: "center", 
                    gap: 12, 
                    padding: 8,
                    background: "var(--bg-raised)",
                    borderRadius: 8,
                    border: "1px solid var(--border)"
                  }}>
                    <div style={{ 
                      width: 48, 
                      height: 48, 
                      borderRadius: 8,
                      background: "linear-gradient(135deg, #1bd96a 0%, #0ea956 100%)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0
                    }}>
                      <svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth={2}>
                        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
                        <circle cx="9" cy="7" r="4"/>
                        <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
                        <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
                      </svg>
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ 
                        fontSize: 14, 
                        fontWeight: 700, 
                        color: "var(--text-primary)",
                        marginBottom: 2,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap"
                      }}>
                        {projectMembers?.organization || detailItem.organization}
                      </div>
                      <div style={{ 
                        fontSize: 12, 
                        color: "var(--text-muted)",
                        display: "flex",
                        alignItems: "center",
                        gap: 4
                      }}>
                        <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                          <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
                          <polyline points="9 22 9 12 15 12 15 22"/>
                        </svg>
                        Organization
                      </div>
                    </div>
                  </div>
                )}

                {/* Authors list */}
                {(() => {
                  const authors = projectMembers?.authors && projectMembers.authors.length > 0 
                    ? projectMembers.authors 
                    : detailItem.author 
                      ? [detailItem.author] 
                      : [];
                  
                  if (authors.length === 0) return null;

                  // Определяем роли для авторов
                  const getAuthorRole = (index: number) => {
                    if (authors.length === 1) return "Creator";
                    if (index === 0) return "Project Lead";
                    return "Maintainer";
                  };

                  return authors.map((author, index) => (
                    <div key={author} style={{ 
                      display: "flex", 
                      alignItems: "center", 
                      gap: 12, 
                      padding: 8,
                      background: "var(--bg-raised)",
                      borderRadius: 8,
                      border: "1px solid var(--border)"
                    }}>
                      <div style={{ 
                        width: 48, 
                        height: 48, 
                        borderRadius: "50%",
                        background: `url(https://mc-heads.net/avatar/${author}/48) center/cover, linear-gradient(135deg, ${
                          index === 0 ? "#8b5cf6" : index === 1 ? "#3b82f6" : "#f59e0b"
                        } 0%, ${
                          index === 0 ? "#6d28d9" : index === 1 ? "#1d4ed8" : "#d97706"
                        } 100%)`,
                        flexShrink: 0
                      }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ 
                          fontSize: 14, 
                          fontWeight: 700, 
                          color: "var(--text-primary)",
                          marginBottom: 2,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap"
                        }}>
                          {author}
                        </div>
                        <div style={{ 
                          fontSize: 12, 
                          color: "var(--text-muted)"
                        }}>
                          {getAuthorRole(index)}
                        </div>
                      </div>
                    </div>
                  ));
                })()}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>

    {/* Screenshot Viewer Modal */}
    {viewingScreenshot && (
      <div
        style={{
          position: "fixed", top: 0, left: 0, right: 0, bottom: 0,
          background: "rgba(0,0,0,0.92)", zIndex: 10000,
          display: "flex", alignItems: "center", justifyContent: "center",
          cursor: ssDragging ? "grabbing" : ssZoom > 1 ? "grab" : "default",
          userSelect: "none", overflow: "hidden",
        }}
        onClick={(e) => { if (e.target === e.currentTarget) { setViewingScreenshot(null); setSsZoom(1); setSsPos({ x: 0, y: 0 }); } }}
        onWheel={(e) => {
          e.preventDefault();
          setSsZoom(z => {
            const next = Math.min(5, Math.max(1, z * (e.deltaY < 0 ? 1.1 : 0.9)));
            if (next <= 1) { setSsPos({ x: 0, y: 0 }); return 1; }
            return +next.toFixed(3);
          });
        }}
        onMouseDown={(e) => {
          if (ssZoom > 1) {
            setSsDragging(true);
            ssDragStart.current = { mx: e.clientX, my: e.clientY, px: ssPos.x, py: ssPos.y };
          }
        }}
        onMouseMove={(e) => {
          if (ssDragging && ssDragStart.current) {
            setSsPos({
              x: ssDragStart.current.px + (e.clientX - ssDragStart.current.mx),
              y: ssDragStart.current.py + (e.clientY - ssDragStart.current.my),
            });
          }
        }}
        onMouseUp={() => setSsDragging(false)}
        onMouseLeave={() => setSsDragging(false)}
      >
        {/* Close */}
        <button
          onClick={() => { setViewingScreenshot(null); setSsZoom(1); setSsPos({ x: 0, y: 0 }); }}
          style={{ position: "absolute", top: 20, right: 20, width: 44, height: 44, borderRadius: "50%", border: "2px solid rgba(255,255,255,0.2)", background: "rgba(0,0,0,0.4)", color: "#fff", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24, zIndex: 10001, transition: "all .2s" }}
          onMouseEnter={e => { e.currentTarget.style.background = "rgba(255,255,255,0.15)"; e.currentTarget.style.transform = "scale(1.1)"; }}
          onMouseLeave={e => { e.currentTarget.style.background = "rgba(0,0,0,0.4)"; e.currentTarget.style.transform = "scale(1)"; }}
        >×</button>

        {/* Zoom controls */}
        <div style={{ position: "absolute", bottom: 24, left: "50%", transform: "translateX(-50%)", display: "flex", alignItems: "center", gap: 8, background: "rgba(0,0,0,0.65)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 10, padding: "6px 12px", zIndex: 10001, backdropFilter: "blur(8px)" }}>
          <button onClick={() => { setSsZoom(z => { const n = Math.max(1, +(z - 0.25).toFixed(2)); if (n === 1) setSsPos({ x: 0, y: 0 }); return n; }); }} style={{ width: 30, height: 30, borderRadius: 6, border: "1px solid rgba(255,255,255,0.15)", background: "rgba(255,255,255,0.08)", color: "#fff", cursor: "pointer", fontSize: 18, display: "flex", alignItems: "center", justifyContent: "center", transition: "background .15s" }} onMouseEnter={e => e.currentTarget.style.background = "rgba(255,255,255,0.18)"} onMouseLeave={e => e.currentTarget.style.background = "rgba(255,255,255,0.08)"}>−</button>
          <span style={{ color: "#fff", fontSize: 12, fontFamily: "monospace", minWidth: 44, textAlign: "center" }}>{Math.round(ssZoom * 100)}%</span>
          <button onClick={() => setSsZoom(z => Math.min(5, +(z + 0.25).toFixed(2)))} style={{ width: 30, height: 30, borderRadius: 6, border: "1px solid rgba(255,255,255,0.15)", background: "rgba(255,255,255,0.08)", color: "#fff", cursor: "pointer", fontSize: 18, display: "flex", alignItems: "center", justifyContent: "center", transition: "background .15s" }} onMouseEnter={e => e.currentTarget.style.background = "rgba(255,255,255,0.18)"} onMouseLeave={e => e.currentTarget.style.background = "rgba(255,255,255,0.08)"}>+</button>
          <div style={{ width: 1, height: 18, background: "rgba(255,255,255,0.15)" }} />
          <button onClick={() => { setSsZoom(1); setSsPos({ x: 0, y: 0 }); }} style={{ padding: "0 10px", height: 30, borderRadius: 6, border: "1px solid rgba(255,255,255,0.15)", background: "rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.7)", cursor: "pointer", fontSize: 11, transition: "background .15s" }} onMouseEnter={e => e.currentTarget.style.background = "rgba(255,255,255,0.18)"} onMouseLeave={e => e.currentTarget.style.background = "rgba(255,255,255,0.08)"}>Reset</button>
        </div>

        {/* Image wrapper — stops click from reaching background */}
        <div
          style={{
            transform: `translate(${ssPos.x}px, ${ssPos.y}px) scale(${ssZoom})`,
            transformOrigin: "center center",
            transition: ssDragging ? "none" : "transform 0.12s ease",
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <img
            src={viewingScreenshot}
            alt="Screenshot"
            draggable={false}
            style={{
              maxWidth: ssZoom === 1 ? "calc(100vw - 80px)" : "none",
              maxHeight: ssZoom === 1 ? "calc(100vh - 120px)" : "none",
              objectFit: "contain",
              borderRadius: ssZoom <= 1 ? 12 : 0,
              boxShadow: "0 20px 60px rgba(0,0,0,0.6)",
              display: "block",
            }}
          />
        </div>
      </div>
    )}
    </>
  );
}

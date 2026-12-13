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
      <div className="project-page" id="pg-mod-detail">
        <button className="project-back" onClick={() => goBackFromDetail()} type="button">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
          {detailHistory.length > 0
            ? "Back"
            : detailFromPage === "instance-edit"
              ? "Instance settings"
              : detailFromPage === "mod-detail"
                ? "Back"
                : detailFromPage
                  ? detailFromPage.charAt(0).toUpperCase() + detailFromPage.slice(1)
                  : "Home"}
        </button>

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
              const installedModEntry = selInst?.installedMods.find((m) => m.id === detailItem?.id);
              if (!installedModEntry?.filename) return;
              const filePath = await invoke<string>("get_mod_file_path", {
                instanceId: selInst!.id.toString(),
                instanceName: selInst!.name,
                modType: installedModEntry.type || detailItem?.type || "mod",
                filename: installedModEntry.filename,
                buildPath: selInst!.buildPath || gameDir || null,
              });
              await invoke("reveal_file", { path: filePath });
            } catch (err) {
              toast(`Failed to open folder: ${err}`, "warn");
            }
          }}
        />

        {!bestVersion && !installed && versionList.length > 0 && (
          <div className="project-warning">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
              <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
              <path d="M12 9v4M12 17h.01" />
            </svg>
            <div>
              <strong>No compatible version.</strong> This project has no release for{" "}
              {selInst?.loader} {selInst?.version}. Available for:{" "}
              {Array.from(new Set(versionList.flatMap((v) => v.game_versions ?? []))).slice(0, 5).join(", ")}
              {Array.from(new Set(versionList.flatMap((v) => v.game_versions ?? []))).length > 5 ? "…" : ""}.
              Pick one manually on the Versions tab.
            </div>
          </div>
        )}

        <div className="project-tabs">
          {tabs.map((t) => (
            <button
              key={t}
              type="button"
              className={`project-tab${tab === t ? " active" : ""}`}
              onClick={() => setTab(t as typeof tab)}
            >
              {t.charAt(0).toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>

        <div className="project-layout">
          <div className="project-main">
            {tab === "description" && (
              isLoadingNow ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {[90, 75, 85, 60, 30, 80, 70, 88, 40, 65, 78, 50].map((w, i) => (
                    <div key={i} className="skeleton" style={{ height: 12, width: `${w}%` }} />
                  ))}
                </div>
              ) : (
                <DescriptionContent src={fullDesc ?? detailItem.desc ?? ""} onViewImage={(url) => setViewingScreenshot(url)} />
              )
            )}

            {tab === "changelog" && (
              <div>
                {loadingCL ? (
                  <div className="project-empty">Loading changelog…</div>
                ) : !changelog?.length ? (
                  <div className="project-empty">No versions found.</div>
                ) : (() => {
                  const allGV: string[] = Array.from(new Set(changelog.flatMap((v: any) => (v.game_versions || []) as string[]))).sort((a: string, b: string) => b.localeCompare(a, undefined, { numeric: true }));
                  const allCh: string[] = Array.from(new Set(changelog.map((v: any) => v.version_type ?? "release"))) as string[];
                  const totalPages = Math.ceil(filteredChangelog.length / CHANGELOG_PER_PAGE) || 1;

                  const pages: (number | "...")[] = [];
                  for (let i = 0; i < totalPages; i++) {
                    if (i === 0 || i === totalPages - 1 || Math.abs(i - changelogPage) <= 1) pages.push(i);
                    else if (pages[pages.length - 1] !== "...") pages.push("...");
                  }

                  return (
                    <>
                      <div className="project-filters">
                        <div className="clone-filters">
                          <button
                            type="button"
                            className={`filter-btn${clFilterGameVer ? " active" : ""}`}
                            onClick={() => { setClFilterDropdown(clFilterDropdown === "gameVer" ? null : "gameVer"); setClGameVerSearch(""); }}
                          >
                            {clFilterGameVer ?? "Game version"}
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="m6 9 6 6 6-6" /></svg>
                          </button>
                          {clFilterDropdown === "gameVer" && (
                            <>
                              <div className="filter-menu">
                                <input
                                  autoFocus
                                  className="filter-menu__search"
                                  value={clGameVerSearch}
                                  onChange={(e) => setClGameVerSearch(e.target.value)}
                                  placeholder="Search versions…"
                                />
                                <div className="filter-menu__list">
                                  <div
                                    className={`filter-option${!clFilterGameVer ? " active" : ""}`}
                                    onClick={() => { setClFilterGameVer(null); setClFilterDropdown(null); setChangelogPage(0); setClGameVerSearch(""); }}
                                  >
                                    All versions
                                  </div>
                                  {allGV.filter((gv) => gv.includes(clGameVerSearch)).map((gv) => (
                                    <div
                                      key={gv}
                                      className={`filter-option${clFilterGameVer === gv ? " active" : ""}`}
                                      onClick={() => { setClFilterGameVer(gv); setClFilterDropdown(null); setChangelogPage(0); setClGameVerSearch(""); }}
                                    >
                                      {gv}
                                    </div>
                                  ))}
                                  {allGV.filter((gv) => gv.includes(clGameVerSearch)).length === 0 && (
                                    <div className="filter-option filter-option--empty">No versions found</div>
                                  )}
                                </div>
                              </div>
                              <div style={{ position: "fixed", inset: 0, zIndex: 50 }} onClick={() => setClFilterDropdown(null)} />
                            </>
                          )}
                        </div>

                        <div className="clone-filters">
                          <button
                            type="button"
                            className={`filter-btn${clFilterChannel ? " active" : ""}`}
                            onClick={() => setClFilterDropdown(clFilterDropdown === "channel" ? null : "channel")}
                          >
                            {clFilterChannel ? clFilterChannel.charAt(0).toUpperCase() + clFilterChannel.slice(1) : "Channel"}
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="m6 9 6 6 6-6" /></svg>
                          </button>
                          {clFilterDropdown === "channel" && (
                            <>
                              <div className="filter-menu" style={{ width: 150 }}>
                                <div
                                  className={`filter-option${!clFilterChannel ? " active" : ""}`}
                                  onClick={() => { setClFilterChannel(null); setClFilterDropdown(null); setChangelogPage(0); }}
                                >
                                  All channels
                                </div>
                                {allCh.map((ch) => (
                                  <div
                                    key={ch}
                                    className={`filter-option${clFilterChannel === ch ? " active" : ""}`}
                                    style={{ textTransform: "capitalize" }}
                                    onClick={() => { setClFilterChannel(ch); setClFilterDropdown(null); setChangelogPage(0); }}
                                  >
                                    {ch}
                                  </div>
                                ))}
                              </div>
                              <div style={{ position: "fixed", inset: 0, zIndex: 50 }} onClick={() => setClFilterDropdown(null)} />
                            </>
                          )}
                        </div>

                        {(clFilterGameVer || clFilterChannel) && (
                          <button
                            type="button"
                            className="filter-btn"
                            onClick={() => { setClFilterGameVer(null); setClFilterChannel(null); setChangelogPage(0); }}
                          >
                            Clear
                          </button>
                        )}

                        {totalPages > 1 && (
                          <div className="project-filters__spacer" style={{ display: "flex", justifyContent: "flex-end", gap: 4 }}>
                            <button className="pg-btn" disabled={changelogPage === 0} onClick={() => setChangelogPage((p) => Math.max(0, p - 1))}>← Prev</button>
                            {pages.map((p, idx) =>
                              p === "..." ? (
                                <span key={`e${idx}`} className="pg-ellipsis">…</span>
                              ) : (
                                <button key={p} className={`pg-btn${p === changelogPage ? " active" : ""}`} onClick={() => setChangelogPage(p as number)}>{(p as number) + 1}</button>
                              )
                            )}
                            <button className="pg-btn" disabled={changelogPage >= totalPages - 1} onClick={() => setChangelogPage((p) => Math.min(totalPages - 1, p + 1))}>Next →</button>
                          </div>
                        )}
                      </div>

                      {filteredChangelog.length === 0 ? (
                        <div className="project-empty">No versions match the selected filters.</div>
                      ) : filteredChangelog.slice(changelogPage * CHANGELOG_PER_PAGE, (changelogPage + 1) * CHANGELOG_PER_PAGE).map((v: any, idx: number) => {
                        const installedMod2 = selInst?.installedMods.find((m: any) => m.id === detailItem!.id);
                        const isThisVersionInstalled = installedMod2?.ver === v.version_number;
                        const isAnyVersionInstalled = !!installedMod2;
                        const isLatest = idx === 0 && changelogPage === 0 && !clFilterGameVer && !clFilterChannel;

                        async function installVersion() {
                          if (!selInst) { toast("Select an instance first", "warn"); return; }
                          if (installingVersionId) return;
                          setInstallingVersionId(v.id);
                          setInstalling(true);
                          setInstallProgress(0);

                          try {
                            const primaryFile = v.files?.find((f: any) => f.primary) || v.files?.[0];
                            if (!primaryFile) throw new Error("Download file not found");

                            const downloadUrl = primaryFile.url;
                            const filename = primaryFile.filename;

                            let p = 0;
                            const progressInterval = setInterval(() => {
                              p += Math.random() * 15 + 5;
                              if (p >= 90) p = 90;
                              setInstallProgress(p);
                            }, 100);

                            const { invoke } = await import("@tauri-apps/api/core");
                            await invoke("download_mod", {
                              url: downloadUrl,
                              instanceId: selInst!.id.toString(),
                              instanceName: selInst!.name,
                              modType: detailItem!.type || "mod",
                              filename,
                              buildPath: selInst!.buildPath || gameDir || null,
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
                                  filename,
                                  downloadUrl,
                                  type: detailItem!.type,
                                  author: detailItem!.author,
                                }],
                              });
                              addHistory({ id: Date.now(), action: "install", modId: detailItem!.id, modName: detailItem!.name, modIcon: detailItem!.iconUrl, instId: selInst!.id, instName: selInst!.name, ver: v.version_number, date: new Date().toISOString() });
                              toast(`Installed ${detailItem!.name} ${v.version_number}`, "success");
                              setInstalling(false);
                              setInstallProgress(0);
                              setInstallingVersionId(null);
                            }, 1500);
                          } catch (err) {
                            console.error("Installation failed:", err);
                            toast(`Failed to install: ${err}`, "warn");
                            setInstalling(false);
                            setInstallProgress(0);
                            setInstallingVersionId(null);
                          }
                        }

                        async function removeVersion() {
                          if (!selInst) return;
                          const modToRemove = selInst.installedMods.find((m: any) => m.id === detailItem!.id);
                          if (modToRemove?.filename) {
                            try {
                              const { invoke } = await import("@tauri-apps/api/core");
                              await invoke("delete_mod", {
                                instanceId: selInst.id.toString(),
                                instanceName: selInst.name,
                                modType: detailItem!.type || "mod",
                                filename: modToRemove.filename,
                                buildPath: selInst.buildPath || gameDir || null,
                              });
                            } catch (err) {
                              toast(`Failed to delete mod file: ${err}`, "warn");
                            }
                          } else {
                            toast("Mod file not deleted (no filename stored)", "warn");
                          }
                          updateInstance(selInst.id, { installedMods: selInst.installedMods.filter((m: any) => m.id !== detailItem!.id) });
                          toast(`Removed ${detailItem!.name}`, "info");
                        }

                        return (
                          <div key={v.id} className="changelog-entry">
                            <div className="changelog-head">
                              <span className="ver-tag">{v.version_number}</span>
                              {isLatest && <span className="project-chip project-chip--accent">Latest</span>}
                              <span className="changelog-date">Released {relativeTime(v.date_published)}</span>
                              <div className="changelog-actions">
                                {isThisVersionInstalled ? (
                                  <button className="btn btn-danger btn-sm" onClick={removeVersion} type="button">Remove</button>
                                ) : installingVersionId === v.id ? (
                                  <button className="btn btn-ghost btn-sm" disabled type="button">{Math.round(installProgress)}%</button>
                                ) : (
                                  <button
                                    className={`btn btn-sm ${isAnyVersionInstalled ? "btn-ghost" : "btn-primary"}`}
                                    onClick={installVersion}
                                    disabled={!!installingVersionId}
                                    type="button"
                                  >
                                    {isAnyVersionInstalled ? "Switch" : "Install"}
                                  </button>
                                )}
                              </div>
                            </div>

                            <div className="project-chips" style={{ marginBottom: 10 }}>
                              {(v.game_versions ?? []).slice(0, 4).map((gv: string) => (
                                <span key={gv} className="project-chip project-chip--mono">{gv}</span>
                              ))}
                              {(v.game_versions ?? []).length > 4 && (
                                <span className="project-chip">+{v.game_versions.length - 4}</span>
                              )}
                              {(v.loaders ?? []).map((l: string) => (
                                <span key={l} className={`project-chip project-chip--${l.toLowerCase()}`}>{l}</span>
                              ))}
                            </div>

                            {v.changelog ? (
                              <div className="mod-description">
                                <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeRaw]}>{preprocessMarkdown(v.changelog)}</ReactMarkdown>
                              </div>
                            ) : (
                              <div className="muted" style={{ fontSize: 12.5 }}>No changelog provided.</div>
                            )}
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
                {(() => {
                  const allGameVers = Array.from(new Set(versionList.flatMap((v) => v.game_versions ?? []))).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
                  const allChannels = Array.from(new Set(versionList.map((v) => v.version_type ?? "release")));
                  const totalPages = Math.ceil(filteredVersionList.length / VERSIONS_PER_PAGE);

                  const pages: (number | "...")[] = [];
                  for (let i = 0; i < totalPages; i++) {
                    if (i === 0 || i === totalPages - 1 || Math.abs(i - versionsPage) <= 1) pages.push(i);
                    else if (pages[pages.length - 1] !== "...") pages.push("...");
                  }

                  return (
                    <div className="project-filters">
                      <div className="clone-filters">
                        <button
                          type="button"
                          className={`filter-btn${filterGameVer ? " active" : ""}`}
                          onClick={() => { setFilterDropdown(filterDropdown === "gameVer" ? null : "gameVer"); setGameVerSearch(""); }}
                        >
                          {filterGameVer ?? "Game version"}
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="m6 9 6 6 6-6" /></svg>
                        </button>
                        {filterDropdown === "gameVer" && (
                          <>
                            <div className="filter-menu">
                              <input
                                autoFocus
                                className="filter-menu__search"
                                value={gameVerSearch}
                                onChange={(e) => setGameVerSearch(e.target.value)}
                                placeholder="Search versions…"
                              />
                              <div className="filter-menu__list">
                                <div
                                  className={`filter-option${!filterGameVer ? " active" : ""}`}
                                  onClick={() => { setFilterGameVer(null); setFilterDropdown(null); setVersionsPage(0); setGameVerSearch(""); }}
                                >
                                  All versions
                                </div>
                                {allGameVers.filter((gv) => gv.includes(gameVerSearch)).map((gv) => (
                                  <div
                                    key={gv}
                                    className={`filter-option${filterGameVer === gv ? " active" : ""}`}
                                    onClick={() => { setFilterGameVer(gv); setFilterDropdown(null); setVersionsPage(0); setGameVerSearch(""); }}
                                  >
                                    {gv}
                                  </div>
                                ))}
                                {allGameVers.filter((gv) => gv.includes(gameVerSearch)).length === 0 && (
                                  <div className="filter-option filter-option--empty">No versions found</div>
                                )}
                              </div>
                            </div>
                            <div style={{ position: "fixed", inset: 0, zIndex: 50 }} onClick={() => setFilterDropdown(null)} />
                          </>
                        )}
                      </div>

                      <div className="clone-filters">
                        <button
                          type="button"
                          className={`filter-btn${filterChannel ? " active" : ""}`}
                          onClick={() => setFilterDropdown(filterDropdown === "channel" ? null : "channel")}
                        >
                          {filterChannel ? filterChannel.charAt(0).toUpperCase() + filterChannel.slice(1) : "Channel"}
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="m6 9 6 6 6-6" /></svg>
                        </button>
                        {filterDropdown === "channel" && (
                          <>
                            <div className="filter-menu" style={{ width: 150 }}>
                              <div
                                className={`filter-option${!filterChannel ? " active" : ""}`}
                                onClick={() => { setFilterChannel(null); setFilterDropdown(null); setVersionsPage(0); }}
                              >
                                All channels
                              </div>
                              {allChannels.map((ch) => (
                                <div
                                  key={ch}
                                  className={`filter-option${filterChannel === ch ? " active" : ""}`}
                                  style={{ textTransform: "capitalize" }}
                                  onClick={() => { setFilterChannel(ch); setFilterDropdown(null); setVersionsPage(0); }}
                                >
                                  {ch}
                                </div>
                              ))}
                            </div>
                            <div style={{ position: "fixed", inset: 0, zIndex: 50 }} onClick={() => setFilterDropdown(null)} />
                          </>
                        )}
                      </div>

                      {(filterGameVer || filterChannel) && (
                        <button
                          type="button"
                          className="filter-btn"
                          onClick={() => { setFilterGameVer(null); setFilterChannel(null); setVersionsPage(0); }}
                        >
                          Clear
                        </button>
                      )}

                      {totalPages > 1 && (
                        <div className="project-filters__spacer" style={{ display: "flex", justifyContent: "flex-end", gap: 4 }}>
                          <button className="pg-btn" disabled={versionsPage === 0} onClick={() => setVersionsPage((p) => Math.max(0, p - 1))}>← Prev</button>
                          {pages.map((p, idx) =>
                            p === "..." ? (
                              <span key={`e${idx}`} className="pg-ellipsis">…</span>
                            ) : (
                              <button key={p} className={`pg-btn${p === versionsPage ? " active" : ""}`} onClick={() => setVersionsPage(p as number)}>{(p as number) + 1}</button>
                            )
                          )}
                          <button className="pg-btn" disabled={versionsPage >= totalPages - 1} onClick={() => setVersionsPage((p) => Math.min(totalPages - 1, p + 1))}>Next →</button>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {loadingVersions ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {[...Array(8)].map((_, i) => <div key={i} className="skeleton" style={{ height: 48, borderRadius: 4 }} />)}
                  </div>
                ) : versionList.length === 0 ? (
                  <div className="project-empty">No versions found.</div>
                ) : filteredVersionList.length === 0 ? (
                  <div className="project-empty">No versions match the selected filters.</div>
                ) : (
                  <div className="ver-table">
                    <div className="ver-head">
                      <div>Name</div>
                      <div>Game version</div>
                      <div>Platforms</div>
                      <div>Published</div>
                      <div />
                    </div>

                    {filteredVersionList.slice(versionsPage * VERSIONS_PER_PAGE, (versionsPage + 1) * VERSIONS_PER_PAGE).map((v) => {
                      const installedMod2 = selInst?.installedMods.find((m: any) => m.id === detailItem!.id);
                      const isThisInstalled = installedMod2?.ver === v.version_number;
                      const isAnyInstalled = !!installedMod2;

                      async function installVer() {
                        if (!selInst) { toast("Select an instance first", "warn"); return; }
                        if (installingVersionId) return;
                        setInstallingVersionId(v.id);
                        setInstalling(true);
                        setInstallProgress(0);

                        try {
                          const primaryFile = v.files?.find((f: any) => f.primary) || v.files?.[0];
                          if (!primaryFile) throw new Error("Download file not found");

                          const downloadUrl = primaryFile.url;
                          const filename = primaryFile.filename;

                          let p = 0;
                          const progressInterval = setInterval(() => {
                            p += Math.random() * 15 + 5;
                            if (p >= 90) p = 90;
                            setInstallProgress(p);
                          }, 100);

                          const { invoke } = await import("@tauri-apps/api/core");
                          await invoke("download_mod", {
                            url: downloadUrl,
                            instanceId: selInst!.id.toString(),
                            instanceName: selInst!.name,
                            modType: detailItem!.type || "mod",
                            filename,
                            buildPath: selInst!.buildPath || gameDir || null,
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
                                filename,
                                downloadUrl,
                                type: detailItem!.type,
                                author: detailItem!.author,
                              }],
                            });
                            addHistory({ id: Date.now(), action: "install", modId: detailItem!.id, modName: detailItem!.name, modIcon: detailItem!.iconUrl, instId: selInst!.id, instName: selInst!.name, ver: v.version_number, date: new Date().toISOString() });
                            toast(`${isAnyInstalled ? "Switched to" : "Installed"} ${detailItem!.name} ${v.version_number}`, "success");
                            setInstalling(false);
                            setInstallProgress(0);
                            setInstallingVersionId(null);
                          }, 1500);
                        } catch (err) {
                          console.error("Installation failed:", err);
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
                            const { invoke } = await import("@tauri-apps/api/core");
                            await invoke("delete_mod", {
                              instanceId: selInst.id.toString(),
                              instanceName: selInst.name,
                              modType: detailItem!.type || "mod",
                              filename: modToRemove.filename,
                              buildPath: selInst.buildPath || gameDir || null,
                            });
                          } catch (err) {
                            console.error("Failed to delete mod file:", err);
                          }
                        }
                        updateInstance(selInst.id, { installedMods: selInst.installedMods.filter((m: any) => m.id !== detailItem!.id) });
                        toast(`Removed ${detailItem!.name}`, "info");
                      }

                      return (
                        <div key={v.id} className={`ver-row${isThisInstalled ? " selected" : ""}`}>
                          <div className="ver-row__name">
                            <div className="ver-row__version-row" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                              <span className={`ver-row__version${isThisInstalled ? " installed" : ""}`}>{v.version_number}</span>
                              {isThisInstalled && <span className="project-chip project-chip--accent">Installed</span>}
                            </div>
                            {v.name !== v.version_number && <div className="ver-row__title">{v.name}</div>}
                          </div>

                          <div className="project-chips">
                            {(v.game_versions ?? []).slice(0, 2).map((gv: string) => (
                              <span key={gv} className="project-chip project-chip--mono">{gv}</span>
                            ))}
                            {(v.game_versions ?? []).length > 2 && <span className="project-chip">+{v.game_versions.length - 2}</span>}
                          </div>

                          <div className="project-chips">
                            {(v.loaders ?? []).map((l: string) => (
                              <span key={l} className={`project-chip project-chip--${l.toLowerCase()}`}>{l}</span>
                            ))}
                          </div>

                          <div className="ver-row__date">{relativeTime(v.date_published)}</div>

                          <div className="ver-row__action">
                            {isThisInstalled ? (
                              <button className="btn btn-danger btn-sm" onClick={removeVer} type="button">Remove</button>
                            ) : installingVersionId === v.id ? (
                              <button className="btn btn-ghost btn-sm" disabled type="button">{Math.round(installProgress)}%</button>
                            ) : (
                              <button
                                className={`btn btn-sm ${isAnyInstalled ? "btn-ghost" : "btn-primary"}`}
                                onClick={installVer}
                                disabled={!!installingVersionId}
                                type="button"
                              >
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
                  <div className="screenshot-grid">
                    {gallery.map((img: any, idx: number) => (
                      <div key={idx} className="screenshot-item" onClick={() => setViewingScreenshot(img.url)}>
                        <img src={img.url} alt={img.title || "Screenshot"} loading="lazy" />
                        {img.title && <div className="screenshot-item__caption">{img.title}</div>}
                      </div>
                    ))}
                  </div>
                ) : detailItem.featured_image ? (
                  <div className="screenshot-single" style={{ cursor: "pointer" }} onClick={() => setViewingScreenshot(detailItem.featured_image)}>
                    <img src={detailItem.featured_image} alt="Screenshot" />
                  </div>
                ) : (
                  <div className="project-empty">No screenshots available.</div>
                )}
              </div>
            )}

            {tab === "dependencies" && (
              <div>
                {loadingDeps ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {[...Array(3)].map((_, i) => <div key={i} className="skeleton" style={{ height: 52, borderRadius: 4 }} />)}
                  </div>
                ) : !dependencies?.length ? (
                  <div className="project-empty">No dependencies listed.</div>
                ) : (
                  <div className="dep-list">
                    {dependencies.map((dep: any) => (
                      <div
                        key={dep.id}
                        className="dep-item"
                        onClick={() => {
                          openModDetail({
                            id: dep.id,
                            name: dep.title,
                            desc: dep.description,
                            iconUrl: dep.icon_url,
                            loaders: dep.loaders || [],
                            dl: dep.downloads || 0,
                            r: dep.followers || 0,
                            ver: "",
                            featured_image: dep.featured_gallery || dep.icon_url,
                          }, "mod-detail");
                        }}
                      >
                        {dep.icon_url ? (
                          <img src={dep.icon_url} alt={dep.title} />
                        ) : (
                          <div style={{ width: 32, height: 32, borderRadius: 4, background: "var(--surface-2)", flexShrink: 0 }} />
                        )}
                        <div className="dep-item__info">
                          <div className="dep-item__name">{dep.title}</div>
                          <div className="dep-item__desc">{dep.description}</div>
                        </div>
                        <div className="dep-item__actions">
                          <span className="project-chip project-chip--accent">required</span>
                          <button
                            className="btn btn-ghost btn-sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              (async () => { try { await open(`${MODRINTH_URL}/mod/${dep.slug ?? dep.id}`); } catch {} })();
                            }}
                            type="button"
                          >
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

          <aside className="project-side">
            <section>
              <div className="project-panel-title">Details</div>
              {isLoadingNow ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {[90, 70, 80, 60, 75].map((w, i) => (
                    <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                      <div className="skeleton" style={{ height: 11, width: "40%" }} />
                      <div className="skeleton" style={{ height: 11, width: `${w * 0.35}%` }} />
                    </div>
                  ))}
                </div>
              ) : (
                <dl style={{ margin: 0 }}>
                  {license && (
                    <div className="project-row">
                      <dt>License</dt>
                      <dd title={license}>{license}</dd>
                    </div>
                  )}
                  <div className="project-row">
                    <dt>Project ID</dt>
                    <dd className="mono" style={{ fontSize: 11.5 }}>{detailItem.id}</dd>
                  </div>
                  {projectData?.published && (
                    <div className="project-row">
                      <dt>Published</dt>
                      <dd>{new Date(projectData.published).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</dd>
                    </div>
                  )}
                </dl>
              )}

              <div style={{ marginTop: 14 }}>
                <div className="project-panel-title">Compatibility</div>
                {(() => {
                  const allGV = Array.from(new Set(versionList.flatMap((v) => v.game_versions ?? [])));
                  if (allGV.length === 0) return <span className="muted" style={{ fontSize: 12 }}>N/A</span>;
                  return (
                    <div className="project-chips">
                      {allGV.slice(0, 5).map((gv) => (
                        <span key={gv} className="project-chip project-chip--mono">{gv}</span>
                      ))}
                      {allGV.length > 5 && <span className="project-chip">+{allGV.length - 5}</span>}
                    </div>
                  );
                })()}
              </div>

              <div style={{ marginTop: 14 }}>
                <div className="project-panel-title">Environment</div>
                {(() => {
                  const clientSide = projectData?.client_side ?? null;
                  const serverSide = projectData?.server_side ?? null;
                  const parts = [
                    { label: "Client", supported: clientSide && clientSide !== "unsupported" },
                    { label: "Server", supported: serverSide && serverSide !== "unsupported" },
                  ];
                  if (!parts.some((p) => p.supported)) return <span className="muted" style={{ fontSize: 12 }}>N/A</span>;
                  return (
                    <div className="project-chips">
                      {parts.map((p) => (
                        <span key={p.label} className={`project-chip${p.supported ? "" : " project-chip--danger"}`}>{p.label}</span>
                      ))}
                    </div>
                  );
                })()}
              </div>
            </section>

            {detailItem.type !== "resourcepack" && detailItem.type !== "shader" && detailItem.loaders && detailItem.loaders.filter((l) => l.toLowerCase() !== "optimization").length > 0 && (
              <section>
                <div className="project-panel-title">Loaders</div>
                <div className="project-chips">
                  {detailItem.loaders.filter((l) => l.toLowerCase() !== "optimization").map((loader) => (
                    <span key={loader} className={`project-chip project-chip--${loader.toLowerCase()}`}>{loader}</span>
                  ))}
                </div>
              </section>
            )}

            {categories.length > 0 && (
              <section>
                <div className="project-panel-title">Categories</div>
                <div className="project-chips">
                  {categories.map((c) => (
                    <span key={c} className="project-chip" style={{ textTransform: "capitalize" }}>{c}</span>
                  ))}
                </div>
              </section>
            )}

            <section>
              <div className="project-panel-title">Links</div>
              <div className="project-links">
                <button
                  className="project-link"
                  type="button"
                  onClick={async () => { try { await open(`${MODRINTH_URL}/mod/${detailItem!.id}`); } catch {} }}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}><circle cx="12" cy="12" r="9" /></svg>
                  Modrinth
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3" /></svg>
                </button>

                <button
                  className="project-link"
                  type="button"
                  onClick={async () => {
                    try {
                      const slug = (projectData?.slug || detailItem!.name)
                        .toLowerCase()
                        .replace(/[^a-z0-9-]/g, "-")
                        .replace(/-+/g, "-")
                        .replace(/^-|-$/g, "");
                      await open(`${CURSEFORGE_URL}/minecraft/mc-mods/${slug}`);
                    } catch {}
                  }}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="3" width="20" height="14" rx="2" /><path d="M8 21h8M12 17v4" />
                  </svg>
                  CurseForge
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3" /></svg>
                </button>

                {sourceUrl && (
                  <button className="project-link" type="button" onClick={async () => { try { await open(sourceUrl); } catch {} }}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                      <path d="M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22" />
                    </svg>
                    GitHub
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3" /></svg>
                  </button>
                )}
              </div>
            </section>

            {((projectMembers?.authors && projectMembers.authors.length > 0) || detailItem.author || projectMembers?.organization || detailItem.organization) && (
              <section>
                <div className="project-panel-title">Creators</div>
                <div className="project-creators">
                  {(projectMembers?.organization || detailItem.organization) && (
                    <div className="project-creator">
                      <div className="project-creator__avatar" style={{ display: "grid", placeItems: "center" }}>
                        <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} style={{ color: "var(--text-3)" }}>
                          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />
                          <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
                        </svg>
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div className="project-creator__name truncate">{projectMembers?.organization || detailItem.organization}</div>
                        <div className="project-creator__role">Organization</div>
                      </div>
                    </div>
                  )}

                  {(() => {
                    const authors = projectMembers?.authors && projectMembers.authors.length > 0
                      ? projectMembers.authors
                      : detailItem.author
                        ? [detailItem.author]
                        : [];
                    if (authors.length === 0) return null;

                    const getAuthorRole = (index: number) => {
                      if (authors.length === 1) return "Creator";
                      if (index === 0) return "Project lead";
                      return "Maintainer";
                    };

                    return authors.map((author, index) => (
                      <div key={author} className="project-creator">
                        <div
                          className="project-creator__avatar"
                          style={{ backgroundImage: `url(https://mc-heads.net/avatar/${author}/48)` }}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div className="project-creator__name truncate">{author}</div>
                          <div className="project-creator__role">{getAuthorRole(index)}</div>
                        </div>
                      </div>
                    ));
                  })()}
                </div>
              </section>
            )}
          </aside>
        </div>
      </div>

      {viewingScreenshot && (
        <div
          className="ss-viewer"
          style={{ cursor: ssDragging ? "grabbing" : ssZoom > 1 ? "grab" : "default" }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setViewingScreenshot(null);
              setSsZoom(1);
              setSsPos({ x: 0, y: 0 });
            }
          }}
          onWheel={(e) => {
            e.preventDefault();
            setSsZoom((z) => {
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
          <button
            className="ss-viewer__close"
            onClick={() => { setViewingScreenshot(null); setSsZoom(1); setSsPos({ x: 0, y: 0 }); }}
            type="button"
            aria-label="Close"
          >
            ×
          </button>

          <div className="ss-viewer__controls">
            <button
              className="ss-viewer__btn"
              type="button"
              onClick={() => setSsZoom((z) => { const n = Math.max(1, +(z - 0.25).toFixed(2)); if (n === 1) setSsPos({ x: 0, y: 0 }); return n; })}
            >
              −
            </button>
            <span className="ss-viewer__zoom">{Math.round(ssZoom * 100)}%</span>
            <button className="ss-viewer__btn" type="button" onClick={() => setSsZoom((z) => Math.min(5, +(z + 0.25).toFixed(2)))}>
              +
            </button>
            <div className="ss-viewer__sep" />
            <button className="ss-viewer__reset" type="button" onClick={() => { setSsZoom(1); setSsPos({ x: 0, y: 0 }); }}>
              Reset
            </button>
          </div>

          <div
            className="ss-viewer__image"
            style={{
              transform: `translate(${ssPos.x}px, ${ssPos.y}px) scale(${ssZoom})`,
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
                borderRadius: ssZoom <= 1 ? 8 : 0,
              }}
            />
          </div>
        </div>
      )}
    </>
  );
}

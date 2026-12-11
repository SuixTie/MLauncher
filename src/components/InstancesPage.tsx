import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStore, type Instance, type BackupEntry } from "../store";

type FilterTab = "all" | "modded" | "vanilla" | "favorites";
type SortMode = "recent" | "name" | "mods";

const FAVORITES_KEY = "mlauncher-instance-favorites";

function isVanillaInstance(inst: Instance) {
  return inst.loader.toLowerCase() === "vanilla";
}

function getInstalledModsCount(inst: Instance) {
  return inst.installedMods.filter((mod) => mod.type === "mod" || !mod.type).length;
}

function getResourcePacksCount(inst: Instance) {
  return inst.installedMods.filter((mod) => mod.type === "resourcepack").length;
}

function getShadersCount(inst: Instance) {
  return inst.installedMods.filter((mod) => mod.type === "shader").length;
}

function buildSummary(inst: Instance) {
  const parts: string[] = [];
  const modCount = getInstalledModsCount(inst);
  const packCount = getResourcePacksCount(inst);
  const shaderCount = getShadersCount(inst);

  if (modCount > 0) parts.push(`${modCount} mod${modCount === 1 ? "" : "s"}`);
  if (packCount > 0) parts.push(`${packCount} resourcepack${packCount === 1 ? "" : "s"}`);
  if (shaderCount > 0) parts.push(`${shaderCount} shader${shaderCount === 1 ? "" : "s"}`);

  if (parts.length === 0) return "No mods installed";
  if (parts.length === 1) return `${parts[0]} installed`;
  return parts.join(", ");
}

function copyMods(inst: Instance) {
  return inst.installedMods.map((mod) => ({ ...mod }));
}

function formatPlayTime(inst: Instance) {
  const minutes = inst.playTime || 0;
  
  if (minutes === 0) return "Never played";
  
  if (minutes < 60) {
    return `${minutes} min`;
  }
  
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  
  if (hours < 24) {
    return remainingMinutes > 0 ? `${hours}h ${remainingMinutes}m` : `${hours}h`;
  }
  
  const days = Math.floor(hours / 24);
  const remainingHours = hours % 24;
  
  if (remainingHours > 0) {
    return `${days}d ${remainingHours}h`;
  }
  
  return `${days}d`;
}

function getPanelAccent(inst: Instance) {
  return {
    background: '#13161e',
    boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${inst.color} 18%, transparent)`,
  };
}

function InstanceIcon({ inst }: { inst: Instance }) {
  const hasIconUrl = Boolean(inst.iconUrl);
  const fallback = inst.icon?.trim() || inst.name.charAt(0).toUpperCase();

  return hasIconUrl ? (
    <img src={inst.iconUrl} alt={inst.name} />
  ) : (
    <div className="instances-page__icon-fallback">{fallback}</div>
  );
}

export default function InstancesPage() {
  const {
    instances,
    selectedInstId,
    setSelectedInstId,
    setPage,
    setEditInstId,
    deleteInstance,
    addInstance,
    addBackup,
    toast,
    gameDir,
    updateInstance,
    instancesViewMode,
    account,
  } = useStore();

  const [activeTab, setActiveTab] = useState<FilterTab>("all");
  const [sortMode, setSortMode] = useState<SortMode>("recent");
  const [favorites, setFavorites] = useState<number[]>([]);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [sortDropdownOpen, setSortDropdownOpen] = useState(false);
  const [hideStats, setHideStats] = useState(false);
  const [heroHeight, setHeroHeight] = useState<number | null>(null);
  const [compactMenu, setCompactMenu] = useState(false);
  const [menuCompactLevel, setMenuCompactLevel] = useState(0); // 0 = normal, 1 = compact, 2 = very compact
  
  const detailRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(FAVORITES_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        setFavorites(parsed.filter((value): value is number => typeof value === "number"));
      }
    } catch {
      setFavorites([]);
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
    } catch {
      // ignore persistence failures
    }
  }, [favorites]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownOpen || moreMenuOpen || sortDropdownOpen) {
        const target = e.target as HTMLElement;
        if (!target.closest('.instances-detail__play-group') && !target.closest('.instances-detail__dropdown') && !target.closest('.instances-detail__more-btn') && !target.closest('.instances-detail__more-menu') && !target.closest('.instances-page__sort')) {
          setDropdownOpen(false);
          setMoreMenuOpen(false);
          setSortDropdownOpen(false);
        }
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [dropdownOpen, moreMenuOpen, sortDropdownOpen]);

  // Проверяем, помещается ли menu полностью в контейнер
  useEffect(() => {
    let timeoutId: number;
    let rafId: number;
    const stateRef = { hideStats, compactMenu, heroHeight, menuCompactLevel };
    
    const checkOverflow = () => {
      clearTimeout(timeoutId);
      
      timeoutId = window.setTimeout(() => {
        if (!detailRef.current || !menuRef.current || !heroRef.current) return;
        
        const container = detailRef.current;
        const menu = menuRef.current;
        const hero = heroRef.current;
        const stats = container.querySelector('.instances-detail__stats');
        
        // Используем requestAnimationFrame для получения актуальных размеров после рендера
        rafId = requestAnimationFrame(() => {
          const containerRect = container.getBoundingClientRect();
          const menuRect = menu.getBoundingClientRect();
          const currentHeroHeight = hero.offsetHeight;
          
          const containerPadding = 10;
          const availableBottom = containerRect.bottom - containerPadding;
          const overflow = menuRect.bottom - availableBottom;
          
          // Большой гистерезис для стабильности
          const needsCompression = overflow > 5; // Уменьшен порог для более быстрой реакции
          const canExpand = overflow < -40;
          
          let shouldHideStats = stateRef.hideStats;
          let shouldCompactMenu = stateRef.compactMenu;
          let shouldSetHeroHeight = stateRef.heroHeight;
          let shouldSetCompactLevel = stateRef.menuCompactLevel;
          
          if (needsCompression) {
            // Нужно сжатие
            if (stats && !stateRef.hideStats) {
              shouldHideStats = true;
              shouldSetCompactLevel = 0;
            } else if (!stateRef.compactMenu) {
              shouldCompactMenu = true;
              shouldSetCompactLevel = 1; // Базовая компактность
            } else {
              // Меню уже компактное, увеличиваем уровень компактности или уменьшаем hero
              if (stateRef.menuCompactLevel < 2 && overflow > 5) {
                // Сначала пробуем увеличить компактность меню
                shouldSetCompactLevel = 2;
              } else if (overflow > 5) {
                // Если меню уже максимально компактное, уменьшаем hero
                const minHeroHeight = 120;
                const targetHeight = Math.max(minHeroHeight, currentHeroHeight - overflow - 30);
                
                if (!stateRef.heroHeight || Math.abs(targetHeight - (stateRef.heroHeight || currentHeroHeight)) > 15) {
                  shouldSetHeroHeight = targetHeight;
                  
                  // Обновляем уровень компактности на основе высоты hero
                  if (targetHeight <= 130) {
                    shouldSetCompactLevel = 2;
                  } else if (targetHeight <= 170) {
                    shouldSetCompactLevel = 1;
                  }
                }
              }
            }
          } else if (canExpand) {
            // Можно расширить
            shouldHideStats = false;
            shouldCompactMenu = false;
            shouldSetHeroHeight = null;
            shouldSetCompactLevel = 0;
          }
          
          // Применяем изменения батчем
          if (shouldHideStats !== stateRef.hideStats ||
              shouldCompactMenu !== stateRef.compactMenu ||
              shouldSetHeroHeight !== stateRef.heroHeight ||
              shouldSetCompactLevel !== stateRef.menuCompactLevel) {
            
            stateRef.hideStats = shouldHideStats;
            stateRef.compactMenu = shouldCompactMenu;
            stateRef.heroHeight = shouldSetHeroHeight;
            stateRef.menuCompactLevel = shouldSetCompactLevel;
            
            setHideStats(shouldHideStats);
            setCompactMenu(shouldCompactMenu);
            setHeroHeight(shouldSetHeroHeight);
            setMenuCompactLevel(shouldSetCompactLevel);
          }
        });
      }, 200);
    };
    
    // Первоначальная проверка
    const initialTimeout = window.setTimeout(checkOverflow, 300);
    
    // ResizeObserver только для контейнера
    const resizeObserver = new ResizeObserver(() => {
      checkOverflow();
    });
    
    if (detailRef.current) {
      resizeObserver.observe(detailRef.current);
    }
    
    // Window resize
    const handleResize = () => {
      checkOverflow();
    };
    window.addEventListener('resize', handleResize);
    
    return () => {
      clearTimeout(timeoutId);
      clearTimeout(initialTimeout);
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      window.removeEventListener('resize', handleResize);
    };
  }, [selectedInstId]); // Убираем зависимости от состояний!

  const normalizedFavorites = useMemo(() => {
    const alive = favorites.filter((id) => instances.some((inst) => inst.id === id));
    return Array.from(new Set(alive));
  }, [favorites, instances]);

  useEffect(() => {
    if (normalizedFavorites.length !== favorites.length) {
      setFavorites(normalizedFavorites);
    }
  }, [favorites.length, normalizedFavorites]);

  const stats = useMemo(() => {
    const allCount = instances.length;
    const moddedCount = instances.filter((inst) => !isVanillaInstance(inst)).length;
    const vanillaCount = instances.filter((inst) => isVanillaInstance(inst)).length;
    const favoritesCount = normalizedFavorites.length;

    return { allCount, moddedCount, vanillaCount, favoritesCount };
  }, [instances, normalizedFavorites]);

  const visibleInstances = useMemo(() => {
    const filtered = instances.filter((inst) => {
      if (activeTab === "favorites") return normalizedFavorites.includes(inst.id);
      if (activeTab === "modded") return !isVanillaInstance(inst);
      if (activeTab === "vanilla") return isVanillaInstance(inst);
      return true;
    });

    const sorted = [...filtered];
    if (sortMode === "name") {
      sorted.sort((a, b) => a.name.localeCompare(b.name));
    } else if (sortMode === "mods") {
      sorted.sort((a, b) => getInstalledModsCount(b) - getInstalledModsCount(a));
    } else {
      sorted.reverse();
    }

    return sorted;
  }, [instances, activeTab, normalizedFavorites, sortMode]);

  useEffect(() => {
    if (visibleInstances.length === 0) {
      if (selectedInstId !== null) setSelectedInstId(null);
      return;
    }

    const currentVisible = selectedInstId ? visibleInstances.some((inst) => inst.id === selectedInstId) : false;
    if (!currentVisible) {
      setSelectedInstId(visibleInstances[0].id);
    }
  }, [selectedInstId, setSelectedInstId, visibleInstances]);

  const selectedInstance = useMemo(() => {
    return instances.find((inst) => inst.id === selectedInstId) ?? visibleInstances[0] ?? instances[0] ?? null;
  }, [instances, selectedInstId, visibleInstances]);

  function toggleFavorite(id: number) {
    setFavorites((current) => {
      if (current.includes(id)) return current.filter((value) => value !== id);
      return [...current, id];
    });
  }

  function newInstance() {
    const id = Date.now();
    addInstance({
      id,
      name: `New Instance ${instances.length + 1}`,
      icon: "🎮",
      iconBg: "#1bd96a18",
      color: "#1bd96a",
      version: "1.21.4",
      loader: "Fabric",
      lastPlayed: "Never",
      ram: 4096,
      javaPath: "",
      jvmArgs: "",
      resW: 1280,
      resH: 720,
      notes: "",
      tags: [],
      installedMods: [],
      buildPath: gameDir || undefined,
    });
    setSelectedInstId(id);
    setEditInstId(id, "instances");
    setPage("instance-edit");
    toast("Instance created", "success");
  }

  function doDelete(id: number) {
    const inst = instances.find((value) => value.id === id);
    deleteInstance(id);
    setConfirmId(null);
    setFavorites((current) => current.filter((value) => value !== id));
    if (inst) toast(`Deleted ${inst.name}`, "info");
  }

  function duplicateInstance(inst: Instance) {
    const id = Date.now();
    const duplicate: Instance = {
      ...inst,
      id,
      name: `${inst.name} Copy`,
      lastPlayed: "Never",
      tags: [...inst.tags],
      installedMods: copyMods(inst),
    };

    addInstance(duplicate);
    setSelectedInstId(id);
    toast(`Duplicated ${inst.name}`, "success");
  }

  function backupInstance(inst: Instance) {
    const backup: BackupEntry = {
      id: Date.now(),
      instId: inst.id,
      instName: inst.name,
      instIcon: inst.icon,
      instColor: inst.color,
      date: new Date().toISOString(),
      label: `Backup ${new Date().toLocaleString()}`,
      snapshot: {
        ...inst,
        tags: [...inst.tags],
        installedMods: copyMods(inst),
      },
    };

    addBackup(backup);
    toast(`Backup created for ${inst.name}`, "success");
  }

  async function exportInstance(inst: Instance) {
    const manifest = {
      mlauncher: "1.0",
      exportedAt: new Date().toISOString(),
      instance: inst,
    };

    const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${inst.name.replace(/[^a-z0-9_-]/gi, "_")}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast(`Exported ${inst.name}`, "success");
  }

  async function launchInstance(inst: Instance) {
    try {
      toast(`Launching ${inst.name}…`, "info");
      const { invoke } = await import("@tauri-apps/api/core");
      console.log("🔑 [InstancesPage] Account type:", account?.type, "| Account:", account);
      
      // Начинаем отслеживание сессии
      await invoke("start_play_session", { instanceId: inst.id.toString() });
      
      const result = await invoke("launch_game", {
        instanceId: inst.id.toString(),
        instanceName: inst.name,
        version: inst.version,
        loader: inst.loader,
        ram: inst.ram,
        javaPath: inst.javaPath || null,
        jvmArgs: inst.jvmArgs || null,
        resW: inst.resW,
        resH: inst.resH,
        fullscreen: inst.fullscreen || false,
        buildPath: inst.buildPath || gameDir || null,
        username: account?.username || null,
        uuid: account?.uuid || null,
        accessToken: account?.accessToken || null,
        accountType: account?.type || null,
      });
      
      // Обновляем статус: игра запущена
      const now = new Date();
      const launchTimeStr = now.toLocaleString("en-US", { 
        month: "short", 
        day: "numeric", 
        hour: "numeric", 
        minute: "2-digit",
        hour12: true 
      });
      updateInstance(inst.id, { 
        lastPlayed: launchTimeStr,
        isPlaying: true 
      });
      
      toast(result as string, "success");
      
      // Мониторинг процесса игры
      const monitorInterval = setInterval(async () => {
        try {
          const isRunning = await invoke("check_process_status", { 
            instanceId: inst.id.toString() 
          }) as boolean;
          
          if (!isRunning) {
            clearInterval(monitorInterval);
            
            const playedMinutes = await invoke("end_play_session", { 
              instanceId: inst.id.toString() 
            }) as number;
            
            const closeTime = new Date();
            const closeTimeStr = closeTime.toLocaleString("en-US", { 
              month: "short", 
              day: "numeric", 
              hour: "numeric", 
              minute: "2-digit",
              hour12: true 
            });
            
            if (playedMinutes > 0) {
              const currentPlayTime = inst.playTime || 0;
              updateInstance(inst.id, { 
                playTime: currentPlayTime + playedMinutes,
                lastPlayed: closeTimeStr,
                isPlaying: false
              });
              console.log(`✅ Game closed at ${closeTimeStr}. Played ${playedMinutes} minutes`);
              toast(`Played ${playedMinutes} minutes`, "info");
            } else {
              updateInstance(inst.id, { 
                lastPlayed: closeTimeStr,
                isPlaying: false
              });
            }
          }
        } catch (err) {
          console.error("Error monitoring process:", err);
          clearInterval(monitorInterval);
        }
      }, 5000);
      
      setTimeout(() => {
        clearInterval(monitorInterval);
        invoke("end_play_session", { instanceId: inst.id.toString() })
          .then((playedMinutes) => {
            if (typeof playedMinutes === 'number' && playedMinutes > 0) {
              const currentPlayTime = inst.playTime || 0;
              const closeTime = new Date();
              const closeTimeStr = closeTime.toLocaleString("en-US", { 
                month: "short", 
                day: "numeric", 
                hour: "numeric", 
                minute: "2-digit",
                hour12: true 
              });
              updateInstance(inst.id, { 
                playTime: currentPlayTime + playedMinutes,
                lastPlayed: closeTimeStr,
                isPlaying: false
              });
            }
          })
          .catch(console.error);
      }, 8 * 60 * 60 * 1000);
      
    } catch (err) {
      toast(`Failed to launch: ${err}`, "error");
    }
  }

  async function openFolder(inst: Instance) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('open_instance_folder', {
        instanceId: inst.id.toString(),
        instanceName: inst.name,
        buildPath: inst.buildPath || gameDir || null
      });
    } catch (err) {
      toast(`Failed to open folder: ${err}`, "error");
    }
  }

  const tabItems: Array<{ id: FilterTab; label: string; count: number }> = [
    { id: "all", label: "All", count: stats.allCount },
    { id: "modded", label: "Modded", count: stats.moddedCount },
    { id: "vanilla", label: "Vanilla", count: stats.vanillaCount },
    { id: "favorites", label: "Favorites", count: stats.favoritesCount },
  ];

  return (
    <div className={`page active instances-page instances-page--${instancesViewMode}`} id="pg-instances" style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, height: "100%", overflow: "hidden" }}>
      <div className="instances-page__layout" style={{ flex: 1, minHeight: 0 }}>
        <div className="instances-page__main">
          <div className="instances-page__tabs">
            <div className="instances-page__tabs-left">
              {tabItems.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`instances-page__tab${activeTab === tab.id ? " active" : ""}`}
                  onClick={() => setActiveTab(tab.id)}
                >
                  {tab.label} <span>({tab.count})</span>
                </button>
              ))}
            </div>

            <div className="instances-page__sort">
              <button
                type="button"
                className="instances-page__sort-trigger"
                onClick={() => setSortDropdownOpen(!sortDropdownOpen)}
              >
                <span>
                  {sortMode === "recent" && "Last Played"}
                  {sortMode === "name" && "Name"}
                  {sortMode === "mods" && "Mods"}
                </span>
                <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="6 9 12 15 18 9"/>
                </svg>
              </button>

              {sortDropdownOpen && (
                <div className="instances-page__sort-dropdown">
                  <button
                    type="button"
                    className={`instances-page__sort-option${sortMode === "recent" ? " active" : ""}`}
                    onClick={() => { setSortMode("recent"); setSortDropdownOpen(false); }}
                  >
                    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10"/>
                      <polyline points="12 6 12 12 16 14"/>
                    </svg>
                    Last Played
                  </button>
                  <button
                    type="button"
                    className={`instances-page__sort-option${sortMode === "name" ? " active" : ""}`}
                    onClick={() => { setSortMode("name"); setSortDropdownOpen(false); }}
                  >
                    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                      <line x1="21" y1="10" x2="7" y2="10"/>
                      <line x1="21" y1="6" x2="3" y2="6"/>
                      <line x1="21" y1="14" x2="3" y2="14"/>
                      <line x1="21" y1="18" x2="7" y2="18"/>
                    </svg>
                    Name
                  </button>
                  <button
                    type="button"
                    className={`instances-page__sort-option${sortMode === "mods" ? " active" : ""}`}
                    onClick={() => { setSortMode("mods"); setSortDropdownOpen(false); }}
                  >
                    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
                      <polyline points="3.27 6.96 12 12.01 20.73 6.96"/>
                      <line x1="12" y1="22.08" x2="12" y2="12"/>
                    </svg>
                    Mods
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className={`instances-page__grid${instancesViewMode === "list" ? " instances-page__grid--list" : ""}`}>
            {visibleInstances.map((inst) => {
              const isSelected = inst.id === selectedInstId;
              const isFavorite = normalizedFavorites.includes(inst.id);
              const summary = buildSummary(inst);

              return (
                <article
                  key={inst.id}
                  className={`instance-card${isSelected ? " selected" : ""}${instancesViewMode === "list" ? " instance-card--list" : ""}`}
                  onClick={() => setSelectedInstId(inst.id)}
                  style={{ ["--ic" as string]: `${inst.color}18` }}
                >
                  {(inst.mediaIconUrl || inst.iconUrl) && (
                    <div className="instance-card__media">
                      <img
                        className="instance-card__media-image"
                        src={inst.mediaIconUrl || inst.iconUrl}
                        alt={inst.name}
                      />
                    </div>
                  )}
                  {isFavorite && (
                    <div className="instance-card__favorite-badge">
                      <svg width={18} height={18} viewBox="0 0 24 24" fill="#fbbf24" stroke="#f59e0b" strokeWidth={1}>
                        <path d="m12 17.3-6.18 3.25L7 13.62 2 9.24l6.91-1L12 2.5l3.09 5.74 6.91 1-5 4.38 1.18 6.93L12 17.3Z"/>
                      </svg>
                    </div>
                  )}

                  <div className="instance-card__body">
                    <div className="instance-card__avatar" style={{ background: inst.iconBg || inst.color }}>
                      <InstanceIcon inst={inst} />
                    </div>
                    
                    <div className="instance-card__content">
                      <div className="instance-card__name">{inst.name}</div>

                      <div className="instance-card__meta">
                        <span>{inst.version}</span>
                        <span>{inst.loader}</span>
                      </div>

                      <div className="instance-card__summary">{summary}</div>

                      <div className="instance-card__status">
                        {inst.isPlaying ? (
                          <>Playing now (started: {inst.lastPlayed})</>
                        ) : (
                          <>Last played: {inst.lastPlayed}</>
                        )}
                      </div>

                      {inst.tags.length > 0 && (
                        <div className="inst-tags instance-card__tags">
                          {inst.tags.map((tag) => (
                            <span key={tag} className={`inst-tag tag-${tag.toLowerCase() in TAG_CLASS_MAP ? TAG_CLASS_MAP[tag.toLowerCase()] : "test"}`}>
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="instance-card__actions">
                      <button
                        type="button"
                        className="btn-xs play"
                        onClick={(e) => {
                          e.stopPropagation();
                          void launchInstance(inst);
                        }}
                      >
                        ▶ Play
                      </button>
                      <button
                        type="button"
                        className="btn-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditInstId(inst.id, "instances");
                          setPage("instance-edit");
                        }}
                        title="More options"
                      >
                        <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                          <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/>
                          <circle cx={12} cy={12} r={3}/>
                        </svg>
                      </button>
                      <button
                        type="button"
                        className="btn-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          openFolder(inst);
                        }}
                        title="Open folder"
                      >
                        <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                          <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                        </svg>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}

            <button type="button" className="new-inst-card" onClick={newInstance}>
              <svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                <line x1={12} y1={5} x2={12} y2={19} />
                <line x1={5} y1={12} x2={19} y2={12} />
              </svg>
              <span>New Instance</span>
              <small>Create a new instance or import a modpack</small>
            </button>

            {visibleInstances.length === 0 && (
              <div className="instances-page__empty">
                <div className="instances-page__empty-title">No instances found</div>
                <div className="instances-page__empty-subtitle">Try another tab or create a new instance.</div>
              </div>
            )}
          </div>
        </div>

        <aside className="instances-page__detail">
          {selectedInstance ? (
            <div className="instances-detail" ref={detailRef}>
              <div 
                className="instances-detail__hero" 
                ref={heroRef}
                style={{
                  ...getPanelAccent(selectedInstance),
                  ...(heroHeight !== null ? { minHeight: `${heroHeight}px`, height: `${heroHeight}px` } : {})
                }}
              >
                {selectedInstance.mediaIconUrl ? (
                  <img
                    className="instances-detail__hero-image"
                    src={selectedInstance.mediaIconUrl}
                    alt={selectedInstance.name}
                  />
                ) : null}
                <div className="instances-detail__hero-body">
                  <div className="instances-detail__avatar" style={{ background: selectedInstance.iconBg || selectedInstance.color }}>
                    <InstanceIcon inst={selectedInstance} />
                  </div>
                  <div className="instances-detail__hero-content">
                    <div className="instances-detail__name-row">
                      <div className="instances-detail__name">{selectedInstance.name}</div>
                      <button
                        type="button"
                        className={`instances-detail__badge${normalizedFavorites.includes(selectedInstance.id) ? " active" : ""}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFavorite(selectedInstance.id);
                        }}
                        aria-label="Toggle favorite"
                      >
                        <svg width={16} height={16} viewBox="0 0 24 24" fill={normalizedFavorites.includes(selectedInstance.id) ? "#fbbf24" : "none"} stroke="#fbbf24" strokeWidth={2}>
                          <path d="m12 17.3-6.18 3.25L7 13.62 2 9.24l6.91-1L12 2.5l3.09 5.74 6.91 1-5 4.38 1.18 6.93L12 17.3Z"/>
                        </svg>
                      </button>
                    </div>

                    <div className="instances-detail__meta">
                      <span>{selectedInstance.version}</span>
                      <span>{selectedInstance.loader}</span>
                    </div>
                  </div>
                </div>
                <div className="instances-detail__play-row">
                  <div className="instances-detail__play-group">
                    <button type="button" className="instances-detail__play-btn" onClick={() => void launchInstance(selectedInstance)}>
                      ▶ Play
                    </button>
                    <button 
                      type="button" 
                      className="instances-detail__split-btn" 
                      onClick={() => {
                        setDropdownOpen(!dropdownOpen);
                        setMoreMenuOpen(false);
                      }}
                    >
                      <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </button>
                  </div>
                  <button type="button" className="instances-detail__more-btn" onClick={() => {
                    setMoreMenuOpen(!moreMenuOpen);
                    setDropdownOpen(false);
                  }}>
                    ⋯
                  </button>
                  {moreMenuOpen && (
                    <div className="instances-detail__more-menu">
                      <button 
                        type="button" 
                        className="instances-detail__dropdown-item"
                        onClick={() => {
                          toast("Rename - Coming soon", "info");
                          setMoreMenuOpen(false);
                        }}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                          <path d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>
                        </svg>
                        <div className="instances-detail__dropdown-item-content">
                          <div className="instances-detail__dropdown-item-title">Rename</div>
                          <div className="instances-detail__dropdown-item-desc">Change the instance name</div>
                        </div>
                      </button>
                      <button 
                        type="button" 
                        className="instances-detail__dropdown-item"
                        onClick={() => {
                          duplicateInstance(selectedInstance);
                          setMoreMenuOpen(false);
                        }}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                          <rect x={9} y={9} width={13} height={13} rx={2} ry={2} />
                          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                        </svg>
                        <div className="instances-detail__dropdown-item-content">
                          <div className="instances-detail__dropdown-item-title">Duplicate</div>
                          <div className="instances-detail__dropdown-item-desc">Create a copy of this instance</div>
                        </div>
                      </button>
                      <button 
                        type="button" 
                        className="instances-detail__dropdown-item"
                        onClick={() => {
                          toast("Change Icon - Coming soon", "info");
                          setMoreMenuOpen(false);
                        }}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                          <rect x={3} y={3} width={7} height={7} />
                          <rect x={14} y={3} width={7} height={7} />
                          <rect x={14} y={14} width={7} height={7} />
                          <rect x={3} y={14} width={7} height={7} />
                        </svg>
                        <div className="instances-detail__dropdown-item-content">
                          <div className="instances-detail__dropdown-item-title">Change Icon</div>
                          <div className="instances-detail__dropdown-item-desc">Choose a custom icon</div>
                        </div>
                      </button>
                      <div className="instances-detail__dropdown-divider"></div>
                      <button 
                        type="button" 
                        className="instances-detail__dropdown-item"
                        onClick={() => {
                          setEditInstId(selectedInstance.id, "instances");
                          setPage("instance-edit");
                          setMoreMenuOpen(false);
                        }}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                          <path d="M20 7h-9M14 17H5M17 3v18M10 7v10"/>
                        </svg>
                        <div className="instances-detail__dropdown-item-content">
                          <div className="instances-detail__dropdown-item-title">Manage Mods</div>
                          <div className="instances-detail__dropdown-item-desc">Add or remove mods</div>
                        </div>
                      </button>
                      <button 
                        type="button" 
                        className="instances-detail__dropdown-item"
                        onClick={() => {
                          toast("Resource Packs - Coming soon", "info");
                          setMoreMenuOpen(false);
                        }}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                          <rect x={3} y={3} width={18} height={18} rx={2} ry={2} />
                          <line x1={3} y1={9} x2={21} y2={9} />
                        </svg>
                        <div className="instances-detail__dropdown-item-content">
                          <div className="instances-detail__dropdown-item-title">Resource Packs</div>
                          <div className="instances-detail__dropdown-item-desc">Manage resource packs</div>
                        </div>
                      </button>
                      <button 
                        type="button" 
                        className="instances-detail__dropdown-item"
                        onClick={() => {
                          toast("Shaders - Coming soon", "info");
                          setMoreMenuOpen(false);
                        }}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                          <circle cx={12} cy={12} r={5} />
                          <line x1={12} y1={1} x2={12} y2={3} />
                          <line x1={12} y1={21} x2={12} y2={23} />
                          <line x1={4.22} y1={4.22} x2={5.64} y2={5.64} />
                          <line x1={18.36} y1={18.36} x2={19.78} y2={19.78} />
                          <line x1={1} y1={12} x2={3} y2={12} />
                          <line x1={21} y1={12} x2={23} y2={12} />
                          <line x1={4.22} y1={19.78} x2={5.64} y2={18.36} />
                          <line x1={18.36} y1={5.64} x2={19.78} y2={4.22} />
                        </svg>
                        <div className="instances-detail__dropdown-item-content">
                          <div className="instances-detail__dropdown-item-title">Shaders</div>
                          <div className="instances-detail__dropdown-item-desc">Manage shaders</div>
                        </div>
                      </button>
                      <div className="instances-detail__dropdown-divider"></div>
                      <button 
                        type="button" 
                        className="instances-detail__dropdown-item"
                        onClick={() => {
                          toast("View Config Folder - Coming soon", "info");
                          setMoreMenuOpen(false);
                        }}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                          <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                        </svg>
                        <div className="instances-detail__dropdown-item-content">
                          <div className="instances-detail__dropdown-item-title">View Config Folder</div>
                          <div className="instances-detail__dropdown-item-desc">Open the config folder</div>
                        </div>
                      </button>
                      <button 
                        type="button" 
                        className="instances-detail__dropdown-item"
                        onClick={() => {
                          toast("View Logs - Coming soon", "info");
                          setMoreMenuOpen(false);
                        }}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                          <polyline points="14 2 14 8 20 8" />
                          <line x1={16} y1={13} x2={8} y2={13} />
                          <line x1={16} y1={17} x2={8} y2={17} />
                          <polyline points="10 9 9 9 8 9" />
                        </svg>
                        <div className="instances-detail__dropdown-item-content">
                          <div className="instances-detail__dropdown-item-title">View Logs</div>
                          <div className="instances-detail__dropdown-item-desc">Open latest log file</div>
                        </div>
                      </button>
                      <div className="instances-detail__dropdown-divider"></div>
                      <button 
                        type="button" 
                        className="instances-detail__dropdown-item instances-detail__dropdown-item--danger"
                        onClick={() => {
                          setConfirmId(selectedInstance.id);
                          setMoreMenuOpen(false);
                        }}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth={2}>
                          <polyline points="3 6 5 6 21 6" />
                          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                        </svg>
                        <div className="instances-detail__dropdown-item-content">
                          <div className="instances-detail__dropdown-item-title" style={{color: '#ef4444'}}>Delete</div>
                          <div className="instances-detail__dropdown-item-desc">Remove this instance</div>
                        </div>
                      </button>
                    </div>
                  )}
                  {dropdownOpen && (
                    <div className="instances-detail__dropdown">
                      <button 
                        type="button" 
                        className="instances-detail__dropdown-item"
                        onClick={() => {
                          void launchInstance(selectedInstance);
                          setDropdownOpen(false);
                        }}
                      >
                        <svg viewBox="0 0 24 24" fill="currentColor">
                          <path d="M8 5v14l11-7z"/>
                        </svg>
                        <div className="instances-detail__dropdown-item-content">
                          <div className="instances-detail__dropdown-item-title">Play</div>
                          <div className="instances-detail__dropdown-item-desc">Launch the instance</div>
                        </div>
                        <svg className="instances-detail__dropdown-item-arrow" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth={2.5}>
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      </button>
                      <button 
                        type="button" 
                        className="instances-detail__dropdown-item"
                        onClick={() => {
                          toast("Play with Options - Coming soon", "info");
                          setDropdownOpen(false);
                        }}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                          <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/>
                          <circle cx={12} cy={12} r={3}/>
                        </svg>
                        <div className="instances-detail__dropdown-item-content">
                          <div className="instances-detail__dropdown-item-title">Play with Options</div>
                          <div className="instances-detail__dropdown-item-desc">Choose version, RAM, and more</div>
                        </div>
                        <svg className="instances-detail__dropdown-item-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                          <polyline points="9 18 15 12 9 6" />
                        </svg>
                      </button>
                      <button 
                        type="button" 
                        className="instances-detail__dropdown-item"
                        onClick={() => {
                          toast("Open in Terminal - Coming soon", "info");
                          setDropdownOpen(false);
                        }}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                          <polyline points="4 17 10 11 4 5" />
                          <line x1={12} y1={19} x2={20} y2={19} />
                        </svg>
                        <div className="instances-detail__dropdown-item-content">
                          <div className="instances-detail__dropdown-item-title">Open in Terminal</div>
                          <div className="instances-detail__dropdown-item-desc">Open the instance folder in terminal</div>
                        </div>
                      </button>
                      <button 
                        type="button" 
                        className="instances-detail__dropdown-item"
                        onClick={() => {
                          toast("Play Offline - Coming soon", "info");
                          setDropdownOpen(false);
                        }}
                      >
                        <svg viewBox="0 0 24 24" fill="currentColor">
                          <circle cx={12} cy={12} r={10} />
                          <polygon points="10 8 16 12 10 16 10 8" fill="#1a1f2e"/>
                        </svg>
                        <div className="instances-detail__dropdown-item-content">
                          <div className="instances-detail__dropdown-item-title">Play Offline</div>
                          <div className="instances-detail__dropdown-item-desc">Launch without connecting to internet</div>
                        </div>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div 
                className={`instances-detail__menu${compactMenu ? ' compact' : ''}`}
                data-compact-level={menuCompactLevel}
                ref={menuRef}
              >
                <button type="button" className="instances-detail__menu-item" onClick={() => { setEditInstId(selectedInstance.id, "instances"); setPage("instance-edit"); }}>
                  <span className="instances-detail__menu-icon">✎</span>
                  <span>
                    <strong>Edit Instance</strong>
                    <small>Change version, mods and more</small>
                  </span>
                </button>
                <button type="button" className="instances-detail__menu-item" onClick={() => openFolder(selectedInstance)}>
                  <span className="instances-detail__menu-icon">
                    <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                    </svg>
                  </span>
                  <span>
                    <strong>Open Folder</strong>
                    <small>Open the instance folder</small>
                  </span>
                </button>
                <button type="button" className="instances-detail__menu-item" onClick={() => backupInstance(selectedInstance)}>
                  <span className="instances-detail__menu-icon">
                    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                      <rect x={3} y={3} width={18} height={18} rx={2} ry={2} />
                      <path d="M7 7h10M7 12h10M7 17h6" />
                    </svg>
                  </span>
                  <span>
                    <strong>Backup</strong>
                    <small>Create a backup of this instance</small>
                  </span>
                </button>
                <button type="button" className="instances-detail__menu-item" onClick={() => duplicateInstance(selectedInstance)}>
                  <span className="instances-detail__menu-icon">
                    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                      <rect x={9} y={9} width={13} height={13} rx={2} ry={2} />
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                    </svg>
                  </span>
                  <span>
                    <strong>Duplicate</strong>
                    <small>Create a copy of this instance</small>
                  </span>
                </button>
                <button type="button" className="instances-detail__menu-item" onClick={() => void exportInstance(selectedInstance)}>
                  <span className="instances-detail__menu-icon">
                    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="7 10 12 15 17 10" />
                      <line x1={12} y1={15} x2={12} y2={3} />
                    </svg>
                  </span>
                  <span>
                    <strong>Export</strong>
                    <small>Export instance to file</small>
                  </span>
                </button>
                <button type="button" className="instances-detail__menu-item danger" onClick={() => setConfirmId(selectedInstance.id)}>
                  <span className="instances-detail__menu-icon">
                    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="3 6 5 6 21 6" />
                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                      <line x1={10} y1={11} x2={10} y2={17} />
                      <line x1={14} y1={11} x2={14} y2={17} />
                    </svg>
                  </span>
                  <span>
                    <strong>Delete</strong>
                    <small>Remove this instance</small>
                  </span>
                </button>
              </div>

              {!hideStats && (
                <div className="instances-detail__stats">
                  <div className="instances-detail__stat">
                    <div className="instances-detail__stat-icon">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
                        <polyline points="3.27 6.96 12 12.01 20.73 6.96"/>
                        <line x1="12" y1="22.08" x2="12" y2="12"/>
                      </svg>
                    </div>
                    <div className="instances-detail__stat-content">
                      <span>Mods</span>
                      <strong>{getInstalledModsCount(selectedInstance)} installed</strong>
                    </div>
                  </div>
                  <div className="instances-detail__stat">
                    <div className="instances-detail__stat-icon">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/>
                        <polyline points="13 2 13 9 20 9"/>
                      </svg>
                    </div>
                    <div className="instances-detail__stat-content">
                      <span>Shaders</span>
                      <strong>{getShadersCount(selectedInstance)} installed</strong>
                    </div>
                  </div>
                  <div className="instances-detail__stat">
                    <div className="instances-detail__stat-icon">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
                        <rect x="7" y="7" width="3" height="9"/>
                        <rect x="14" y="7" width="3" height="5"/>
                      </svg>
                    </div>
                    <div className="instances-detail__stat-content">
                      <span>Resource Packs</span>
                      <strong>{getResourcePacksCount(selectedInstance)} installed</strong>
                    </div>
                  </div>
                  <div className="instances-detail__stat">
                    <div className="instances-detail__stat-icon">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="10"/>
                        <polyline points="12 6 12 12 16 14"/>
                      </svg>
                    </div>
                    <div className="instances-detail__stat-content">
                      <span>Play Time</span>
                      <strong>{formatPlayTime(selectedInstance)}</strong>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="instances-detail instances-detail--empty">
              <div className="instances-page__empty-title">No selection</div>
              <div className="instances-page__empty-subtitle">Create or select an instance to see its details.</div>
            </div>
          )}
        </aside>
      </div>

      {confirmId !== null && (
        <div className="modal-overlay open">
          <div className="modal confirm-modal">
            <div className="confirm-icon">🗑️</div>
            <div className="confirm-title">Delete Instance?</div>
            <div className="confirm-sub">
              This will permanently delete "{instances.find((inst) => inst.id === confirmId)?.name}". This action cannot be undone.
            </div>
            <div className="modal-actions">
              <button className="btn btn-ghost" type="button" onClick={() => setConfirmId(null)}>
                Cancel
              </button>
              <button
                className="btn"
                type="button"
                style={{ background: "var(--red)", color: "#fff" }}
                onClick={() => doDelete(confirmId)}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const TAG_CLASS_MAP: Record<string, string> = {
  survival: "green",
  tech: "blue",
  magic: "purple",
  adventure: "orange",
  hardcore: "red",
  creative: "teal",
  modded: "blue",
  vanilla: "test",
};

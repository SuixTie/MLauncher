import React, { useCallback, useEffect, useRef, useState } from "react";
import { useStore } from "../store";
import * as newsModule from "../types/news";

interface NewsItem {
  id: string;
  tag: string;
  title: string;
  date: string;
  imageUrl: string;
  url: string;
}

interface QuickAction {
  id: string;
  title: string;
  subtitle: string;
  variant: "green" | "blue" | "purple" | "orange";
  icon: JSX.Element;
  onClick: () => void;
}

interface InstanceMenuAction {
  label: string;
  hint: string;
  icon: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
  separatorBefore?: boolean;
}

function useMinecraftNews() {
  const [news, setNews] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;

    newsModule
      .fetchMinecraftNews()
      .then((articles) => {
        if (cancelled) return;
        setNews(
          articles.slice(0, 6).map((a) => ({
            id: a.url || a.title,
            tag: (a.category ?? "news").toUpperCase(),
            title: a.title,
            date: a.date ?? "",
            imageUrl: a.image_url ?? "",
            url: a.url,
          }))
        );
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setError(true);
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return { news, loading, error };
}

function NewsCard({ item }: { item: NewsItem }) {
  const [imgErr, setImgErr] = useState(false);

  const openNews = async () => {
    try {
      const { open } = await import("@tauri-apps/plugin-shell");
      await open(item.url);
    } catch (err) {
      console.error("Failed to open with Tauri:", err);
      window.open(item.url, "_blank");
    }
  };

  return (
    <button className="home-news-card" onClick={openNews} type="button">
      <div className="home-news-card__thumb">
        {item.imageUrl && !imgErr ? (
          <img
            src={item.imageUrl}
            alt={item.title}
            loading="lazy"
            onError={() => setImgErr(true)}
          />
        ) : (
          <div className="home-news-card__fallback">⛏️</div>
        )}
        <span className="home-news-card__tag">{item.tag}</span>
      </div>
      <div className="home-news-card__body">
        <div className="home-news-card__title">{item.title}</div>
        <div className="home-news-card__date">{item.date}</div>
      </div>
    </button>
  );
}

function NewsSkeletons() {
  return (
    <>
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="home-news-card home-news-card--skeleton">
          <div className="home-news-card__thumb">
            <div className="home-skeleton home-skeleton--thumb" />
            <span className="home-news-card__tag">NEWS</span>
          </div>
          <div className="home-news-card__body">
            <div className="home-skeleton home-skeleton--title" />
            <div className="home-skeleton home-skeleton--date" />
          </div>
        </div>
      ))}
    </>
  );
}

export default function HomePage() {
  const {
    instances,
    selectedInstId,
    setSelectedInstId,
    setPage,
    setEditInstId,
    updateInstance,
    deleteInstance,
    addInstance,
    addBackup,
    addHistory,
    toast,
    gameDir,
    account,
  } = useStore();

  const { news, loading: newsLoading, error: newsError } = useMinecraftNews();
  const recent = [...instances].reverse().slice(0, 3);
  const selInst = instances.find((i) => i.id === selectedInstId);
  const [moreMenu, setMoreMenu] = useState<{
    id: number;
    top: number;
    left: number;
    placement: "up" | "down";
  } | null>(null);
  const [favoriteIds, setFavoriteIds] = useState<number[]>([]);
  const [moreMenuClosing, setMoreMenuClosing] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const moreMenuAnchorRef = useRef<HTMLButtonElement | null>(null);
  const moreMenuScrollParentRef = useRef<HTMLElement | Window | null>(null);
  const moreMenuCloseTimerRef = useRef<number | null>(null);
  const MORE_MENU_WIDTH = 110;
  const MORE_MENU_HEIGHT = 276;
  const MORE_MENU_PADDING = 5;
  const MORE_MENU_GAP = 8;

  function getScrollParent(element: HTMLElement | null): HTMLElement | Window {
    let parent = element?.parentElement ?? null;

    while (parent) {
      const style = window.getComputedStyle(parent);
      const overflowY = style.overflowY;

      if (/(auto|scroll|overlay)/.test(overflowY) && parent.scrollHeight > parent.clientHeight) {
        return parent;
      }

      parent = parent.parentElement;
    }

    return window;
  }

  const updateMoreMenuPosition = useCallback(() => {
    const anchor = moreMenuAnchorRef.current;
    if (!anchor) return;

    const rect = anchor.getBoundingClientRect();
    const menuHeight = moreMenuRef.current?.getBoundingClientRect().height ?? MORE_MENU_HEIGHT;
    const left = Math.min(
      Math.max(MORE_MENU_PADDING, rect.right - MORE_MENU_WIDTH),
      Math.max(MORE_MENU_PADDING, window.innerWidth - MORE_MENU_WIDTH - MORE_MENU_PADDING)
    );
    const openUp = rect.bottom + menuHeight + MORE_MENU_PADDING > window.innerHeight && rect.top > menuHeight + MORE_MENU_GAP;
    const top = Math.max(MORE_MENU_PADDING, openUp ? rect.top - menuHeight - MORE_MENU_GAP : rect.bottom + 8);
    const placement: "up" | "down" = openUp ? "up" : "down";

    setMoreMenu((current) => {
      if (!current) return current;
      if (current.top === top && current.left === left && current.placement === placement) {
        return current;
      }

      return { ...current, top, left, placement };
    });
  }, []);

  useEffect(() => {
    if (!moreMenu) return;

    const onMouseDown = (event: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(event.target as Node)) {
        closeMoreMenu();
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeMoreMenu();
      }
    };

    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [moreMenu, moreMenuClosing]);

  useEffect(() => {
    if (!moreMenu) return;

    updateMoreMenuPosition();

    let rafId = 0;
    const scheduleUpdate = () => {
      window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(updateMoreMenuPosition);
    };

    const scrollTarget = moreMenuScrollParentRef.current ?? window;
    scrollTarget.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate);

    const resizeObserver =
      "ResizeObserver" in window && moreMenuAnchorRef.current
        ? new ResizeObserver(scheduleUpdate)
        : null;

    if (resizeObserver && moreMenuAnchorRef.current) {
      resizeObserver.observe(moreMenuAnchorRef.current);
    }

    return () => {
      scrollTarget.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
      window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
    };
  }, [moreMenu, updateMoreMenuPosition]);

  function openMoreMenu(event: React.MouseEvent<HTMLButtonElement>, inst: (typeof instances)[number]) {
    event.stopPropagation();

    if (moreMenuCloseTimerRef.current !== null) {
      window.clearTimeout(moreMenuCloseTimerRef.current);
      moreMenuCloseTimerRef.current = null;
    }

    setMoreMenuClosing(false);
    moreMenuAnchorRef.current = event.currentTarget;
    moreMenuScrollParentRef.current = getScrollParent(event.currentTarget);

    const rect = event.currentTarget.getBoundingClientRect();
    const left = Math.min(
      Math.max(MORE_MENU_PADDING, rect.right - MORE_MENU_WIDTH),
      Math.max(MORE_MENU_PADDING, window.innerWidth - MORE_MENU_WIDTH - MORE_MENU_PADDING)
    );
    const menuHeight = moreMenuRef.current?.getBoundingClientRect().height ?? MORE_MENU_HEIGHT;
    const openUp = rect.bottom + menuHeight + MORE_MENU_PADDING > window.innerHeight && rect.top > menuHeight + MORE_MENU_GAP;
    const top = openUp ? rect.top - menuHeight - MORE_MENU_GAP : rect.bottom + 8;
    const placement: "up" | "down" = openUp ? "up" : "down";

    setMoreMenu({
      id: inst.id,
      top: Math.max(MORE_MENU_PADDING, top),
      left,
      placement,
    });
  }

  function closeMoreMenu() {
    if (moreMenuClosing) return;

    setMoreMenuClosing(true);

    if (moreMenuCloseTimerRef.current !== null) {
      window.clearTimeout(moreMenuCloseTimerRef.current);
    }

    moreMenuCloseTimerRef.current = window.setTimeout(() => {
      moreMenuAnchorRef.current = null;
      moreMenuScrollParentRef.current = null;
      moreMenuCloseTimerRef.current = null;
      setMoreMenuClosing(false);
      setMoreMenu(null);
    }, 220);
  }

  async function handleOpenInstanceFolder(inst: (typeof instances)[number]) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("open_instance_folder", {
        instanceId: inst.id.toString(),
        instanceName: inst.name,
        buildPath: inst.buildPath || gameDir || null,
      });
      toast(`Opened ${inst.name} folder`, "success");
    } catch (err) {
      console.error("Failed to open instance folder:", err);
      toast("Failed to open folder", "error");
    } finally {
      closeMoreMenu();
    }
  }

  async function handleCreateBackup(inst: (typeof instances)[number]) {
    try {
      const snapshot = {
        ...inst,
        tags: [...inst.tags],
        installedMods: inst.installedMods.map((mod) => ({ ...mod })),
      };

      addBackup({
        id: Date.now(),
        instId: inst.id,
        instName: inst.name,
        instIcon: inst.icon,
        instColor: inst.color,
        date: new Date().toISOString(),
        label: `Manual backup • ${new Date().toLocaleString()}`,
        snapshot,
      });

      toast(`Backup created for ${inst.name}`, "success");
    } catch (err) {
      console.error("Failed to create backup:", err);
      toast("Failed to create backup", "error");
    } finally {
      closeMoreMenu();
    }
  }

  function handleDuplicateInstance(inst: (typeof instances)[number]) {
    const makeUniqueName = (baseName: string) => {
      let candidate = `${baseName} Copy`;
      let suffix = 2;

      while (instances.some((item) => item.name === candidate)) {
        candidate = `${baseName} Copy ${suffix}`;
        suffix += 1;
      }

      return candidate;
    };

    const newId = Date.now();
    const duplicatedInstance = {
      ...inst,
      id: newId,
      name: makeUniqueName(inst.name),
      lastPlayed: "Never",
      tags: [...inst.tags],
      installedMods: inst.installedMods.map((mod) => ({ ...mod })),
    };

    addInstance(duplicatedInstance);
    setSelectedInstId(newId);
    toast(`Created copy of ${inst.name}`, "success");
    closeMoreMenu();
  }

  async function handleShareInstance(inst: (typeof instances)[number]) {
    try {
      const shareText = [
        `Minecraft instance: ${inst.name}`,
        `Version: ${inst.version}`,
        `Loader: ${inst.loader}`,
        `RAM: ${inst.ram} MB`,
        `Mods: ${inst.installedMods.length}`,
      ].join("\n");

      if (navigator.share) {
        await navigator.share({
          title: inst.name,
          text: shareText,
        });
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareText);
      } else {
        window.prompt("Copy instance details", shareText);
        return;
      }

      toast(`Share data ready for ${inst.name}`, "success");
    } catch (err) {
      console.error("Failed to share instance:", err);
      toast("Failed to share instance", "error");
    } finally {
      closeMoreMenu();
    }
  }

  function handleToggleFavoriteInstance(inst: (typeof instances)[number]) {
    const isFavorite = favoriteIds.includes(inst.id);

    setFavoriteIds((current) =>
      current.includes(inst.id)
        ? current.filter((id) => id !== inst.id)
        : [...current, inst.id]
    );

    toast(isFavorite ? `Removed ${inst.name} from favorites` : `Added ${inst.name} to favorites`, "success");
    closeMoreMenu();
  }

  function handleOpenEdit(inst: (typeof instances)[number]) {
    setSelectedInstId(inst.id);
    setEditInstId(inst.id, "home");
    setPage("instance-edit");
    closeMoreMenu();
  }

  function handleDeleteInstance(inst: (typeof instances)[number]) {
    const confirmed = window.confirm(
      `Удалить сборку "${inst.name}" из лаунчера?\n\nФайлы на диске останутся на месте.`
    );

    if (!confirmed) return;

    deleteInstance(inst.id);
    if (selectedInstId === inst.id) {
      setSelectedInstId(null);
    }
    toast(`Deleted ${inst.name} from launcher`, "info");
    closeMoreMenu();
  }

  const quickActions: QuickAction[] = [
    {
      id: "mods",
      title: "Install Mods",
      subtitle: "Browse and install mods",
      variant: "green",
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 8.5 12 4l8 4.5V16l-8 4-8-4V8.5Z" />
          <path d="m12 4 8 4.5-8 4.5-8-4.5L12 4Z" />
        </svg>
      ),
      onClick: () => setPage("mods"),
    },
    {
      id: "resourcepacks",
      title: "Add Resource Pack",
      subtitle: "Enhance your worlds",
      variant: "blue",
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H10l2 2h5.5A2.5 2.5 0 0 1 20 9.5v7A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5v-9Z" />
          <path d="M8 12h8" />
          <path d="M8 15h5" />
        </svg>
      ),
      onClick: () => setPage("resourcepacks"),
    },
    {
      id: "shaders",
      title: "Install Shader",
      subtitle: "Make it look stunning",
      variant: "purple",
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2Z" />
          <path d="M5 18h2" />
          <path d="M17 18h2" />
          <path d="M18 5h1.5" />
        </svg>
      ),
      onClick: () => setPage("shaders"),
    },
    {
      id: "modpacks",
      title: "Create Modpack",
      subtitle: "Share with friends",
      variant: "orange",
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 8l8-4 8 4-8 4-8-4Z" />
          <path d="M4 12l8 4 8-4" />
          <path d="M4 16l8 4 8-4" />
        </svg>
      ),
      onClick: () => setPage("modpacks"),
    },
  ];

  function isInstalled(id: string) {
    return selInst?.installedMods.some((m) => m.id === id) ?? false;
  }

  function handleInstall(item: any) {
    if (!selInst) {
      toast("Select an instance first", "warn");
      return;
    }

    if (isInstalled(item.id)) {
      updateInstance(selInst.id, { installedMods: selInst.installedMods.filter((m) => m.id !== item.id) });
      toast(`Removed ${item.name}`, "info");
    } else {
      updateInstance(selInst.id, {
        installedMods: [
          ...selInst.installedMods,
          {
            id: item.id,
            name: item.name,
            loader: item.loaders?.[0] ?? "fabric",
            iconUrl: item.iconUrl,
            desc: item.desc,
            ver: item.ver,
            author: item.author,
          },
        ],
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
        date: new Date().toISOString(),
      });
      toast(`Installed ${item.name}`, "success");
    }
  }

  async function launchInstance(inst: any) {
    try {
      toast(`Launching ${inst.name}…`, "info");
      const { invoke } = await import("@tauri-apps/api/core");
      console.log("🔑 [HomePage] Account type:", account?.type, "| Account:", account);
      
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
          
          // Если процесс завершился
          if (!isRunning) {
            clearInterval(monitorInterval);
            
            // Получаем финальное время и обновляем
            const playedMinutes = await invoke("end_play_session", { 
              instanceId: inst.id.toString() 
            }) as number;
            
            // Обновляем время закрытия и статус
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
              console.log(`✅ Game closed at ${closeTimeStr}. Played ${playedMinutes} minutes (total: ${currentPlayTime + playedMinutes})`);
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
      }, 5000); // Проверяем каждые 5 секунд
      
      // Очищаем через 8 часов (максимальная сессия)
      setTimeout(() => {
        clearInterval(monitorInterval);
        // Принудительно завершаем сессию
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

  return (
    <div className="page active home-page" id="pg-home">
      <section className="home-hero">
        <div className="home-hero__content">
          <div className="home-hero__tag">
            Minecraft Launcher
          </div>
          <h2>
            Manage your <span>Minecraft worlds</span>
          </h2>
          <p>
            Install mods, resource packs and shaders in seconds.
            Manage multiple instances with ease.
          </p>
          <div className="home-hero__actions">
            <button className="btn btn-primary" onClick={() => setPage("instances")} type="button">
              <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
                <line x1={12} y1={5} x2={12} y2={19} />
                <line x1={5} y1={12} x2={19} y2={12} />
              </svg>
              New Instance
            </button>
            <button className="btn btn-ghost" onClick={() => setPage("modpacks")} type="button">
              <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                <path d="M4 8.5 12 4l8 4.5V16l-8 4-8-4V8.5Z" />
                <path d="m12 4 8 4.5-8 4.5-8-4.5L12 4Z" />
              </svg>
              Browse Modpacks
            </button>
          </div>
        </div>

        <aside className="home-hero__quick-actions" aria-label="Quick Actions">
          <div className="home-quick-actions__header">Quick Actions</div>
          <div className="home-quick-actions__list">
            {quickActions.map((action) => (
              <button
                key={action.id}
                className={`home-quick-actions__item home-quick-actions__item--${action.variant}`}
                onClick={action.onClick}
                type="button"
              >
                <span className={`home-quick-actions__icon home-quick-actions__icon--${action.variant}`}>
                  {action.icon}
                </span>
                <span className="home-quick-actions__body">
                  <span className="home-quick-actions__title">{action.title}</span>
                  <span className="home-quick-actions__subtitle">{action.subtitle}</span>
                </span>
                <svg className="home-quick-actions__arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m9 6 6 6-6 6" />
                </svg>
              </button>
            ))}
          </div>
        </aside>
      </section>

      <div className="home-section-header">
        <h3>Recent Instances</h3>
        <button className="section-action" onClick={() => setPage("instances")} type="button">
          View all →
        </button>
      </div>

      <div className="instances-grid home-instances-grid">
        {recent.map((inst) => {
          const mc = inst.installedMods.filter((m) => !m.type || m.type === "mod").length;

          return (
            <div
              key={inst.id}
              className={`instance-card${inst.id === selectedInstId ? " selected" : ""}`}
              style={{ "--ic": `${inst.color}18` } as React.CSSProperties}
              onClick={() => setSelectedInstId(inst.id)}
            >
              <div className="inst-card-top">
                <div className="inst-icon" style={{ background: inst.iconBg }}>
                  {inst.iconUrl ? (
                    <img
                      src={inst.iconUrl}
                      alt={inst.name}
                      style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: 10 }}
                      onError={(e) => {
                        const target = e.currentTarget;
                        target.style.display = "none";
                        const fallback = document.createElement("div");
                        fallback.style.cssText = `
                          width: 100%;
                          height: 100%;
                          display: flex;
                          align-items: center;
                          justify-content: center;
                          color: ${inst.color};
                          font-weight: 700;
                          font-size: 18px;
                          border-radius: 10px;
                        `;
                        fallback.textContent = inst.name.charAt(0).toUpperCase();
                        target.parentElement?.appendChild(fallback);
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        width: "100%",
                        height: "100%",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        color: inst.color,
                        fontWeight: 700,
                        fontSize: 18,
                        borderRadius: 10,
                      }}
                    >
                      {inst.name.charAt(0).toUpperCase()}
                    </div>
                  )}
                </div>

                <div className="inst-card-info">
                  <div className="inst-card-head">
                    <div className="inst-name">{inst.name}</div>
                  </div>
                  <div className="inst-meta">
                    <span>{inst.version}</span>
                    <span>{inst.loader}</span>
                  </div>
                  <div className="inst-mods-count">{mc} mod{mc !== 1 ? "s" : ""} installed</div>
                  <div className="inst-status">
                    {inst.isPlaying ? (
                      <>Playing now (started: {inst.lastPlayed})</>
                    ) : (
                      <>Last played: {inst.lastPlayed}</>
                    )}
                  </div>
                </div>
              </div>

              <div className="inst-btns">
                <button
                  className="btn-xs play"
                  onClick={(e) => {
                    e.stopPropagation();
                    void launchInstance(inst);
                  }}
                  type="button"
                >
                  ▶ Play
                </button>
                <button
                  className="btn-xs edit"
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditInstId(inst.id, "home");
                    setPage("instance-edit");
                  }}
                  type="button"
                >
                  Edit
                </button>
                <button
                  className="btn-xs more"
                  aria-label={`More actions for ${inst.name}`}
                  onClick={(e) => openMoreMenu(e, inst)}
                  type="button"
                >
                  ⋯
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {moreMenu && (() => {
        const inst = instances.find((item) => item.id === moreMenu.id);
        if (!inst) return null;

        const isFavorite = favoriteIds.includes(inst.id);

        const items: InstanceMenuAction[] = [
          {
            label: "Play",
            hint: "Launch this instance",
            icon: (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 3.5v17l14-8.5-14-8.5Z" />
              </svg>
            ),
            onClick: () => {
              closeMoreMenu();
              void launchInstance(inst);
            },
          },
          {
            label: "Edit Instance",
            hint: "Change version, mods...",
            icon: (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5Z" />
              </svg>
            ),
            onClick: () => handleOpenEdit(inst),
          },
          {
            label: "Duplicate",
            hint: "Create a copy",
            icon: (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <rect x="9" y="9" width="11" height="11" rx="2" />
                <rect x="4" y="4" width="11" height="11" rx="2" />
              </svg>
            ),
            onClick: () => handleDuplicateInstance(inst),
          },
          {
            label: "Open Folder",
            hint: "Open the instance folder",
            icon: (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H10l2 2h6.5A2.5 2.5 0 0 1 21 9.5v7A2.5 2.5 0 0 1 18.5 19h-13A2.5 2.5 0 0 1 3 16.5v-9Z" />
              </svg>
            ),
            onClick: () => void handleOpenInstanceFolder(inst),
          },
          {
            label: "Backup",
            hint: "Create a backup",
            icon: (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <path d="M7 18a4 4 0 0 1 .8-7.92A5 5 0 0 1 17.5 8a4 4 0 0 1 .5 8h-2" />
                <path d="M12 12v8" />
                <path d="m8.5 15.5 3.5-3.5 3.5 3.5" />
              </svg>
            ),
            onClick: () => void handleCreateBackup(inst),
          },
          {
            label: "Add to Favorites",
            hint: "Add to favorites",
            icon: (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <path d="m12 17.3-6.18 3.25L7 13.62 2 9.24l6.91-1L12 2.5l3.09 5.74 6.91 1-5 4.38 1.18 6.93L12 17.3Z" />
              </svg>
            ),
            onClick: () => handleToggleFavoriteInstance(inst),
          },
          {
            label: "Share",
            hint: "Share with others",
            icon: (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 12v.01" />
                <path d="M15 6l5 5-5 5" />
                <path d="M20 11H9a5 5 0 0 0-5 5v2" />
              </svg>
            ),
            separatorBefore: true,
            onClick: () => void handleShareInstance(inst),
          },
          {
            label: "Delete",
            hint: "Remove this instance",
            icon: (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 6h18" />
                <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
                <path d="M6 6l1 14a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-14" />
                <path d="M10 11v6" />
                <path d="M14 11v6" />
              </svg>
            ),
            danger: true,
            separatorBefore: true,
            onClick: () => handleDeleteInstance(inst),
          },
        ];

        return (
          <div
            ref={moreMenuRef}
            className={`home-instance-menu${moreMenuClosing ? " home-instance-menu--closing" : ""}${moreMenu.placement === "up" ? " home-instance-menu--top" : ""}`}
            style={{
              position: "fixed",
              top: moreMenu.top,
              left: moreMenu.left,
              width: MORE_MENU_WIDTH,
              zIndex: moreMenu.placement === "up" ? 3000 : 1000,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {items.map((item) => (
              <React.Fragment key={item.label}>
                {item.separatorBefore && <div className="home-instance-menu__divider" />}
                <button
                  type="button"
                  className={`home-instance-menu__item${item.danger ? " home-instance-menu__item--danger" : ""}${item.label === "Play" ? " home-instance-menu__item--play" : ""}${item.label === "Add to Favorites" && isFavorite ? " home-instance-menu__item--active" : ""}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    item.onClick();
                  }}
                >
                  <span className={`home-instance-menu__icon${item.danger ? " home-instance-menu__icon--danger" : ""}${item.label === "Play" ? " home-instance-menu__icon--play" : ""}`}>
                    {item.icon}
                  </span>
                  <span className="home-instance-menu__content">
                    <span className="home-instance-menu__label">{item.label}</span>
                    <span className="home-instance-menu__hint">{item.hint}</span>
                  </span>
                </button>
              </React.Fragment>
            ))}
          </div>
        );
      })()}
      <div className="home-section-header">
        <h3>Minecraft News</h3>
        <button
          className="section-action"
          onClick={async () => {
            try {
              const { open } = await import("@tauri-apps/plugin-shell");
              await open("https://minecraft.net/en-us/articles");
            } catch (err) {
              console.error("Failed to open minecraft.net:", err);
              window.open("https://minecraft.net/en-us/articles", "_blank");
            }
          }}
          type="button"
        >
          View all →
        </button>
      </div>

      <div className="home-news-grid" id="news-scroll">
        {newsLoading ? (
          <NewsSkeletons />
        ) : news.length > 0 ? (
          news.map((item) => <NewsCard key={item.id} item={item} />)
        ) : (
          <div className="home-empty-state">
            {newsError
              ? "Failed to load news. Check your internet connection."
              : "No news available right now."}
          </div>
        )}
      </div>
    </div>
  );
}

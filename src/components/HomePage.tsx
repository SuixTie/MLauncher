import React, { useCallback, useEffect, useRef, useState } from "react";
import { Instance, useStore } from "../store";
import { useLaunchGame } from "../hooks/useLaunchGame";
import { fetchMinecraftNews } from "../types/news";

/* Cover art shipped with the launcher; picked per instance so it stays stable. */
const COVERS = [
  "/covers/mesa.jpg",
  "/covers/ice.jpg",
  "/covers/j7.jpg",
  "/covers/j5.jpg",
  "/covers/j6.jpg",
  "/covers/j2.jpg",
];

function coverFor(inst: Instance) {
  return COVERS[Math.abs(inst.id) % COVERS.length];
}

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function playTimeLabel(minutes?: number) {
  if (!minutes || minutes <= 0) return null;
  if (minutes < 60) return `${minutes} min played`;
  return `${Math.round(minutes / 60)} h played`;
}

/* ── News ──────────────────────────────────────────────────────── */

interface NewsEntry {
  id: string;
  category: string;
  title: string;
  date: string;
  image: string;
  url: string;
}

const NEWS_COUNT = 6;

function useMinecraftNews() {
  const [news, setNews] = useState<NewsEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const articles = await fetchMinecraftNews();
        if (cancelled) return;
        setNews(articles.slice(0, NEWS_COUNT).map((article, index) => ({
          id: `${article.url}-${index}`,
          category: article.category ?? "",
          title: article.title,
          date: article.date ?? "",
          image: article.image_url ?? "",
          url: article.url,
        })));
      } catch (err) {
        if (cancelled || (err as Error).name === "AbortError") return;
        console.error("Failed to load news:", err);
        setFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  return { news, loading, failed };
}

async function openExternal(url: string) {
  try {
    const { open } = await import("@tauri-apps/plugin-shell");
    await open(url);
  } catch (err) {
    console.error("Failed to open link:", err);
    window.open(url, "_blank");
  }
}

/* ── Instance row menu ─────────────────────────────────────────── */

interface MenuItem {
  label: string;
  hint?: string;
  danger?: boolean;
  separatorBefore?: boolean;
  onClick: () => void;
}

interface MenuState {
  instId: number;
  top: number;
  left: number;
}

const MENU_WIDTH = 184;

export default function HomePage() {
  const {
    instances,
    selectedInstId,
    setSelectedInstId,
    setPage,
    setEditInstId,
    addInstance,
    addBackup,
    deleteInstance,
    toast,
    gameDir,
  } = useStore();

  const { launch, cancel, launchingId, isLaunching } = useLaunchGame();
  const { news, loading: newsLoading, failed: newsFailed } = useMinecraftNews();

  const [menu, setMenu] = useState<MenuState | null>(null);
  const [favorites, setFavorites] = useState<number[]>(() => {
    try {
      const value = JSON.parse(localStorage.getItem("mlauncher-instance-favorites") ?? "[]");
      return Array.isArray(value) ? value.filter((id): id is number => typeof id === "number") : [];
    } catch { return []; }
  });
  const menuRef = useRef<HTMLDivElement | null>(null);

  const heroInst = instances.find((i) => i.id === selectedInstId) ?? instances[0] ?? null;
  const rows = instances.slice(0, 5);

  const closeMenu = useCallback(() => setMenu(null), []);

  useEffect(() => {
    if (!menu) return;
    const onDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) closeMenu();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeMenu();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", closeMenu);
    document.addEventListener("scroll", closeMenu, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", closeMenu);
      document.removeEventListener("scroll", closeMenu, true);
    };
  }, [menu, closeMenu]);

  function openMenu(event: React.MouseEvent<HTMLElement>, instId: number) {
    event.stopPropagation();
    if (menu?.instId === instId) {
      closeMenu();
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const top = Math.min(rect.bottom + 4, window.innerHeight - 300);
    const left = Math.max(8, Math.min(rect.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8));
    setMenu({ instId, top: Math.max(8, top), left });
  }

  function editInstance(inst: Instance) {
    setSelectedInstId(inst.id);
    setEditInstId(inst.id, "home");
    setPage("instance-edit");
    closeMenu();
  }

  function duplicateInstance(inst: Instance) {
    let name = `${inst.name} Copy`;
    let n = 2;
    while (instances.some((i) => i.name === name)) name = `${inst.name} Copy ${n++}`;
    const id = Date.now();
    addInstance({
      ...inst,
      id,
      name,
      lastPlayed: "Never",
      isPlaying: false,
      tags: [...inst.tags],
      installedMods: inst.installedMods.map((mod) => ({ ...mod })),
    });
    setSelectedInstId(id);
    toast(`Created copy of ${inst.name}`, "success");
    closeMenu();
  }

  async function openFolder(inst: Instance) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("open_instance_folder", {
        instanceId: inst.id.toString(),
        instanceName: inst.name,
        buildPath: inst.buildPath || gameDir || null,
      });
    } catch (err) {
      console.error("Failed to open instance folder:", err);
      toast("Failed to open folder", "error");
    } finally {
      closeMenu();
    }
  }

  function createBackup(inst: Instance) {
    addBackup({
      id: Date.now(),
      instId: inst.id,
      instName: inst.name,
      instIcon: inst.icon,
      instColor: inst.color,
      date: new Date().toISOString(),
      label: `Manual backup • ${new Date().toLocaleString()}`,
      snapshot: {
        ...inst,
        tags: [...inst.tags],
        installedMods: inst.installedMods.map((mod) => ({ ...mod })),
      },
    });
    toast(`Backup created for ${inst.name}`, "success");
    closeMenu();
  }

  async function shareInstance(inst: Instance) {
    const text = [
      `Minecraft instance: ${inst.name}`,
      `Version: ${inst.version}`,
      `Loader: ${inst.loader}`,
      `RAM: ${inst.ram} MB`,
      `Mods: ${inst.installedMods.length}`,
    ].join("\n");
    try {
      if (navigator.share) await navigator.share({ title: inst.name, text });
      else if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
      else window.prompt("Copy instance details", text);
      toast(`Share data ready for ${inst.name}`, "success");
    } catch (err) {
      console.error("Failed to share instance:", err);
    } finally {
      closeMenu();
    }
  }

  function toggleFavorite(inst: Instance) {
    const isFavorite = favorites.includes(inst.id);
    const next = isFavorite ? favorites.filter((id) => id !== inst.id) : [...favorites, inst.id];
    setFavorites(next);
    try { localStorage.setItem("mlauncher-instance-favorites", JSON.stringify(next)); } catch { /* storage may be unavailable */ }
    toast(isFavorite ? `Removed ${inst.name} from favorites` : `Added ${inst.name} to favorites`, "success");
    closeMenu();
  }

  function removeInstance(inst: Instance) {
    const confirmed = window.confirm(
      `Удалить сборку "${inst.name}" из лаунчера?\n\nФайлы на диске останутся на месте.`
    );
    if (!confirmed) return;
    deleteInstance(inst.id);
    toast(`Deleted ${inst.name} from launcher`, "info");
    closeMenu();
  }

  function menuItems(inst: Instance): MenuItem[] {
    const running = launchingId === inst.id;
    return [
      { label: running ? "Cancel launch" : "Play", onClick: () => { closeMenu(); running ? void cancel() : void launch(inst); } },
      { label: "Edit", onClick: () => editInstance(inst) },
      { label: "Duplicate", onClick: () => duplicateInstance(inst) },
      { label: "Open folder", onClick: () => void openFolder(inst) },
      { label: "Back up", onClick: () => createBackup(inst) },
      {
        label: favorites.includes(inst.id) ? "Remove favourite" : "Add to favourites",
        onClick: () => toggleFavorite(inst),
      },
      { label: "Share", separatorBefore: true, onClick: () => void shareInstance(inst) },
      { label: "Delete", danger: true, separatorBefore: true, onClick: () => removeInstance(inst) },
    ];
  }

  /* Hero ---------------------------------------------------------- */

  const heroLaunched = heroInst ? launchingId === heroInst.id : false;

  const heroMeta = heroInst
    ? [
        `${heroInst.loader} ${heroInst.version}`,
        plural(heroInst.installedMods.filter((m) => !m.type || m.type === "mod").length, "mod"),
        `${Math.round(heroInst.ram / 1024)} GB RAM`,
        playTimeLabel(heroInst.playTime),
      ]
        .filter(Boolean)
        .join("  ·  ")
    : "";

  return (
    <div className="home-page">
      {heroInst ? (
        <section className="hero" aria-label="Continue playing">
          <img className="hero__cover" src={coverFor(heroInst)} alt="" />
          <div className="hero__body">
            <p className={`hero__eyebrow${heroInst.isPlaying || heroLaunched ? " hero__eyebrow--live" : ""}`}>
              {heroInst.isPlaying || heroLaunched
                ? "Running"
                : heroInst.lastPlayed && heroInst.lastPlayed !== "Never"
                  ? `Last played ${heroInst.lastPlayed}`
                  : "Never played"}
            </p>
            <h1 className="hero__title">{heroInst.name}</h1>
            <p className="hero__meta">{heroMeta}</p>
            <div className="hero__actions">
              <button
                type="button"
                className={`btn btn-play${heroLaunched ? " is-running" : ""}`}
                onClick={() => (heroLaunched ? void cancel() : void launch(heroInst))}
                disabled={isLaunching && !heroLaunched}
              >
                {heroLaunched ? "Cancel" : "Play"}
              </button>
              <button type="button" className="btn btn-glass" onClick={() => editInstance(heroInst)}>
                Edit
              </button>
            </div>
          </div>
        </section>
      ) : (
        <section className="hero-empty">
          <h1>No instances yet</h1>
          <p>Create an instance to start playing. Every instance keeps its own version, mods and settings.</p>
          <button type="button" className="btn btn-primary" onClick={() => setPage("instances")}>
            Go to instances
          </button>
        </section>
      )}

      <section className="home-section" aria-labelledby="home-instances-heading">
        <div className="home-section__head">
          <h2 id="home-instances-heading">Instances</h2>
          <div className="home-section__tools">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPage("instances")}>
              New instance
            </button>
            {instances.length > rows.length && (
              <button type="button" className="home-link" onClick={() => setPage("instances")}>
                All instances
              </button>
            )}
          </div>
        </div>

        <ul className="home-instances">
          {rows.map((inst) => {
            const running = launchingId === inst.id;
            const mods = inst.installedMods.filter((m) => !m.type || m.type === "mod").length;
            const iconUrl = inst.iconUrl || inst.mediaIconUrl;

            return (
              <li
                key={inst.id}
                className={`home-instance${inst.id === heroInst?.id ? " is-selected" : ""}`}
                onClick={() => setSelectedInstId(inst.id)}
              >
                <span className="home-instance__icon" style={{ background: inst.iconBg }}>
                  {iconUrl ? (
                    <img src={iconUrl} alt="" />
                  ) : (
                    <span style={{ color: inst.color }}>{inst.icon || inst.name.charAt(0)}</span>
                  )}
                </span>

                <span style={{ minWidth: 0 }}>
                  <div className="home-instance__name">{inst.name}</div>
                  <div className="home-instance__sub">
                    {inst.loader} {inst.version}
                  </div>
                </span>

                <span className="home-instance__cell home-instance__cell--mods">{plural(mods, "mod")}</span>

                <span
                  className={`home-instance__cell home-instance__cell--played ${
                    inst.isPlaying || running ? "home-instance__cell--live" : "home-instance__cell--muted"
                  }`}
                >
                  {inst.isPlaying || running ? "Running" : inst.lastPlayed}
                </span>

                <button
                  type="button"
                  className={`btn btn-row-play${running ? " is-running" : ""}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    running ? void cancel() : void launch(inst);
                  }}
                  disabled={isLaunching && !running}
                >
                  {running ? "Cancel" : inst.isPlaying ? "Stop" : "Play"}
                </button>

                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`More actions for ${inst.name}`}
                  aria-haspopup="menu"
                  aria-expanded={menu?.instId === inst.id}
                  onClick={(e) => openMenu(e, inst.id)}
                >
                  <svg viewBox="0 0 16 16" fill="currentColor" stroke="none">
                    <circle cx="3.5" cy="8" r="1" />
                    <circle cx="8" cy="8" r="1" />
                    <circle cx="12.5" cy="8" r="1" />
                  </svg>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="home-section" aria-labelledby="home-browse-heading">
        <div className="home-section__head">
          <h2 id="home-browse-heading">Browse Modrinth</h2>
        </div>
        <div className="home-browse">
          <button type="button" className="home-browse__item" onClick={() => setPage("mods")}>
            <span>Mods</span>
            <small>Fabric, Forge, NeoForge, Quilt</small>
          </button>
          <button type="button" className="home-browse__item" onClick={() => setPage("resourcepacks")}>
            <span>Resource packs</span>
            <small>Textures and sounds</small>
          </button>
          <button type="button" className="home-browse__item" onClick={() => setPage("shaders")}>
            <span>Shaders</span>
            <small>Iris and OptiFine</small>
          </button>
          <button type="button" className="home-browse__item" onClick={() => setPage("modpacks")}>
            <span>Modpacks</span>
            <small>Ready-made instances</small>
          </button>
        </div>
      </section>

      <section className="home-section" aria-labelledby="home-news-heading">
        <div className="home-section__head">
          <h2 id="home-news-heading">News</h2>
          <button
            type="button"
            className="home-link"
            onClick={() => void openExternal("https://www.minecraft.net/en-us/articles")}
          >
            minecraft.net
          </button>
        </div>

        <div className="home-news">
          {newsLoading
            ? Array.from({ length: NEWS_COUNT }).map((_, i) => (
                <div key={i} className="home-news__item home-news__item--skeleton" aria-hidden="true">
                  <div className="home-news__thumb home-skeleton-block skeleton" />
                  <div className="skeleton" style={{ height: 11, width: "40%" }} />
                  <div className="skeleton" style={{ height: 13, width: "88%" }} />
                </div>
              ))
            : news.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="home-news__item"
                  onClick={() => void openExternal(item.url)}
                >
                  <div className="home-news__thumb">
                    <span className="home-news__fallback" aria-hidden="true">⛏</span>
                    {item.image && (
                      <img
                        src={item.image}
                        alt=""
                        loading="lazy"
                        onError={(e) => { e.currentTarget.hidden = true; }}
                      />
                    )}
                  </div>
                  <div>
                    <div className="home-news__meta">
                      {[item.category, item.date].filter(Boolean).join(" · ")}
                    </div>
                    <div className="home-news__title">{item.title}</div>
                  </div>
                </button>
              ))}

          {!newsLoading && news.length === 0 && (
            <p className="home-news__empty">
              {newsFailed ? "Couldn’t load news. Check your connection." : "No news available right now."}
            </p>
          )}
        </div>
      </section>

      {menu &&
        (() => {
          const inst = instances.find((i) => i.id === menu.instId);
          if (!inst) return null;
          const items = menuItems(inst);

          return (
            <div
              ref={menuRef}
              className="home-menu"
              role="menu"
              style={{ top: menu.top, left: menu.left, width: MENU_WIDTH }}
              onClick={(e) => e.stopPropagation()}
            >
              {items.map((item) => (
                <React.Fragment key={item.label}>
                  {item.separatorBefore && <div className="home-menu__sep" />}
                  <button
                    type="button"
                    role="menuitem"
                    className={`home-menu__item${item.danger ? " home-menu__item--danger" : ""}`}
                    onClick={item.onClick}
                  >
                    <span>{item.label}</span>
                  </button>
                </React.Fragment>
              ))}
            </div>
          );
        })()}
    </div>
  );
}

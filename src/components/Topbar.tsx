import React from "react";
import { useStore } from "../store";

const PAGE_TITLES: Record<string, string> = {
  home: "Home", instances: "Instances", mods: "Mods",
  resourcepacks: "Resource Packs", shaders: "Shaders", modpacks: "Modpacks",
  updates: "Updates", history: "Install History", discover: "Discover",
  featured: "Featured", settings: "Settings", "instance-edit": "Instance Settings",
  "mod-detail": "Mod Details", profile: "Profile",
};

function GridIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
      <rect x="3" y="3" width="7" height="7" rx="1.4" />
      <rect x="14" y="3" width="7" height="7" rx="1.4" />
      <rect x="3" y="14" width="7" height="7" rx="1.4" />
      <rect x="14" y="14" width="7" height="7" rx="1.4" />
    </svg>
  );
}

function ListIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <line x1={5} y1={6} x2={19} y2={6} />
      <line x1={5} y1={12} x2={19} y2={12} />
      <line x1={5} y1={18} x2={19} y2={18} />
    </svg>
  );
}

export default function Topbar() {
  const {
    currentPage,
    setSpotlightOpen,
    instances,
    selectedInstId,
    filterOpen,
    setFilterOpen,
    setPage,
    setEditInstId,
    addInstance,
    toast,
    gameDir,
    instancesViewMode,
    setInstancesViewMode,
    defaultLoader,
  } = useStore();

  const selInst = instances.find((i) => i.id === selectedInstId);
  
  // Определяем цвет и название на основе выбранного инстанса
  // Если инстанс не выбран, используем defaultLoader
  const loaderConfig: Record<string, { color: string; icon: string }> = {
    Fabric: { color: "#8b5cf6", icon: "🧵" },
    Forge: { color: "#f16c37", icon: "🔨" },
    NeoForge: { color: "#f16c37", icon: "🆕" },
    Quilt: { color: "#4f8ef7", icon: "🪡" },
    Vanilla: { color: "#1bd96a", icon: "⬜" },
  };
  
  // Если есть выбранный инстанс - используем его данные
  // Иначе используем defaultLoader
  const displayName = selInst ? selInst.name : defaultLoader;
  const buttonColor = selInst ? selInst.color : (loaderConfig[defaultLoader]?.color || "#1bd96a");
  const instanceIcon = selInst ? selInst.icon : (loaderConfig[defaultLoader]?.icon || "🎮");
  const instanceLoader = selInst ? selInst.loader : defaultLoader;

  function handleInstancePillClick() {
    if (currentPage === "instances") {
      // Если уже на странице instances, открываем настройки выбранного инстанса
      if (selInst) {
        setEditInstId(selInst.id, currentPage);
        setPage("instance-edit");
      }
    } else {
      // Если на другой странице, переходим на instances
      setPage("instances");
    }
  }

  function handleNewInstance() {
    const id = Date.now();
    const config = loaderConfig[instanceLoader] || loaderConfig.Fabric;
    addInstance({
      id,
      name: `New Instance ${instances.length + 1}`,
      icon: config.icon,
      iconBg: `${config.color}18`,
      color: config.color,
      version: "1.21.4",
      loader: instanceLoader,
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
    setEditInstId(id, currentPage);
    setPage("instance-edit");
    toast("New instance created!", "success");
  }

  const showCreate = currentPage === "instances";
  const showNew = ["home", "instances", "mods", "resourcepacks", "shaders", "modpacks"].includes(currentPage);
  const showFilter = ["mods", "resourcepacks", "shaders", "modpacks", "instance-edit"].includes(currentPage);
  const showActiveInst = Boolean(selInst && currentPage !== "instances");

  return (
    <div className="topbar">
      <div className="page-title">{PAGE_TITLES[currentPage] ?? currentPage}</div>
      <div className="topbar-spacer" />

      {showActiveInst && selInst && (
        <div
          className="active-inst-pill has-inst"
          onClick={() => setPage("instances")}
          style={{ cursor: "pointer" }}
        >
          <div className="active-inst-pill-dot" style={{ background: selInst.color }} />
          {selInst.name}
        </div>
      )}

      {showCreate && selInst && (
        <div 
          className="active-inst-pill has-inst" 
          onClick={handleInstancePillClick}
          style={{ cursor: "pointer" }}
        >
          <div className="active-inst-pill-dot" style={{ background: buttonColor }} />
          {displayName}
        </div>
      )}

      <div
        className="search-box"
        style={{ cursor: "pointer" }}
        onClick={() => setSpotlightOpen(true)}
      >
        <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
          <circle cx={11} cy={11} r={8} />
          <path d="m21 21-4.35-4.35" />
        </svg>
        <input
          readOnly
          placeholder={currentPage === "instances" ? "Search instances…" : "Search…"}
          style={{ cursor: "pointer", pointerEvents: "none" }}
        />
        <kbd
          style={{
            fontSize: 10,
            color: "var(--text-muted)",
            background: "var(--bg-overlay)",
            border: "1px solid var(--border)",
            borderRadius: 4,
            padding: "1px 5px",
            fontFamily: "'JetBrains Mono',monospace",
            whiteSpace: "nowrap",
            flexShrink: 0,
          }}
        >
          Ctrl K
        </kbd>
      </div>

      {showNew && (
        <button className="btn btn-primary" onClick={handleNewInstance} type="button">
          <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
            <line x1={12} y1={5} x2={12} y2={19} />
            <line x1={5} y1={12} x2={19} y2={12} />
          </svg>
          New Instance
        </button>
      )}

      {currentPage === "instances" && (
        <div className="topbar-view-toggle" aria-label="Instance view mode">
          <button
            type="button"
            className={`topbar-view-btn${instancesViewMode === "grid" ? " active" : ""}`}
            aria-pressed={instancesViewMode === "grid"}
            onClick={() => setInstancesViewMode("grid")}
            title="Grid view"
          >
            <GridIcon />
          </button>
          <button
            type="button"
            className={`topbar-view-btn${instancesViewMode === "list" ? " active" : ""}`}
            aria-pressed={instancesViewMode === "list"}
            onClick={() => setInstancesViewMode("list")}
            title="List view"
          >
            <ListIcon />
          </button>
        </div>
      )}

      {showFilter && (
        <button className="btn btn-ghost" onClick={() => setFilterOpen(!filterOpen)} type="button">
          <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
            <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
          </svg>
          Filter
        </button>
      )}
    </div>
  );
}

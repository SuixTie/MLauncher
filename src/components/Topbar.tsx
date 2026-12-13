import React from "react";
import { useStore } from "../store";

const PAGE_TITLES: Record<string, string> = {
  home: "Home", instances: "Instances", mods: "Mods",
  resourcepacks: "Resource packs", shaders: "Shaders", modpacks: "Modpacks",
  updates: "Updates", history: "History", discover: "Discover",
  featured: "Featured", settings: "Settings", "instance-edit": "Instance settings",
  "mod-detail": "Project", profile: "Profile",
};

const GridIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6}>
    <rect x="3.5" y="3.5" width="7" height="7" rx="1.2" />
    <rect x="13.5" y="3.5" width="7" height="7" rx="1.2" />
    <rect x="3.5" y="13.5" width="7" height="7" rx="1.2" />
    <rect x="13.5" y="13.5" width="7" height="7" rx="1.2" />
  </svg>
);

const ListIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round">
    <path d="M4 6h16M4 12h16M4 18h16" />
  </svg>
);

export default function Topbar() {
  const {
    currentPage,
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

  const loaderConfig: Record<string, { color: string; icon: string }> = {
    Fabric: { color: "#8b5cf6", icon: "F" },
    Forge: { color: "#f16c37", icon: "F" },
    NeoForge: { color: "#f16c37", icon: "N" },
    Quilt: { color: "#4f8ef7", icon: "Q" },
    Vanilla: { color: "#4f9a52", icon: "V" },
  };

  function handleNewInstance() {
    const id = Date.now();
    const loader = selInst ? selInst.loader : defaultLoader;
    const config = loaderConfig[loader] || loaderConfig.Fabric;
    addInstance({
      id,
      name: `Instance ${instances.length + 1}`,
      icon: config.icon,
      iconBg: `${config.color}18`,
      color: config.color,
      version: selInst ? selInst.version : "1.21.4",
      loader,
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
    toast("Instance created", "success");
  }

  const showNew = ["instances", "mods", "resourcepacks", "shaders", "modpacks"].includes(currentPage);
  const showFilter = ["mods", "resourcepacks", "shaders", "modpacks", "instance-edit"].includes(currentPage);
  const showContext = Boolean(selInst) && ["mods", "resourcepacks", "shaders", "modpacks"].includes(currentPage);

  return (
    <div className="topbar">
      <div className="page-title">{PAGE_TITLES[currentPage] ?? currentPage}</div>

      <div className="topbar-spacer" />

      {showContext && selInst && (
        <div className="topbar-context" title="Content is installed into this instance">
          <span>Installing into</span>
          <strong>{selInst.name}</strong>
        </div>
      )}

      {currentPage === "instances" && (
        <div className="topbar-view-toggle" aria-label="Instance view mode">
          <button
            type="button"
            className={`topbar-view-btn${instancesViewMode === "list" ? " active" : ""}`}
            aria-pressed={instancesViewMode === "list"}
            onClick={() => setInstancesViewMode("list")}
            title="List view"
          >
            <ListIcon />
          </button>
          <button
            type="button"
            className={`topbar-view-btn${instancesViewMode === "grid" ? " active" : ""}`}
            aria-pressed={instancesViewMode === "grid"}
            onClick={() => setInstancesViewMode("grid")}
            title="Grid view"
          >
            <GridIcon />
          </button>
        </div>
      )}

      {showFilter && (
        <button className="btn btn-ghost" onClick={() => setFilterOpen(!filterOpen)} type="button">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round">
            <path d="M4 6h16M7 12h10M10 18h4" />
          </svg>
          Filters
        </button>
      )}

      {showNew && (
        <button className="btn btn-ghost" onClick={handleNewInstance} type="button">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round">
            <path d="M12 5v14M5 12h14" />
          </svg>
          New instance
        </button>
      )}
    </div>
  );
}

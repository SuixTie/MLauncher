import React, { useEffect } from "react";
import { useStore, mrSearch } from "./store";
import { useModSync } from "./hooks/useModSync";

import Titlebar from "./components/Titlebar";
import Sidebar from "./components/Sidebar";
import Topbar from "./components/Topbar";
import Bottombar from "./components/Bottombar";
import InstanceActionBar from "./components/InstanceActionBar";
import Spotlight from "./components/Spotlight";
import FilterPanel from "./components/FilterPanel";
import { ToastContainer } from "./components/UI";

import HomePage from "./components/HomePage";
import InstancesPage from "./components/InstancesPage";
import ModsPage from "./components/ModsPage";
import ResourcePacksPage from "./components/ResourcePacksPage";
import ShadersPage from "./components/ShadersPage";
import ModpacksPage from "./components/ModpacksPage";
import InstanceEditPage from "./components/InstanceEditPage";
import ModDetailPage from "./components/ModDetailPage";
import { UpdatesPage, HistoryPage, DiscoverPage, FeaturedPage, SettingsPage, ProfilePage } from "./components/OtherPages";

function App() {
  const { currentPage, filterOpen, setFilterOpen, filterState, setFilterState, perPage, instances, selectedInstId } = useStore();
  
  // Глобальная синхронизация модов (работает независимо от открытой страницы)
  useModSync();

  // Автоматически применяем версию и loader выбранной сборки в фильтры
  useEffect(() => {
    const inst = instances.find(i => i.id === selectedInstId);
    if (!inst) return;
    const loader = inst.loader?.toLowerCase();
    const loaders = loader && loader !== "vanilla" ? [loader] : [];
    setFilterState({
      ...useStore.getState().filterState,
      versions: [inst.version],
      loaders,
    });
  }, [selectedInstId]);

  // Apply saved accent colour on mount
  useEffect(() => {
    const accent = useStore.getState().accentColor;
    document.documentElement.style.setProperty("--accent", accent);
  }, []);

  // F11 fullscreen toggle (using maximize for smooth animation)
  useEffect(() => {
    const handleKeyDown = async (e: KeyboardEvent) => {
      if (e.key !== "F11") return;

      e.preventDefault();

      try {
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        const appWindow = getCurrentWindow();
        const isMaximized = await appWindow.isMaximized();

        if (isMaximized) {
          await appWindow.unmaximize();
        } else {
          await appWindow.maximize();
        }
      } catch (err) {
        console.error("Failed to toggle fullscreen:", err);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Background prefetch on startup (after 1s)
  useEffect(() => {
    const timer = setTimeout(() => {
      const pp = useStore.getState().perPage;
      const base = { query: "", facets: [], sort: "downloads" };
      void mrSearch("mod", base.query, base.facets, pp.mods as number, 0, base.sort).catch(() => {});
      setTimeout(() => mrSearch("resourcepack", base.query, base.facets, pp.rp as number, 0, base.sort).catch(() => {}), 300);
      setTimeout(() => mrSearch("shader", base.query, base.facets, pp.shaders as number, 0, base.sort).catch(() => {}), 600);
      setTimeout(() => mrSearch("modpack", base.query, base.facets, pp.modpacks as number, 0, base.sort).catch(() => {}), 900);
    }, 1000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <>
      <Titlebar />
      <div className="app">
        <Sidebar />
        <div className="main">
          <Topbar />
          <div style={{ flex: 1, minHeight: 0, position: "relative", display: "flex", flexDirection: "column", overflow: "hidden" }}>
            {currentPage === "home" && <div style={{ flex: 1, overflowY: "auto", flexDirection: "column", paddingBottom: 100, display: "flex" }}><HomePage /></div>}
            {currentPage === "instances" && <div style={{ flex: 1, minHeight: 0, flexDirection: "column", overflow: "hidden", paddingBottom: 100, display: "flex" }}><InstancesPage /></div>}
            <div style={{ display: currentPage === "mods" ? "flex" : "none", flex: 1, overflowY: "auto", flexDirection: "column", paddingBottom: 100 }}><ModsPage /></div>
            <div style={{ display: currentPage === "resourcepacks" ? "flex" : "none", flex: 1, overflowY: "auto", flexDirection: "column", paddingBottom: 100 }}><ResourcePacksPage /></div>
            <div style={{ display: currentPage === "shaders" ? "flex" : "none", flex: 1, overflowY: "auto", flexDirection: "column", paddingBottom: 100 }}><ShadersPage /></div>
            <div style={{ display: currentPage === "modpacks" ? "flex" : "none", flex: 1, overflowY: "auto", flexDirection: "column", paddingBottom: 100 }}><ModpacksPage /></div>
            {currentPage === "updates" && <UpdatesPage />}
            {currentPage === "history" && <HistoryPage />}
            {currentPage === "discover" && <DiscoverPage />}
            {currentPage === "featured" && <FeaturedPage />}
            {currentPage === "settings" && <SettingsPage />}
            {currentPage === "profile" && <ProfilePage />}
            {currentPage === "instance-edit" && <InstanceEditPage />}
            {currentPage === "mod-detail" && <div style={{ flex: 1, overflowY: "auto", flexDirection: "column", paddingBottom: 100, display: "flex" }}><ModDetailPage /></div>}
          </div>
          
          <InstanceActionBar />
          <Bottombar />
        </div>
      </div>

      {/* Global overlays */}
      <Spotlight />
      <FilterPanel
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        state={filterState}
        onChange={setFilterState}
        type={currentPage === "resourcepacks" ? "rp" : currentPage === "shaders" ? "shader" : currentPage === "modpacks" ? "modpack" : "mod"}
      />
      <ToastContainer />
    </>
  );
}

export default App;

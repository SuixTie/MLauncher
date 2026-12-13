import React, { useEffect } from "react";
import { useStore, mrSearch } from "./store";
import { useModSync } from "./hooks/useModSync";

import Titlebar from "./components/Titlebar";
import Sidebar from "./components/Sidebar";
import Topbar from "./components/Topbar";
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

  const browsePage = (id: string) => (currentPage === id ? "flex" : "none");

  return (
    <>
      <Titlebar />
      <div className="app">
        <Sidebar />
        <div className="main">
          <Topbar />
          <div className="page-content">
            {currentPage === "home" && <div className="page-scroll"><HomePage /></div>}
            {currentPage === "instances" && <InstancesPage />}
            <div className="page-scroll" style={{ display: browsePage("mods") }}><ModsPage /></div>
            <div className="page-scroll" style={{ display: browsePage("resourcepacks") }}><ResourcePacksPage /></div>
            <div className="page-scroll" style={{ display: browsePage("shaders") }}><ShadersPage /></div>
            <div className="page-scroll" style={{ display: browsePage("modpacks") }}><ModpacksPage /></div>
            {currentPage === "updates" && <div className="page-scroll"><UpdatesPage /></div>}
            {currentPage === "history" && <div className="page-scroll"><HistoryPage /></div>}
            {currentPage === "discover" && <div className="page-scroll"><DiscoverPage /></div>}
            {currentPage === "featured" && <div className="page-scroll"><FeaturedPage /></div>}
            {currentPage === "settings" && <div className="page-scroll"><SettingsPage /></div>}
            {currentPage === "profile" && <div className="page-scroll"><ProfilePage /></div>}
            {currentPage === "instance-edit" && <div className="page-scroll"><InstanceEditPage /></div>}
            {currentPage === "mod-detail" && <div className="page-scroll"><ModDetailPage /></div>}
          </div>

          <InstanceActionBar />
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

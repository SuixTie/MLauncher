import React, { useState } from "react";
import { useStore } from "../store";
import ActivityPanel from "./ActivityPanel";
import JavaConfigModal from "./JavaConfigModal";

async function getSafeWindow() {
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    return getCurrentWindow();
  } catch (error) {
    console.error("Window API unavailable:", error);
    return null;
  }
}

export default function Titlebar() {
  const { toast, activities, addActivity, titlebarLayout, titlebarControlsStyle } = useStore();
  
  const [activityOpen, setActivityOpen] = useState(false);
  const [javaConfigOpen, setJavaConfigOpen] = useState(false);
  const [javaVersion, setJavaVersion] = useState("21.1.3");
  const [ramMB, setRamMB] = useState(4096);

  async function minimize() {
    const appWindow = await getSafeWindow();
    if (!appWindow) return;

    try { 
      await appWindow.minimize(); 
    } catch (e) {
      console.error("Failed to minimize:", e);
    }
  }

  async function maximize() {
    const appWindow = await getSafeWindow();
    if (!appWindow) return;

    try {
      // Если окно в fullscreen, сначала выходим из него
      const isFullscreen = await appWindow.isFullscreen();
      if (isFullscreen) {
        await appWindow.setFullscreen(false);
        return;
      }
      
      // Обычное поведение maximize/unmaximize
      const isMax = await appWindow.isMaximized();
      if (isMax) {
        await appWindow.unmaximize();
      } else {
        await appWindow.maximize();
      }
    } catch (e) {
      console.error("Failed to maximize:", e);
    }
  }

  async function close() {
    const appWindow = await getSafeWindow();
    if (!appWindow) return;

    try { 
      await appWindow.close(); 
    } catch (e) {
      console.error("Failed to close:", e);
    }
  }

  function handleJavaApply(config: { javaPath: string; ramMB: number; jvmArgs: string }) {
    setRamMB(config.ramMB);
    toast(`Java config updated: ${config.ramMB}MB RAM`, "success");
    
    // Add activity
    addActivity("config", `Updated RAM allocation to ${config.ramMB}MB`, `Java: ${config.javaPath}`);
  }

  function handleActivityClick() {
    setActivityOpen(!activityOpen);
  }

  const ramGB = (ramMB / 1024).toFixed(1);

  function renderWindowControls() {
    if (titlebarControlsStyle === "buttons") {
      return (
        <div className="titlebar-controls titlebar-controls-buttons">
          <button type="button" className="titlebar-control-btn titlebar-control-btn--minimize" title="Minimize" aria-label="Minimize" onClick={minimize}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12h14" />
            </svg>
          </button>
          <button type="button" className="titlebar-control-btn titlebar-control-btn--maximize" title="Maximize / Restore" aria-label="Maximize / Restore" onClick={maximize}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
              <rect x="6.5" y="6.5" width="11" height="11" rx="1.8" />
            </svg>
          </button>
          <button type="button" className="titlebar-control-btn titlebar-control-btn--close" title="Close" aria-label="Close" onClick={close}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
              <path d="M7 7l10 10" />
              <path d="M17 7 7 17" />
            </svg>
          </button>
        </div>
      );
    }

    return (
      <div className="titlebar-dots">
        <div className="dot dot-red" title="Close" onClick={close} />
        <div className="dot dot-yellow" title="Minimize" onClick={minimize} />
        <div className="dot dot-green" title="Maximize" onClick={maximize} />
      </div>
    );
  }

  return (
    <>
      <div className="titlebar" data-tauri-drag-region>
        {titlebarLayout === "left" ? (
          <>
            {/* Left layout: controls on left, content on right */}
            {renderWindowControls()}
            <div className="titlebar-logo" data-tauri-drag-region>
              <div className="titlebar-app-icon">M</div>
              <span>ML<em>auncher</em></span>
            </div>
            <div className="titlebar-spacer" data-tauri-drag-region />
            <div className="titlebar-actions">
              <div className="titlebar-pill" onClick={handleActivityClick} title="View activity">
                <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
                  <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
                </svg>
                Activity
              </div>
              <div className="titlebar-pill online">
                <span style={{ marginRight: 5 }}>●</span>Online
              </div>
              <div className="titlebar-pill" onClick={() => setJavaConfigOpen(true)} title="Change Java version">
                Java {javaVersion}
              </div>
              <div className="titlebar-pill" onClick={() => setJavaConfigOpen(true)} title="Adjust RAM allocation">
                RAM: {ramGB} GB
              </div>
            </div>
          </>
        ) : (
          <>
            {/* Right layout: content on left, controls on right */}
            <div className="titlebar-logo" data-tauri-drag-region>
              <div className="titlebar-app-icon">M</div>
              <span>ML<em>auncher</em></span>
            </div>
            <div className="titlebar-actions">
              <div className="titlebar-pill" onClick={handleActivityClick} title="View activity">
                <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
                  <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
                </svg>
                Activity
              </div>
              <div className="titlebar-pill online">
                <span style={{ marginRight: 5 }}>●</span>Online
              </div>
              <div className="titlebar-pill" onClick={() => setJavaConfigOpen(true)} title="Change Java version">
                Java {javaVersion}
              </div>
              <div className="titlebar-pill" onClick={() => setJavaConfigOpen(true)} title="Adjust RAM allocation">
                RAM: {ramGB} GB
              </div>
            </div>
            <div className="titlebar-spacer" data-tauri-drag-region />
            {renderWindowControls()}
          </>
        )}
      </div>

      <ActivityPanel
        isOpen={activityOpen}
        onClose={() => setActivityOpen(false)}
        activities={activities}
      />
      <JavaConfigModal
        isOpen={javaConfigOpen}
        onClose={() => setJavaConfigOpen(false)}
        onApply={handleJavaApply}
        initialRamMB={ramMB}
      />
    </>
  );
}

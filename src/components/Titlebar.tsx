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

const WinIcon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);

export default function Titlebar() {
  const { toast, activities, addActivity, titlebarLayout, titlebarControlsStyle, ram, setRam } = useStore();

  const [activityOpen, setActivityOpen] = useState(false);
  const [javaConfigOpen, setJavaConfigOpen] = useState(false);

  async function minimize() {
    const appWindow = await getSafeWindow();
    if (!appWindow) return;
    try { await appWindow.minimize(); } catch (e) { console.error("Failed to minimize:", e); }
  }

  async function maximize() {
    const appWindow = await getSafeWindow();
    if (!appWindow) return;
    try {
      const isFullscreen = await appWindow.isFullscreen();
      if (isFullscreen) {
        await appWindow.setFullscreen(false);
        return;
      }
      const isMax = await appWindow.isMaximized();
      if (isMax) await appWindow.unmaximize();
      else await appWindow.maximize();
    } catch (e) {
      console.error("Failed to maximize:", e);
    }
  }

  async function close() {
    const appWindow = await getSafeWindow();
    if (!appWindow) return;
    try { await appWindow.close(); } catch (e) { console.error("Failed to close:", e); }
  }

  function handleJavaApply(config: { javaPath: string; ramMB: number; jvmArgs: string }) {
    setRam(config.ramMB);
    toast(`Memory limit set to ${(config.ramMB / 1024).toFixed(1)} GB`, "success");
    addActivity("config", `Updated RAM allocation to ${config.ramMB}MB`, `Java: ${config.javaPath}`);
  }

  const ramGB = (ram / 1024).toFixed(1);

  function renderWindowControls() {
    if (titlebarControlsStyle === "buttons") {
      return (
        <div className="titlebar-controls titlebar-controls-buttons">
          <button type="button" className="titlebar-control-btn" title="Minimize" aria-label="Minimize" onClick={minimize}>
            <WinIcon d="M3.5 8h9" />
          </button>
          <button type="button" className="titlebar-control-btn" title="Maximize / Restore" aria-label="Maximize / Restore" onClick={maximize}>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinejoin="round">
              <rect x="3.5" y="3.5" width="9" height="9" />
            </svg>
          </button>
          <button type="button" className="titlebar-control-btn titlebar-control-btn--close" title="Close" aria-label="Close" onClick={close}>
            <WinIcon d="m4 4 8 8M12 4l-8 8" />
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

  const logo = (
    <div className="titlebar-logo" data-tauri-drag-region>
      <div className="titlebar-app-icon">M</div>
      <span>MLauncher</span>
    </div>
  );

  const actions = (
    <div className="titlebar-actions">
      <button type="button" className="titlebar-pill" onClick={() => setActivityOpen(true)} title="Activity log">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 12h4l3 8 4-16 3 8h4" />
        </svg>
        Activity
      </button>
      <button type="button" className="titlebar-pill" onClick={() => setJavaConfigOpen(true)} title="Java and memory settings">
        Java 21 · {ramGB} GB
      </button>
    </div>
  );

  return (
    <>
      <div className="titlebar" data-tauri-drag-region>
        {titlebarLayout === "left" ? (
          <>
            {renderWindowControls()}
            {logo}
            <div className="titlebar-spacer" data-tauri-drag-region />
            {actions}
          </>
        ) : (
          <>
            {logo}
            <div className="titlebar-spacer" data-tauri-drag-region />
            {actions}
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
        initialRamMB={ram}
      />
    </>
  );
}

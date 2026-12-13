import React from "react";
import { useStore } from "../store";

export default function Bottombar() {
  const { instances, updateResults } = useStore();
  const totalMods = instances.reduce((a, i) => a + i.installedMods.length, 0);
  const pendingUpdates = updateResults.filter((r) => !r.skipped).length;

  return (
    <div className="bottombar">
      <div className="status-item">
        <div className="status-dot ok" />
        Modrinth Connected
      </div>
      <div className="status-item">
        <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" /></svg>
        {instances.length} instance{instances.length !== 1 ? "s" : ""}
      </div>
      <div className="status-item">
        <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M12 2L2 7l10 5 10-5-10-5z" /><path d="M2 17l10 5 10-5" /><path d="M2 12l10 5 10-5" /></svg>
        {totalMods} mods
      </div>
      {pendingUpdates > 0 && (
        <div className="status-item" style={{ color: "#febc2e" }}>
          <div className="status-dot warn" />
          {pendingUpdates} update{pendingUpdates !== 1 ? "s" : ""} available
        </div>
      )}
      <div className="bottom-spacer" />
      <div className="bottom-ver">MLauncher v1.1.0 · Tauri + React</div>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { useStore } from "../store";
import { useLaunchGame } from "../hooks/useLaunchGame";

export default function InstanceActionBar() {
  const { instances, selectedInstId, setSelectedInstId, updateResults } = useStore();
  const selectedInstance = instances.find((i) => i.id === selectedInstId);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const { launch, cancel, progress, launchingId, isLaunching } = useLaunchGame();
  const launchingThis = launchingId === selectedInstance?.id;

  const totalMods = instances.reduce((a, i) => a + i.installedMods.length, 0);
  const pendingUpdates = updateResults.filter((r) => !r.skipped).length;

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    }
    if (dropdownOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [dropdownOpen]);

  if (!selectedInstance) return null;

  const iconUrl = selectedInstance.iconUrl || selectedInstance.mediaIconUrl;

  return (
    <div className="bottom-bar">
      {launchingThis && progress && (
        <div className="bottom-progress">
          <div style={{ width: `${Math.round(progress.progress * 100)}%` }} />
        </div>
      )}

      <div className="bottom-instance" ref={dropdownRef} onClick={() => setDropdownOpen(!dropdownOpen)}>
        <div className="bottom-instance__icon" style={{ background: selectedInstance.iconBg }}>
          {iconUrl ? (
            <img src={iconUrl} alt="" />
          ) : (
            <span style={{ color: selectedInstance.color }}>
              {selectedInstance.icon || selectedInstance.name.charAt(0)}
            </span>
          )}
        </div>
        <div style={{ minWidth: 0 }}>
          <div className="bottom-instance__name truncate">{selectedInstance.name}</div>
          <div className="bottom-instance__meta truncate">
            {launchingThis && progress
              ? progress.message
              : `${selectedInstance.loader} ${selectedInstance.version}`}
          </div>
        </div>
        <svg className="bottom-instance__chevron" width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
          <polyline points="6 9 12 15 18 9" />
        </svg>

        {dropdownOpen && (
          <div className="bottom-menu" onClick={(e) => e.stopPropagation()}>
            {instances.map((inst) => (
              <button
                type="button"
                key={inst.id}
                className={`bottom-menu__item${inst.id === selectedInstId ? " active" : ""}`}
                onClick={() => { setSelectedInstId(inst.id); setDropdownOpen(false); }}
              >
                <div className="bottom-instance__icon" style={{ background: inst.iconBg }}>
                  {inst.iconUrl ? (
                    <img src={inst.iconUrl} alt="" />
                  ) : (
                    <span style={{ color: inst.color }}>{inst.icon || inst.name.charAt(0)}</span>
                  )}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div className="bottom-menu__name truncate">{inst.name}</div>
                  <div className="bottom-menu__meta">{inst.loader} {inst.version}</div>
                </div>
                {inst.id === selectedInstId && (
                  <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" style={{ marginLeft: "auto", color: "var(--text-3)" }}>
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="bottom-status">
        <span className="status-item"><span className="status-dot ok" />Modrinth</span>
        <span className="status-item">{instances.length} instance{instances.length === 1 ? "" : "s"}</span>
        <span className="status-item">{totalMods} mods</span>
        {pendingUpdates > 0 && (
          <span className="status-item" style={{ color: "var(--warn)" }}>
            <span className="status-dot warn" />{pendingUpdates} update{pendingUpdates === 1 ? "" : "s"}
          </span>
        )}
      </div>

      <div className="bottom-spacer" />
      <span className="bottom-ver">v1.1.0</span>

      <button
        type="button"
        className={`bottom-play${launchingThis ? " is-launching" : ""}`}
        onClick={launchingThis ? cancel : () => launch(selectedInstance)}
        title={launchingThis ? "Cancel launch" : `Launch ${selectedInstance.name}`}
        disabled={isLaunching && !launchingThis}
      >
        {launchingThis ? "Cancel" : "Play"}
      </button>
    </div>
  );
}

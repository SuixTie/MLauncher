import React, { useState, useEffect, useRef } from "react";
import { useStore, MrItem, Instance } from "../store";
import { findCompatibleVersion } from "../utils/modSearch";
import { invoke } from "@tauri-apps/api/core";
import { fetchAndParseMrpack, installMrpackFiles, MrpackFile } from "../utils/mrpackParser";

const CDN_API = "https://api.modrinth.com/v2";

async function apiFetch<T>(path: string): Promise<T | null> {
  const fullUrl = `${CDN_API}${path}`;
  // Try direct fetch first (same pattern as store.ts)
  try {
    const res = await fetch(fullUrl, {
      headers: { 'User-Agent': 'MLauncher/1.0 (modrinth; modpack-install)' },
    });
    if (res.ok) return await res.json() as T;
  } catch (err) {
    console.warn(`⚠️ Direct fetch failed for ${fullUrl}, trying proxy:`, err);
  }
  // Fallback: use Tauri proxy
  try {
    const jsonStr = await invoke<string>("fetch_modrinth_api", { url: fullUrl });
    return JSON.parse(jsonStr) as T;
  } catch (err) {
    console.error(`❌ apiFetch (proxy) failed for ${fullUrl}:`, err);
    return null;
  }
}

interface ModpackInstallModalProps {
  item: MrItem;
  onClose: () => void;
}

type InstallMode = "new" | "existing" | null;

export default function ModpackInstallModal({ item, onClose }: ModpackInstallModalProps) {
  const {
    instances,
    addInstance,
    updateInstance,
    setSelectedInstId,
    toast,
    setInstallingMod,
    setInstallProgress,
    addHistory,
    gameDir,
    setPage,
  } = useStore();

  const [mode, setMode] = useState<InstallMode>(null);
  const [selectedExistingInstId, setSelectedExistingInstId] = useState<number | null>(instances[0]?.id ?? null);
  const [installPhase, setInstallPhase] = useState<"choose" | "fetching" | "downloading" | "done" | "error">("choose");
  const [errorMsg, setErrorMsg] = useState("");
  const [versionInfo, setVersionInfo] = useState<{ mcVersion: string; loader: string } | null>(null);
  const [existingDropdownOpen, setExistingDropdownOpen] = useState(false);
  const [showExistingPicker, setShowExistingPicker] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setExistingDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  // ──── STEP 1: Parse the .mrpack, create instance, install all files ────
  async function handleInstallNew() {
    setMode("new");
    setInstallPhase("fetching");

    try {
      // Parse the .mrpack to get the manifest with mod list
      const result = await fetchAndParseMrpack(item.id);
      if (!result) {
        setInstallPhase("error");
        setErrorMsg("Failed to fetch or parse the modpack. The .mrpack may not be available.");
        return;
      }

      const { index, mrpackUrl } = result;
      const mcVersion = index.gameVersion || "1.21.4";
      const loaderRaw = index.loaders?.[0] || "fabric";
      const loader = loaderRaw.charAt(0).toUpperCase() + loaderRaw.slice(1);

      setVersionInfo({ mcVersion, loader });

      setInstallPhase("downloading");

      // Create new instance
      const newId = Date.now();
      const sanitizedName = item.name.replace(/[^a-zA-Z0-9\s\-_()]/g, "").trim();
      const instanceName = sanitizedName.length > 0 ? sanitizedName : "Modpack Instance";

      const newInstance: Instance = {
        id: newId,
        name: instanceName,
        icon: item.name.charAt(0).toUpperCase(),
        iconBg: "#8b5cf620",
        iconUrl: item.iconUrl,
        color: "#8b5cf6",
        version: mcVersion,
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
        fromModpack: item.id,
        buildPath: gameDir || undefined,
        fullscreen: false,
      };

      addInstance(newInstance);
      setInstallingMod(item.id, true);
      setInstallProgress(item.id, 0);

      let progressVal = 0;
      const progressInterval = setInterval(() => {
        progressVal += Math.random() * 8 + 3;
        if (progressVal >= 85) progressVal = 85;
        setInstallProgress(item.id, progressVal);
      }, 150);

      // Install all files from the .mrpack manifest (mods, resourcepacks, shaders, overrides)
      const downloadResult = await installMrpackFiles(
        index,
        newId.toString(),
        instanceName,
        gameDir || null,
        gameDir || null,
        mrpackUrl,
        (current, total, file) => {
          progressVal = Math.round((current / total) * 70) + 15;
          if (progressVal > 85) progressVal = 85;
          setInstallProgress(item.id, progressVal);
        },
      );

      clearInterval(progressInterval);
      setInstallProgress(item.id, 100);

      // Add the modpack as a tracked mod in the new instance
      const modpackEntry = {
        id: item.id,
        name: item.name,
        loader,
        iconUrl: item.iconUrl,
        desc: item.desc,
        ver: index.versionNumber || "latest",
        filename: `${item.id}.mrpack`,
        downloadUrl: mrpackUrl,
        type: "modpack" as const,
        author: item.author,
      };

      updateInstance(newId, { installedMods: [modpackEntry] });

      addHistory({
        id: Date.now(),
        action: "install",
        modId: item.id,
        modName: item.name,
        modIcon: item.iconUrl,
        instId: newId,
        instName: instanceName,
        ver: index.versionNumber || "latest",
        date: new Date().toISOString(),
      });

      setSelectedInstId(newId);
      const summary = downloadResult.failed > 0
        ? `Modpack "${item.name}" installed as new instance! (${downloadResult.success} files OK, ${downloadResult.failed} failed)`
        : `Modpack "${item.name}" installed as new instance with ${downloadResult.success} files!`;
      toast(summary, downloadResult.failed > 0 ? "warn" : "success");

      setTimeout(() => {
        setInstallingMod(item.id, false);
        setInstallProgress(item.id, 0);
      }, 500);

      setInstallPhase("done");
    } catch (err) {
      console.error("Failed to install modpack as new instance:", err);
      setInstallPhase("error");
      setErrorMsg(String(err));
    }
  }

  // ──── STEP 2: Install modpack files into an existing instance ────
  async function handleInstallExisting() {
    if (!selectedExistingInstId) {
      toast("Select an instance first", "warn");
      return;
    }

    setMode("existing");
    setInstallPhase("fetching");

    const selInst = instances.find((i) => i.id === selectedExistingInstId);
    if (!selInst) {
      setInstallPhase("error");
      setErrorMsg("Selected instance not found");
      return;
    }

    try {
      // Parse the .mrpack to get the manifest
      const result = await fetchAndParseMrpack(item.id);
      if (!result) {
        setInstallPhase("error");
        setErrorMsg("Failed to fetch or parse the modpack.");
        return;
      }

      const { index, mrpackUrl } = result;

      setInstallPhase("downloading");

      setInstallingMod(item.id, true);
      setInstallProgress(item.id, 0);

      let progressVal = 0;
      const progressInterval = setInterval(() => {
        progressVal += Math.random() * 8 + 3;
        if (progressVal >= 85) progressVal = 85;
        setInstallProgress(item.id, progressVal);
      }, 150);

      // Install all files from the .mrpack manifest into the existing instance
      const downloadResult = await installMrpackFiles(
        index,
        selInst.id.toString(),
        selInst.name,
        selInst.buildPath || null,
        gameDir || null,
        mrpackUrl,
        (current, total, file) => {
          progressVal = Math.round((current / total) * 70) + 15;
          if (progressVal > 85) progressVal = 85;
          setInstallProgress(item.id, progressVal);
        },
      );

      clearInterval(progressInterval);
      setInstallProgress(item.id, 100);

      // Add modpack to the instance's mod list
      const modpackEntry = {
        id: item.id,
        name: item.name,
        loader: selInst.loader || "fabric",
        iconUrl: item.iconUrl,
        desc: item.desc,
        ver: index.versionNumber || "latest",
        filename: `${item.id}.mrpack`,
        downloadUrl: mrpackUrl,
        type: "modpack" as const,
        author: item.author,
      };

      const updatedMods = [...selInst.installedMods, modpackEntry];
      updateInstance(selInst.id, { installedMods: updatedMods });

      addHistory({
        id: Date.now(),
        action: "install",
        modId: item.id,
        modName: item.name,
        modIcon: item.iconUrl,
        instId: selInst.id,
        instName: selInst.name,
        ver: index.versionNumber || "latest",
        date: new Date().toISOString(),
      });

      setSelectedInstId(selInst.id);
      const summary = downloadResult.failed > 0
        ? `Modpack "${item.name}" installed into "${selInst.name}"! (${downloadResult.success} files OK, ${downloadResult.failed} failed)`
        : `Modpack "${item.name}" installed into "${selInst.name}" with ${downloadResult.success} files!`;
      toast(summary, downloadResult.failed > 0 ? "warn" : "success");

      setInstallPhase("done");
    } catch (err) {
      console.error("Failed to install modpack into existing instance:", err);
      setInstallPhase("error");
      setErrorMsg(String(err));
    }
  }

  function handleGoToInstance() {
    const targetInst = mode === "existing"
      ? instances.find((i) => i.id === selectedExistingInstId)
      : instances.find((i) => i.fromModpack === item.id);

    if (targetInst) {
      setSelectedInstId(targetInst.id);
    }
    setPage("instances");
    onClose();
  }

  // ──── RENDER ────
  const name = item.name;

  return (
    <div className="modpack-install-overlay">
      <div className="modpack-install-modal">
        {/* Close button */}
        <button className="modpack-install-close" onClick={onClose}>
          <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
            <line x1={18} y1={6} x2={6} y2={18} />
            <line x1={6} y1={6} x2={18} y2={18} />
          </svg>
        </button>

        {/* Header */}
        <div className="modpack-install-header">
          {item.iconUrl && <img src={item.iconUrl} alt="" className="modpack-install-icon" />}
          <div>
            <h2 className="modpack-install-title">Install "{name}"</h2>
            <p className="modpack-install-sub">Choose how to install this modpack</p>
          </div>
        </div>

        {/* Phase: Choose mode */}
        {installPhase === "choose" && (
          <div className="modpack-install-options">
            {/* Option 1: New instance */}
            <button className="modpack-install-option" onClick={handleInstallNew}>
              <div className="modpack-install-option-icon">
                <svg width={28} height={28} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                  <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                  <line x1="12" y1="8" x2="12" y2="16" />
                  <line x1="8" y1="12" x2="16" y2="12" />
                </svg>
              </div>
              <div className="modpack-install-option-text">
                <strong>New Instance</strong>
                <span>Create a separate build with this modpack</span>
              </div>
              <svg className="modpack-install-option-arrow" width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>

            {/* Option 2: Existing instance */}
            <div className="modpack-install-existing-section">
              <button className="modpack-install-option" onClick={() => setShowExistingPicker(!showExistingPicker)}>
                <div className="modpack-install-option-icon">
                  <svg width={28} height={28} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                  </svg>
                </div>
                <div className="modpack-install-option-text">
                  <strong>Existing Instance</strong>
                  <span>Install modpack into an existing build</span>
                </div>
                <svg className="modpack-install-option-arrow" width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>

              {showExistingPicker && (
                <div className="modpack-install-existing-picker">
                  <label className="modpack-install-existing-label">Select instance:</label>
                  <div className="modpack-install-dropdown" ref={dropdownRef}>
                    <button
                      className="modpack-install-dropdown-trigger"
                      onClick={() => setExistingDropdownOpen(!existingDropdownOpen)}
                    >
                      {selectedExistingInstId
                        ? instances.find((i) => i.id === selectedExistingInstId)?.name ?? "Select instance"
                        : "Select instance"}
                      <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </button>
                    {existingDropdownOpen && (
                      <div className="modpack-install-dropdown-menu">
                        {instances.map((inst) => (
                          <button
                            key={inst.id}
                            className={`modpack-install-dropdown-item ${inst.id === selectedExistingInstId ? "active" : ""}`}
                            onClick={() => {
                              setSelectedExistingInstId(inst.id);
                              setExistingDropdownOpen(false);
                            }}
                          >
                            <div className="modpack-install-dropdown-item-info">
                              <span className="modpack-install-dropdown-item-name">{inst.name}</span>
                              <span className="modpack-install-dropdown-item-meta">{inst.version} · {inst.loader}</span>
                            </div>
                            {inst.id === selectedExistingInstId && (
                              <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth={2.5}>
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="modpack-install-actions">
                    <button className="btn btn-ghost" onClick={() => { setInstallPhase("choose"); setMode(null); }}>
                      Cancel
                    </button>
                    <button
                      className="btn btn-accent"
                      onClick={handleInstallExisting}
                      disabled={!selectedExistingInstId}
                    >
                      Install to Instance
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Phase: Installing / Done */}
        {(installPhase === "fetching" || installPhase === "downloading") && (
          <div className="modpack-install-progress">
            <div className="modpack-install-spinner" />
            <p>
              {installPhase === "fetching"
                ? `Parsing modpack "${name}"...`
                : `Installing mods from ${name}...`}
            </p>
          </div>
        )}

        {installPhase === "done" && (
          <div className="modpack-install-done">
            <div className="modpack-install-success-icon">✓</div>
            <p className="modpack-install-done-text">
              {mode === "new"
                ? `"${name}" installed as a new instance!`
                : `"${name}" installed into the selected instance!`}
            </p>
            <div className="modpack-install-actions" style={{ justifyContent: "center" }}>
              <button className="btn btn-ghost" onClick={onClose}>
                Close
              </button>
              <button className="btn btn-accent" onClick={handleGoToInstance}>
                Go to Instances
              </button>
            </div>
          </div>
        )}

        {installPhase === "error" && (
          <div className="modpack-install-error">
            <div className="modpack-install-error-icon">⚠</div>
            <p className="modpack-install-error-text">{errorMsg}</p>
            <div className="modpack-install-actions" style={{ justifyContent: "center" }}>
              <button className="btn btn-ghost" onClick={onClose}>
                Close
              </button>
              <button
                className="btn btn-accent"
                onClick={() => {
                  setInstallPhase("choose");
                  setMode(null);
                  setErrorMsg("");
                }}
              >
                Try Again
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

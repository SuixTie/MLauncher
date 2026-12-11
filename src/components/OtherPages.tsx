import React, { useState, useEffect } from "react";
import { useStore, mrSearch, clearApiCache } from "../store";
import { getSystemMemoryMb, maxAllocatableRamMb } from "../utils/systemMemory";

// ── Updates page ─────────────────────────────────────────────────
export function UpdatesPage() {
  const { instances, updateResults, setUpdateResults, updateInstance, toast } = useStore();
  const [checking, setChecking] = useState(false);

  async function checkUpdates() {
    setChecking(true);
    const results: typeof updateResults = [];
    for (const inst of instances) {
      for (const mod of inst.installedMods) {
        try {
          const r = await mrSearch("mod", mod.name, [], 1, 0, "updated");
          if (r.hits[0] && r.hits[0].ver && r.hits[0].ver !== mod.ver) {
            results.push({
              instId: inst.id, instName: inst.name, instIcon: inst.icon, instColor: inst.color,
              modId: mod.id, modName: mod.name, modIcon: mod.iconUrl,
              verCurrent: mod.ver ?? "?", verNew: r.hits[0].ver, skipped: false,
            });
          }
        } catch {}
      }
    }
    setUpdateResults(results);
    setChecking(false);
    toast(results.length ? `Found ${results.length} update${results.length !== 1 ? "s" : ""}!` : "All mods up to date!", results.length ? "warn" : "success");
  }

  function updateMod(modId: string, instId: number) {
    const r = updateResults.find((x) => x.modId === modId && x.instId === instId);
    if (!r) return;
    const inst = instances.find((i) => i.id === instId);
    if (!inst) return;
    updateInstance(instId, {
      installedMods: inst.installedMods.map((m) => m.id === modId ? { ...m, ver: r.verNew } : m),
    });
    setUpdateResults(updateResults.filter((x) => !(x.modId === modId && x.instId === instId)));
    toast(`Updated ${r.modName} to ${r.verNew}`, "success");
  }

  function skipUpdate(modId: string, instId: number) {
    setUpdateResults(updateResults.map((r) => r.modId === modId && r.instId === instId ? { ...r, skipped: true } : r));
  }

  const pending = updateResults.filter((r) => !r.skipped);

  return (
    <div className="page active" id="pg-updates">
      <div className="section-header" style={{ marginBottom: 20 }}>
        <h3 className="section-title">Updates {pending.length > 0 && <span className="count-badge" style={{ background: "color-mix(in srgb,#febc2e 20%,transparent)", color: "#febc2e", border: "1px solid color-mix(in srgb,#febc2e 40%,transparent)" }}>{pending.length}</span>}</h3>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          {pending.length > 0 && (
            <button className="btn btn-primary" onClick={() => pending.forEach((r) => updateMod(r.modId, r.instId))}>
              Update All
            </button>
          )}
          <button className="btn btn-ghost" onClick={checkUpdates} disabled={checking}>
            {checking ? "Checking…" : "Check Updates"}
          </button>
        </div>
      </div>

      {!updateResults.length ? (
        <div style={{ background: "var(--bg-surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 40, textAlign: "center" }}>
          <div style={{ fontSize: 40, marginBottom: 12 }}>✅</div>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>All mods up to date</div>
          <div style={{ color: "var(--text-muted)", fontSize: 13, marginBottom: 20 }}>Click "Check Updates" to scan your instances</div>
          <button className="btn btn-primary" onClick={checkUpdates} disabled={checking}>{checking ? "Checking…" : "Check Updates"}</button>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {updateResults.map((r) => (
            <div key={r.modId + r.instId} className="inst-mod-row" style={{ opacity: r.skipped ? 0.4 : 1 }}>
              <div className="inst-mod-row-icon">
                {r.modIcon ? <img src={r.modIcon} width={32} height={32} style={{ borderRadius: 6, objectFit: "cover" }} onError={(e) => (e.currentTarget.style.display = "none")} /> : "🔧"}
              </div>
              <div className="inst-mod-row-info">
                <div className="inst-mod-row-name">{r.modName}</div>
                <div className="inst-mod-row-meta">{r.instName} · {r.verCurrent} → <span style={{ color: "var(--accent)" }}>{r.verNew}</span></div>
              </div>
              {!r.skipped && <>
                <button className="btn btn-primary" style={{ fontSize: 11, padding: "5px 12px" }} onClick={() => updateMod(r.modId, r.instId)}>Update</button>
                <button className="btn btn-ghost" style={{ fontSize: 11, padding: "5px 10px" }} onClick={() => skipUpdate(r.modId, r.instId)}>Skip</button>
              </>}
              {r.skipped && <span style={{ fontSize: 11, color: "var(--text-muted)", padding: "0 8px" }}>Skipped</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── History page ─────────────────────────────────────────────────
export function HistoryPage() {
  const { history, clearHistory, updateInstance, instances, toast } = useStore();

  function undo(entry: typeof history[0]) {
    if (entry.action === "install") {
      const inst = instances.find((i) => i.id === entry.instId);
      if (inst) {
        updateInstance(inst.id, { installedMods: inst.installedMods.filter((m) => m.id !== entry.modId) });
        toast(`Undid install of ${entry.modName}`, "info");
      }
    }
  }

  const ACTION_ICONS: Record<string, string> = { install: "⬇️", remove: "🗑️", update: "🔄", create: "✨" };
  const ACTION_COLORS: Record<string, string> = { install: "var(--accent)", remove: "var(--red)", update: "#febc2e", create: "var(--accent-blue)" };

  return (
    <div className="page active" id="pg-history">
      <div className="section-header" style={{ marginBottom: 20 }}>
        <h3 className="section-title">Install History <span className="count-badge">{history.length}</span></h3>
        {history.length > 0 && <button className="btn btn-ghost" style={{ marginLeft: "auto" }} onClick={() => { clearHistory(); toast("History cleared", "info"); }}>Clear All</button>}
      </div>

      {history.length === 0 ? (
        <div style={{ background: "var(--bg-surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 40, textAlign: "center" }}>
          <div style={{ fontSize: 40, marginBottom: 12 }}>📋</div>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>No history yet</div>
          <div style={{ color: "var(--text-muted)", fontSize: 13 }}>Your install history will appear here</div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {history.map((entry) => (
            <div key={entry.id} className="inst-mod-row">
              <div className="activity-icon" style={{ background: ACTION_COLORS[entry.action] + "22" }}>
                {ACTION_ICONS[entry.action]}
              </div>
              <div className="inst-mod-row-info">
                <div className="inst-mod-row-name">{entry.modName} <span style={{ fontWeight: 400, color: "var(--text-muted)", fontSize: 11 }}>— {entry.instName}</span></div>
                <div className="inst-mod-row-meta">{entry.action} · v{entry.ver} · {new Date(entry.date).toLocaleString()}</div>
              </div>
              {entry.action === "install" && (
                <button className="btn btn-ghost" style={{ fontSize: 11, padding: "4px 10px" }} onClick={() => undo(entry)}>Undo</button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Featured page ─────────────────────────────────────────────────
export function FeaturedPage() {
  const { setPage } = useStore();
  const FEATURED = [
    { icon: "🔥", name: "OptiFine Alternative", desc: "Sodium + Iris for better performance", type: "Modpack", downloads: "2.4M", author: "CaffeineMC" },
    { icon: "⚡", name: "Performance Plus", desc: "Ultimate optimization pack", type: "Modpack", downloads: "1.8M", author: "Community" },
    { icon: "🌟", name: "BSL Shaders", desc: "Beautiful lighting and shadows", type: "Shader", downloads: "5.2M", author: "capttatsu" },
    { icon: "🎨", name: "Faithful 32x", desc: "Classic textures in higher resolution", type: "Resource Pack", downloads: "3.1M", author: "Faithful Team" },
  ];
  return (
    <div className="page active" id="pg-featured">
      <div className="discover-hero">
        <h2 style={{ position: "relative", zIndex: 1 }}>Featured <span style={{ color: "var(--accent)" }}>Content</span></h2>
        <p style={{ position: "relative", zIndex: 1, color: "var(--text-secondary)", marginTop: 8 }}>Hand-picked mods, shaders and packs recommended by the community</p>
      </div>
      <div className="section-header" style={{ marginBottom: 14 }}>
        <h3 className="section-title">Trending This Week</h3>
      </div>
      <div className="mods-grid">
        {FEATURED.map((item) => (
          <div key={item.name} className="mod-card">
            <div className="mod-icon" style={{ fontSize: 32 }}>{item.icon}</div>
            <div className="mod-info">
              <div className="mod-name">{item.name}</div>
              <div className="mod-desc">{item.desc}</div>
              <div className="mod-stats">
                <div className="mod-stat">
                  <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1={12} y1={15} x2={12} y2={3} /></svg>
                  {item.downloads}
                </div>
                {item.author && (
                  <div className="mod-stat">
                    by {item.author}
                  </div>
                )}
                <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{item.type}</span>
              </div>
            </div>
            <div className="mod-action">
              <button className="btn-install">View</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Discover page ─────────────────────────────────────────────────
export function DiscoverPage() {
  const { setPage } = useStore();
  const CATS = [
    { icon: "⚙️", name: "Technology", count: "4.2k", page: "mods" },
    { icon: "🔮", name: "Magic", count: "1.8k", page: "mods" },
    { icon: "⚔️", name: "Adventure", count: "2.1k", page: "mods" },
    { icon: "🏗️", name: "Building", count: "1.4k", page: "mods" },
    { icon: "🌾", name: "Farming", count: "890", page: "mods" },
    { icon: "🌍", name: "World Gen", count: "1.2k", page: "mods" },
    { icon: "🎨", name: "Resource Packs", count: "8.5k", page: "resourcepacks" },
    { icon: "🌅", name: "Shaders", count: "420", page: "shaders" },
    { icon: "📦", name: "Modpacks", count: "2.1k", page: "modpacks" },
  ];
  return (
    <div className="page active" id="pg-discover">
      <div className="discover-hero">
        <h2 style={{ position: "relative", zIndex: 1 }}>Discover <span style={{ color: "var(--accent)" }}>Minecraft</span> Content</h2>
        <p style={{ position: "relative", zIndex: 1, color: "var(--text-secondary)", marginTop: 8 }}>Explore thousands of mods, shaders and resource packs powered by Modrinth</p>
      </div>
      <div className="section-header" style={{ marginBottom: 14 }}>
        <h3 className="section-title">Browse by Category</h3>
      </div>
      <div className="cats-grid">
        {CATS.map((c) => (
          <div key={c.name} className="cat-card" onClick={() => setPage(c.page as any)}>
            <div className="cat-icon">{c.icon}</div>
            <div className="cat-name">{c.name}</div>
            <div className="cat-count">{c.count} items</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Settings page ────────────────────────────────────────────────
const ACCENT_SWATCHES = ["#1bd96a","#4f8ef7","#f16c37","#8b5cf6","#00c4b4","#febc2e","#f25252","#28c840"];
export function SettingsPage() {
  const { ram, setRam, accentColor, setAccentColor, compactMode, setCompactMode, perPage, setPerPage, gameDir, setGameDir, titlebarLayout, setTitlebarLayout, titlebarControlsStyle, setTitlebarControlsStyle, defaultLoader, setDefaultLoader, apiSources, setApiSource, toast } = useStore();

  // Memory slider max follows the physically installed RAM.
  // Only clamp the saved value when the query actually succeeded.
  const [maxRamMb, setMaxRamMb] = useState(16384);
  useEffect(() => {
    let cancelled = false;
    getSystemMemoryMb().then((totalMb) => {
      if (cancelled || !totalMb) return;
      const max = Math.max(maxAllocatableRamMb(totalMb), ram);
      setMaxRamMb(max);
      if (ram > max) setRam(max);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  
  async function selectGameDir() {
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const selected = await open({
        directory: true,
        multiple: false,
        title: 'Select Minecraft Directory',
      });
      
      if (selected) {
        setGameDir(selected as string);
        toast('Game directory updated!', 'success');
      }
    } catch (err) {
      console.error('Failed to select directory:', err);
      toast('Failed to select directory', 'warn');
    }
  }
  
  return (
    <div className="page active" id="pg-settings" style={{ paddingBottom: 250 }}>
      <div className="settings-grid" style={{ marginBottom: 80 }}>
        {/* Game Location */}
        <div className="s-card">
          <div className="s-card-header">
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
            </svg>
            Game Location
          </div>
          <div className="s-row">
            <div className="s-label">
              <div className="s-label-t">Minecraft Directory</div>
              <div className="s-label-s" style={{ 
                fontFamily: "'JetBrains Mono',monospace", 
                fontSize: 10,
                wordBreak: "break-all",
                maxWidth: 400
              }}>
                {gameDir || 'Default (application data directory)'}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="btn btn-ghost" onClick={selectGameDir}>
                Browse
              </button>
              {gameDir && (
                <button 
                  className="btn btn-ghost" 
                  onClick={() => {
                    setGameDir(null);
                    toast('Reset to default location', 'info');
                  }}
                  style={{ color: 'var(--red)' }}
                >
                  Reset
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Instance Defaults */}
        <div className="s-card">
          <div className="s-card-header">
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
              <polyline points="3.27 6.96 12 12.01 20.73 6.96"/>
              <line x1="12" y1="22.08" x2="12" y2="12"/>
            </svg>
            Instance Defaults
          </div>
          <div className="s-row">
            <div className="s-label">
              <div className="s-label-t">Default Mod Loader</div>
              <div className="s-label-s">Loader used when creating new instances</div>
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {["Fabric", "Forge", "NeoForge", "Quilt", "Vanilla"].map((loader) => (
                <button 
                  key={loader}
                  className={`btn ${defaultLoader === loader ? "btn-primary" : "btn-ghost"}`}
                  style={{ fontSize: 11.5, padding: "5px 12px" }}
                  onClick={() => { setDefaultLoader(loader); toast(`Default loader set to ${loader}`, "success"); }}
                >
                  {loader}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Content Sources — always Modrinth only */}
        <div className="s-card">
          <div className="s-card-header">
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
              <circle cx="12" cy="12" r="3"/>
            </svg>
            Content Sources
          </div>
          <div className="s-row">
            <div className="s-label">
              <div className="s-label-t">API Source</div>
              <div className="s-label-s">Content provided by Modrinth (CurseForge support removed)</div>
            </div>
            <span className="mod-tag mr" style={{ fontSize: 12, padding: "4px 10px" }}>Modrinth API</span>
          </div>
        </div>

        {/* Appearance */}
        <div className="s-card">
          <div className="s-card-header">
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><circle cx={12} cy={12} r={10} /><circle cx={12} cy={12} r={3} /></svg>
            Appearance
          </div>
          <div className="s-row">
            <div className="s-label"><div className="s-label-t">Accent Colour</div><div className="s-label-s">Used for highlights and buttons</div></div>
            <div className="accent-swatches">
              {ACCENT_SWATCHES.map((c) => (
                <div key={c} className={`swatch${accentColor === c ? " on" : ""}`} style={{ background: c }}
                  onClick={() => { setAccentColor(c); toast("Accent colour updated", "success"); }} />
              ))}
            </div>
          </div>
          <div className="s-row">
            <div className="s-label"><div className="s-label-t">Compact Sidebar</div><div className="s-label-s">Hide sidebar labels</div></div>
            <label className="toggle">
              <input type="checkbox" checked={compactMode} onChange={(e) => setCompactMode(e.target.checked)} />
              <span className="toggle-slider" />
            </label>
          </div>
          <div className="s-row">
            <div className="s-label"><div className="s-label-t">Window Controls Position</div><div className="s-label-s">Position of minimize/maximize/close buttons</div></div>
            <div style={{ display: "flex", gap: 6 }}>
              <button 
                className={`btn ${titlebarLayout === "left" ? "btn-primary" : "btn-ghost"}`}
                style={{ fontSize: 11.5, padding: "5px 12px" }}
                onClick={() => { setTitlebarLayout("left"); toast("Window controls moved to left", "success"); }}
              >
                Left
              </button>
              <button 
                className={`btn ${titlebarLayout === "right" ? "btn-primary" : "btn-ghost"}`}
                style={{ fontSize: 11.5, padding: "5px 12px" }}
                onClick={() => { setTitlebarLayout("right"); toast("Window controls moved to right", "success"); }}
              >
                Right
              </button>
            </div>
          </div>
          <div className="s-row">
            <div className="s-label">
              <div className="s-label-t">Titlebar Controls Style</div>
              <div className="s-label-s">Switch between macOS-style dots and standard icon buttons</div>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <button 
                className={`btn ${titlebarControlsStyle === "dots" ? "btn-primary" : "btn-ghost"}`}
                style={{ fontSize: 11.5, padding: "5px 12px" }}
                onClick={() => { setTitlebarControlsStyle("dots"); toast("Titlebar dots enabled", "success"); }}
              >
                Dots
              </button>
              <button 
                className={`btn ${titlebarControlsStyle === "buttons" ? "btn-primary" : "btn-ghost"}`}
                style={{ fontSize: 11.5, padding: "5px 12px" }}
                onClick={() => { setTitlebarControlsStyle("buttons"); toast("Titlebar buttons enabled", "success"); }}
              >
                Buttons
              </button>
            </div>
          </div>
        </div>

        {/* Performance */}
        <div className="s-card">
          <div className="s-card-header">
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" /></svg>
            Performance
          </div>
          <div className="s-row">
            <div className="s-label"><div className="s-label-t">Default RAM</div><div className="s-label-s">{ram} MB ({(ram / 1024).toFixed(1)} GB)</div></div>
            <div className="range-wrap">
              <input type="range" className="range-input" min={512} max={maxRamMb} step={512} value={ram} onChange={(e) => setRam(+e.target.value)} />
              <span className="range-val">{(ram / 1024).toFixed(1)}GB</span>
            </div>
          </div>
          <div className="s-row">
            <div className="s-label"><div className="s-label-t">Clear API Cache</div><div className="s-label-s">Force fresh data from Modrinth</div></div>
            <button className="btn btn-ghost" onClick={() => { clearApiCache(); toast("Cache cleared!", "success"); }}>Clear</button>
          </div>
        </div>

        {/* Browse & Pagination */}
        <div className="s-card">
          <div className="s-card-header">
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1={12} y1={15} x2={12} y2={3} /></svg>
            Browse & Pagination
          </div>
          {([["mods","Mods per page"],["rp","Resource Packs per page"],["shaders","Shaders per page"],["modpacks","Modpacks per page"]] as [keyof typeof perPage, string][]).map(([k, label]) => (
            <div key={k} className="s-row">
              <div className="s-label"><div className="s-label-t">{label}</div></div>
              <select className="s-select" value={perPage[k]} onChange={(e) => setPerPage({ [k]: e.target.value === 'auto' ? 'auto' : +e.target.value })}>
                <option value="auto">Auto (Adaptive)</option>
                {[10,20,25,40,50].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
          ))}
        </div>

        {/* About */}
        <div className="s-card">
          <div className="s-card-header">
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><circle cx={12} cy={12} r={10} /><line x1={12} y1={8} x2={12} y2={12} /><line x1={12} y1={16} x2={12.01} y2={16} /></svg>
            About
          </div>
          <div className="s-row">
            <div className="s-label"><div className="s-label-t">MLauncher</div><div className="s-label-s">Minecraft instance manager powered by Modrinth</div></div>
            <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 12, color: "var(--accent)" }}>v1.0.0</span>
          </div>
          <div className="s-row">
            <div className="s-label"><div className="s-label-t">Built with</div></div>
            <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Tauri + React + Zustand</span>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Profile page ─────────────────────────────────────────────────
export function ProfilePage() {
  const { account, setAccount, toast } = useStore();

  const [showLogin, setShowLogin] = useState(false);
  const [authTab, setAuthTab] = useState<"login" | "register">("login");
  const [authServer, setAuthServer] = useState<"tlauncher" | "elyby">("tlauncher");

  // Login state
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);

  // Register state
  const [regUsername, setRegUsername] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regPassword2, setRegPassword2] = useState("");
  const [regLoading, setRegLoading] = useState(false);

  function resetForms() {
    setLoginEmail(""); setLoginPassword("");
    setRegUsername(""); setRegEmail(""); setRegPassword(""); setRegPassword2("");
    setShowLogin(false);
  }

  async function handleTlLogin() {
    if (!loginEmail.trim() || !loginPassword.trim()) {
      toast("Введите логин и пароль", "warn");
      return;
    }
    setLoginLoading(true);
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const result = await invoke<{ username: string; uuid: string; access_token: string }>("tl_login", {
        email: loginEmail.trim(),
        password: loginPassword,
        server: authServer,
      });
      // Загружаем URL скина с TLauncher (требует авторизации)
      let skinUrl: string | undefined;
      try {
        const skinResp = await fetch(`https://auth.tlauncher.org/textures/${result.username}`, {
          headers: { Authorization: `Bearer ${result.access_token}` }
        });
        if (skinResp.ok) {
          const skinData = await skinResp.json();
          skinUrl = skinData?.SKIN?.url ?? skinData?.textures?.SKIN?.url ?? undefined;
        }
        // Fallback: прямой URL PNG по нику в lowercase
        if (!skinUrl) {
          skinUrl = `https://auth.tlauncher.org/skin/fileservice/skins/skin_${result.username.toLowerCase()}.png`;
        }
      } catch {
        skinUrl = `https://auth.tlauncher.org/skin/fileservice/skins/skin_${result.username.toLowerCase()}.png`;
      }
      setAccount({
        type: authServer === "tlauncher" ? "tlauncher" : "elyby",
        username: result.username,
        uuid: result.uuid,
        accessToken: result.access_token,
        email: loginEmail.trim(),
        skinUrl,
      });
      resetForms();
      const serverName = authServer === "tlauncher" ? "TLauncher" : "Ely.by";
      toast(`Вошли как ${result.username} (${serverName})`, "success");
    } catch (err) {
      toast(`Ошибка входа: ${err}`, "error");
    } finally {
      setLoginLoading(false);
    }
  }

  async function handleTlRegister() {
    if (!regUsername.trim() || !regEmail.trim() || !regPassword.trim()) {
      toast("Заполните все поля", "warn");
      return;
    }
    if (regPassword !== regPassword2) {
      toast("Пароли не совпадают", "warn");
      return;
    }
    if (regPassword.length < 6) {
      toast("Пароль должен быть не менее 6 символов", "warn");
      return;
    }
    setRegLoading(true);
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("tl_register", {
        username: regUsername.trim(),
        email: regEmail.trim(),
        password: regPassword,
      });
      const result = await invoke<{ username: string; uuid: string; access_token: string }>("tl_login", {
        email: regEmail.trim(),
        password: regPassword,
        server: authServer,
      });
      // Загружаем URL скина с TLauncher (требует авторизации)
      let skinUrl: string | undefined;
      try {
        const skinResp = await fetch(`https://auth.tlauncher.org/textures/${result.username}`, {
          headers: { Authorization: `Bearer ${result.access_token}` }
        });
        if (skinResp.ok) {
          const skinData = await skinResp.json();
          skinUrl = skinData?.SKIN?.url ?? skinData?.textures?.SKIN?.url ?? undefined;
        }
        if (!skinUrl) {
          skinUrl = `https://auth.tlauncher.org/skin/fileservice/skins/skin_${result.username.toLowerCase()}.png`;
        }
      } catch {
        skinUrl = `https://auth.tlauncher.org/skin/fileservice/skins/skin_${result.username.toLowerCase()}.png`;
      }
      setAccount({
        type: authServer === "tlauncher" ? "tlauncher" : "elyby",
        username: result.username,
        uuid: result.uuid,
        accessToken: result.access_token,
        email: regEmail.trim(),
        skinUrl,
      });
      resetForms();
      toast(`Аккаунт создан! Вошли как ${result.username}`, "success");
    } catch (err) {
      toast(`Ошибка регистрации: ${err}`, "error");
    } finally {
      setRegLoading(false);
    }
  }

  function handleLogout() {
    setAccount(null);
    toast("Выход выполнен", "info");
  }

  const displayName = account?.username ?? "Steve";
  const avatarLetter = displayName.charAt(0).toUpperCase();
  const avatarColor = account
    ? account.type === "tlauncher" ? "#4f8ef7" : "#1bd96a"
    : "var(--text-muted)";

  const accountTypeBadge = account
    ? account.type === "tlauncher"
      ? { label: "TLauncher", color: "#4f8ef7", bg: "rgba(79,142,247,0.12)" }
      : { label: "Ely.by", color: "#1bd96a", bg: "rgba(27,217,106,0.12)" }
    : null;

  const inputStyle: React.CSSProperties = {
    background: "var(--bg-elevated)",
    border: "1.5px solid var(--border)",
    borderRadius: 10,
    padding: "10px 14px",
    color: "var(--text-primary)",
    fontSize: 13,
    outline: "none",
    width: "100%",
    boxSizing: "border-box",
    transition: "border-color 0.15s",
  };

  const serverBtnStyle = (active: boolean): React.CSSProperties => ({
    flex: 1,
    padding: "8px 0",
    borderRadius: 8,
    border: active ? "1.5px solid var(--accent)" : "1.5px solid var(--border)",
    cursor: "pointer",
    fontSize: 12,
    fontWeight: 700,
    background: active ? "color-mix(in srgb, var(--accent) 12%, transparent)" : "var(--bg-elevated)",
    color: active ? "var(--accent)" : "var(--text-muted)",
    transition: "all 0.18s",
    letterSpacing: "0.01em",
  });

  return (
    <div className="page active" id="pg-profile">
      <div style={{ maxWidth: 520, margin: "0 auto", padding: "8px 0 24px" }}>

        {/* ── Avatar + Identity block ── */}
        <div style={{
          display: "flex",
          alignItems: "center",
          gap: 20,
          padding: "28px 24px 24px",
          background: "var(--bg-surface)",
          border: "1px solid var(--border)",
          borderRadius: 16,
          marginBottom: 12,
        }}>
          {/* Avatar */}
          <div style={{
            width: 76,
            height: 76,
            borderRadius: 20,
            background: `color-mix(in srgb, ${avatarColor} 18%, transparent)`,
            border: `2px solid color-mix(in srgb, ${avatarColor} 35%, transparent)`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 32,
            fontWeight: 800,
            color: avatarColor,
            flexShrink: 0,
            letterSpacing: "-0.02em",
            overflow: "hidden",
            position: "relative",
          }}>
            {account?.skinUrl ? (
              <div
                style={{
                  width: "100%",
                  height: "100%",
                  backgroundImage: `url(${account.skinUrl})`,
                  backgroundRepeat: "no-repeat",
                  // Текстура 64×64, лицо на 8,8. Масштаб = 72/8 = 9x → итого 576×576
                  backgroundSize: "576px 576px",
                  // Лицо начинается с пикселя 8,8 → смещение -72px -72px
                  backgroundPosition: "-72px -72px",
                  imageRendering: "pixelated",
                }}
              />
            ) : avatarLetter}
          </div>

          {/* Info */}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 22, fontWeight: 800, lineHeight: 1.1, marginBottom: 6 }}>
              {displayName}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              {accountTypeBadge ? (
                <span style={{
                  fontSize: 11,
                  fontWeight: 700,
                  padding: "3px 10px",
                  borderRadius: 20,
                  background: accountTypeBadge.bg,
                  color: accountTypeBadge.color,
                  letterSpacing: "0.03em",
                }}>
                  {accountTypeBadge.label}
                </span>
              ) : (
                <span style={{
                  fontSize: 11,
                  fontWeight: 600,
                  padding: "3px 10px",
                  borderRadius: 20,
                  background: "var(--bg-elevated)",
                  color: "var(--text-muted)",
                }}>
                  Offline
                </span>
              )}

            </div>
          </div>

          {/* Logout */}
          {account && (
            <button
              onClick={handleLogout}
              style={{
                background: "transparent",
                border: "1.5px solid color-mix(in srgb, var(--red) 40%, transparent)",
                borderRadius: 8,
                color: "var(--red)",
                padding: "6px 14px",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
                flexShrink: 0,
                transition: "background 0.15s",
              }}
            >
              Выйти
            </button>
          )}
        </div>

        {/* ── Auth section ── */}
        {!account && (
          <div style={{
            background: "var(--bg-surface)",
            border: "1px solid var(--border)",
            borderRadius: 16,
            overflow: "hidden",
          }}>
            {!showLogin ? (
              /* Not logged in — CTA */
              <div style={{ padding: "28px 24px", textAlign: "center" }}>
                <div style={{
                  width: 52,
                  height: 52,
                  borderRadius: 14,
                  background: "color-mix(in srgb, var(--accent) 14%, transparent)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  margin: "0 auto 16px",
                }}>
                  <svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth={2}>
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>
                  </svg>
                </div>
                <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 6 }}>Войдите в аккаунт</div>
                <div style={{ color: "var(--text-muted)", fontSize: 13, marginBottom: 20, lineHeight: 1.5 }}>
                  Поддерживаются аккаунты TLauncher и Ely.by.<br/>Необходимо для LAN-игры с друзьями.
                </div>
                <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
                  <button className="btn btn-primary" onClick={() => { setAuthTab("login"); setShowLogin(true); }}>
                    Войти
                  </button>
                  <button className="btn btn-ghost" onClick={() => { setAuthTab("register"); setShowLogin(true); }}>
                    Создать аккаунт
                  </button>
                </div>
              </div>
            ) : (
              /* Auth form */
              <div style={{ padding: "20px 24px" }}>
                {/* Tab switcher */}
                <div style={{
                  display: "flex",
                  gap: 2,
                  background: "var(--bg-elevated)",
                  borderRadius: 10,
                  padding: 3,
                  marginBottom: 18,
                }}>
                  {(["login", "register"] as const).map((tab) => (
                    <button
                      key={tab}
                      onClick={() => setAuthTab(tab)}
                      style={{
                        flex: 1,
                        padding: "7px 0",
                        borderRadius: 8,
                        border: "none",
                        cursor: "pointer",
                        fontSize: 12.5,
                        fontWeight: 700,
                        background: authTab === tab ? "var(--accent)" : "transparent",
                        color: authTab === tab ? "#fff" : "var(--text-muted)",
                        transition: "all 0.18s",
                        letterSpacing: "0.01em",
                      }}
                    >
                      {tab === "login" ? "Войти" : "Регистрация"}
                    </button>
                  ))}
                </div>

                {authTab === "login" ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    {/* Server selector */}
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)", marginBottom: 6, letterSpacing: "0.05em", textTransform: "uppercase" }}>
                        Тип аккаунта
                      </div>
                      <div style={{ display: "flex", gap: 8 }}>
                        {(["tlauncher", "elyby"] as const).map((srv) => (
                          <button
                            key={srv}
                            onClick={() => setAuthServer(srv)}
                            style={serverBtnStyle(authServer === srv)}
                          >
                            {srv === "tlauncher" ? "TLauncher" : "Ely.by"}
                          </button>
                        ))}
                      </div>
                    </div>

                    <input
                      type="text"
                      placeholder={authServer === "tlauncher" ? "Никнейм TLauncher" : "Email от Ely.by"}
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      style={inputStyle}
                      onKeyDown={(e) => e.key === "Enter" && handleTlLogin()}
                    />
                    <input
                      type="password"
                      placeholder="Пароль"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      style={inputStyle}
                      onKeyDown={(e) => e.key === "Enter" && handleTlLogin()}
                    />
                    <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                      <button className="btn btn-primary" onClick={handleTlLogin} disabled={loginLoading} style={{ flex: 1 }}>
                        {loginLoading ? "Вход…" : "Войти"}
                      </button>
                      <button className="btn btn-ghost" onClick={resetForms} disabled={loginLoading}>
                        Отмена
                      </button>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    {/* Server selector for register */}
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)", marginBottom: 6, letterSpacing: "0.05em", textTransform: "uppercase" }}>
                        Тип аккаунта
                      </div>
                      <div style={{ display: "flex", gap: 8 }}>
                        {(["tlauncher", "elyby"] as const).map((srv) => (
                          <button
                            key={srv}
                            onClick={() => setAuthServer(srv)}
                            style={serverBtnStyle(authServer === srv)}
                          >
                            {srv === "tlauncher" ? "TLauncher" : "Ely.by"}
                          </button>
                        ))}
                      </div>
                    </div>

                    <input
                      type="text"
                      placeholder="Никнейм (только латиница)"
                      value={regUsername}
                      onChange={(e) => setRegUsername(e.target.value)}
                      style={inputStyle}
                      onKeyDown={(e) => e.key === "Enter" && handleTlRegister()}
                    />
                    <input
                      type="email"
                      placeholder="Email"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      style={inputStyle}
                      onKeyDown={(e) => e.key === "Enter" && handleTlRegister()}
                    />
                    <input
                      type="password"
                      placeholder="Пароль (мин. 6 символов)"
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      style={inputStyle}
                      onKeyDown={(e) => e.key === "Enter" && handleTlRegister()}
                    />
                    <input
                      type="password"
                      placeholder="Повторите пароль"
                      value={regPassword2}
                      onChange={(e) => setRegPassword2(e.target.value)}
                      style={{
                        ...inputStyle,
                        borderColor: regPassword2 && regPassword !== regPassword2 ? "var(--red)" : "var(--border)",
                      }}
                      onKeyDown={(e) => e.key === "Enter" && handleTlRegister()}
                    />
                    <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                      <button className="btn btn-primary" onClick={handleTlRegister} disabled={regLoading} style={{ flex: 1 }}>
                        {regLoading ? "Создание…" : "Создать аккаунт"}
                      </button>
                      <button className="btn btn-ghost" onClick={resetForms} disabled={regLoading}>
                        Отмена
                      </button>
                    </div>

                    <div style={{ fontSize: 11, color: "var(--text-muted)", textAlign: "center", marginTop: 2 }}>
                      Регистрация на{" "}
                      <a href="https://ely.by" target="_blank" rel="noreferrer" style={{ color: "var(--accent)", textDecoration: "none" }}>ely.by</a>
                      {" "}или TLauncher
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

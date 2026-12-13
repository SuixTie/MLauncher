import React, { useState, useEffect } from "react";
import { useStore, mrSearch, clearApiCache, MrItem } from "../store";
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
    <div className="page" id="pg-updates">
      <div className="page-bar">
        <h2 className="page-bar__title">
          Updates
          {pending.length > 0 && <span className="page-bar__count page-bar__count--warn">{pending.length}</span>}
        </h2>
        <div className="page-bar__actions">
          {pending.length > 0 && (
            <button className="btn btn-primary" type="button" onClick={() => pending.forEach((r) => updateMod(r.modId, r.instId))}>
              Update all
            </button>
          )}
          <button className="btn btn-ghost" type="button" onClick={checkUpdates} disabled={checking}>
            {checking ? "Checking…" : "Check for updates"}
          </button>
        </div>
      </div>

      {!updateResults.length ? (
        <div className="empty-block">
          <div className="empty-block__title">All mods are up to date</div>
          <div className="empty-block__sub">Check again after adding new mods or switching versions.</div>
          <button className="btn btn-ghost btn-sm" type="button" style={{ marginTop: 12 }} onClick={checkUpdates} disabled={checking}>
            {checking ? "Checking…" : "Check for updates"}
          </button>
        </div>
      ) : (
        <div className="list-page">
          {updateResults.map((r) => (
            <div key={r.modId + r.instId} className={`list-row${r.skipped ? " is-muted" : ""}`}>
              <div className="list-row__icon">
                {r.modIcon
                  ? <img src={r.modIcon} alt="" onError={(e) => (e.currentTarget.style.display = "none")} />
                  : <span style={{ color: r.instColor }}>{r.modName.charAt(0).toUpperCase()}</span>}
              </div>
              <div className="list-row__info">
                <div className="list-row__name">{r.modName}</div>
                <div className="list-row__meta">
                  {r.instName} · {r.verCurrent} → <span style={{ color: "var(--accent)" }}>{r.verNew}</span>
                </div>
              </div>
              {!r.skipped && (
                <>
                  <button className="btn btn-ghost btn-sm" type="button" onClick={() => skipUpdate(r.modId, r.instId)}>Skip</button>
                  <button className="btn btn-primary btn-sm" type="button" onClick={() => updateMod(r.modId, r.instId)}>Update</button>
                </>
              )}
              {r.skipped && <span className="list-row__badge">Skipped</span>}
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

  return (
    <div className="page" id="pg-history">
      <div className="page-bar">
        <h2 className="page-bar__title">
          Install history
          <span className="page-bar__count">{history.length}</span>
        </h2>
        {history.length > 0 && (
          <div className="page-bar__actions">
            <button className="btn btn-ghost" type="button" onClick={() => { clearHistory(); toast("History cleared", "info"); }}>
              Clear
            </button>
          </div>
        )}
      </div>

      {history.length === 0 ? (
        <div className="empty-block">
          <div className="empty-block__title">No history yet</div>
          <div className="empty-block__sub">Installs and removals you make will show up here.</div>
        </div>
      ) : (
        <div className="list-page">
          {history.map((entry) => (
            <div key={entry.id} className="list-row">
              <div className="list-row__icon">
                {entry.modIcon
                  ? <img src={entry.modIcon} alt="" onError={(e) => (e.currentTarget.style.display = "none")} />
                  : <span>{entry.modName.charAt(0).toUpperCase()}</span>}
              </div>
              <div className="list-row__info">
                <div className="list-row__name">
                  {entry.modName}
                  <span className="list-row__muted"> — {entry.instName}</span>
                </div>
                <div className="list-row__meta">
                  {entry.action} · v{entry.ver} · {new Date(entry.date).toLocaleString()}
                </div>
              </div>
              {entry.action === "install" && (
                <button className="btn btn-ghost btn-sm" type="button" onClick={() => undo(entry)}>Undo</button>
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
  const { openModDetail } = useStore();
  const [items, setItems] = useState<MrItem[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    const controller = new AbortController();
    mrSearch("mod", "", [], 12, 0, "downloads", controller.signal)
      .then(({ hits }) => { if (!cancelled) { setItems(hits); setStatus("ready"); } })
      .catch(() => { if (!cancelled) setStatus("error"); });
    return () => { cancelled = true; controller.abort(); };
  }, [attempt]);

  return (
    <div className="page" id="pg-featured">
      <div className="page-hero">
        <h1>Popular projects</h1>
        <p>Explore popular mods from Modrinth.</p>
      </div>
      {status === "loading" && <div className="empty-block" role="status">Loading projects…</div>}
      {status === "error" && <div className="empty-block"><div className="empty-block__title">Couldn’t load projects</div><div className="empty-block__sub">Check your connection and try again.</div><button type="button" className="btn btn-ghost btn-sm" style={{ marginTop: 12 }} onClick={() => setAttempt((n) => n + 1)}>Try again</button></div>}
      {status === "ready" && items.length === 0 && <div className="empty-block">No projects found.</div>}
      <div className="tile-grid">
        {items.map((item) => (
          <button key={item.id} type="button" className="tile" onClick={() => openModDetail(item, "featured")}>
            <span className="tile__icon">{item.iconUrl ? <img src={item.iconUrl} alt="" /> : item.name.slice(0, 1)}</span>
            <span className="tile__body">
              <span className="tile__name">{item.name}</span>
              <span className="tile__desc">{item.desc}</span>
              <span className="tile__meta"><span>{item.dl} downloads</span>{item.author && <span>by {item.author}</span>}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ── Discover page ─────────────────────────────────────────────────
export function DiscoverPage() {
  const { setPage, filterState, setFilterState } = useStore();
  const categories = [
    { icon: "⚙️", name: "Technology", page: "mods", category: "technology" },
    { icon: "🔮", name: "Magic", page: "mods", category: "magic" },
    { icon: "⚔️", name: "Adventure", page: "mods", category: "adventure" },
    { icon: "🏗️", name: "Decoration", page: "mods", category: "decoration" },
    { icon: "🌾", name: "Food", page: "mods", category: "food" },
    { icon: "🌍", name: "World generation", page: "mods", category: "worldgen" },
    { icon: "🎨", name: "Resource packs", page: "resourcepacks" },
    { icon: "🌅", name: "Shaders", page: "shaders" },
    { icon: "📦", name: "Modpacks", page: "modpacks" },
  ];
  return (
    <div className="page" id="pg-discover">
      <div className="page-hero"><h1>Discover</h1><p>Explore mods, shaders and resource packs from Modrinth.</p></div>
      <div className="cat-grid">
        {categories.map((category) => (
          <button key={category.name} type="button" className="cat-card" onClick={() => {
            setFilterState({ ...filterState, cats: category.category ? [category.category] : [] });
            setPage(category.page as any);
          }}>
            <span className="cat-card__icon" aria-hidden="true">{category.icon}</span>
            <span className="cat-card__name">{category.name}</span>
            <span className="cat-card__arrow" aria-hidden="true">→</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ── Settings page ────────────────────────────────────────────────
const ACCENT_SWATCHES = ["#4f9a52", "#5b8fd6", "#c47a4a", "#8b7bd8", "#4f9a9a", "#c2a04a", "#c2605a", "#5f9e6f"];

export function SettingsPage() {
  const {
    ram, setRam, accentColor, setAccentColor, compactMode, setCompactMode, perPage, setPerPage,
    gameDir, setGameDir, titlebarLayout, setTitlebarLayout, titlebarControlsStyle, setTitlebarControlsStyle,
    defaultLoader, setDefaultLoader, toast,
  } = useStore();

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
      const { open } = await import("@tauri-apps/plugin-dialog");
      const selected = await open({ directory: true, multiple: false, title: "Select Minecraft directory" });
      if (selected) {
        setGameDir(selected as string);
        toast("Game directory updated", "success");
      }
    } catch (err) {
      console.error("Failed to select directory:", err);
      toast("Failed to select directory", "warn");
    }
  }

  return (
    <div className="page settings-page" id="pg-settings">
      <div className="settings-grid">
        <section className="panel">
          <div className="panel__head">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2Z" />
            </svg>
            Game location
          </div>
          <div className="panel__body">
            <div className="setting-row">
              <div className="setting-row__label">
                Minecraft directory
                <div className="setting-row__sub mono" style={{ wordBreak: "break-all" }}>
                  {gameDir || "Default (application data directory)"}
                </div>
              </div>
              <div className="setting-row__control" style={{ display: "flex", gap: 6 }}>
                <button className="btn btn-ghost btn-sm" type="button" onClick={selectGameDir}>Browse</button>
                {gameDir && (
                  <button
                    className="btn btn-ghost btn-sm"
                    type="button"
                    onClick={() => { setGameDir(null); toast("Reset to default location", "info"); }}
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel__head">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
            </svg>
            Instance defaults
          </div>
          <div className="panel__body">
            <div className="setting-row">
              <div className="setting-row__label">
                Default mod loader
                <div className="setting-row__sub">Used when creating new instances</div>
              </div>
              <div className="segmented">
                {["Fabric", "Forge", "NeoForge", "Quilt", "Vanilla"].map((loader) => (
                  <button
                    key={loader}
                    type="button"
                    className={`seg-btn${defaultLoader === loader ? " active" : ""}`}
                    onClick={() => { setDefaultLoader(loader); toast(`Default loader set to ${loader}`, "success"); }}
                  >
                    {loader}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel__head">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
              <circle cx={12} cy={12} r={9} /><path d="M3.5 9h17M3.5 15h17M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
            </svg>
            Content source
          </div>
          <div className="panel__body">
            <div className="setting-row">
              <div className="setting-row__label">
                API source
                <div className="setting-row__sub">Content is provided by Modrinth</div>
              </div>
              <span className="project-chip">Modrinth API</span>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel__head">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
              <circle cx={12} cy={12} r={9} /><circle cx={12} cy={12} r={3} />
            </svg>
            Appearance
          </div>
          <div className="panel__body">
            <div className="setting-row">
              <div className="setting-row__label">
                Accent colour
                <div className="setting-row__sub">Used for Play buttons and highlights</div>
              </div>
              <div className="swatches">
                {ACCENT_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Accent ${c}`}
                    className={`swatch${accentColor === c ? " active" : ""}`}
                    style={{ background: c }}
                    onClick={() => { setAccentColor(c); toast("Accent colour updated", "success"); }}
                  />
                ))}
              </div>
            </div>

            <div className="setting-row">
              <div className="setting-row__label">
                Compact sidebar
                <div className="setting-row__sub">Hide the labels, keep the icons</div>
              </div>
              <label className="toggle">
                <input type="checkbox" checked={compactMode} onChange={(e) => setCompactMode(e.target.checked)} />
                <span className="toggle-slider" />
              </label>
            </div>

            <div className="setting-row">
              <div className="setting-row__label">
                Window controls
                <div className="setting-row__sub">Which side the titlebar buttons sit on</div>
              </div>
              <div className="segmented">
                {(["left", "right"] as const).map((side) => (
                  <button
                    key={side}
                    type="button"
                    className={`seg-btn${titlebarLayout === side ? " active" : ""}`}
                    onClick={() => { setTitlebarLayout(side); toast(`Window controls moved to the ${side}`, "success"); }}
                  >
                    {side === "left" ? "Left" : "Right"}
                  </button>
                ))}
              </div>
            </div>

            <div className="setting-row">
              <div className="setting-row__label">
                Controls style
                <div className="setting-row__sub">Dots or standard icon buttons</div>
              </div>
              <div className="segmented">
                {(["dots", "buttons"] as const).map((style) => (
                  <button
                    key={style}
                    type="button"
                    className={`seg-btn${titlebarControlsStyle === style ? " active" : ""}`}
                    onClick={() => { setTitlebarControlsStyle(style); toast(`${style === "dots" ? "Dots" : "Buttons"} enabled`, "success"); }}
                  >
                    {style === "dots" ? "Dots" : "Buttons"}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel__head">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
              <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8Z" />
            </svg>
            Performance
          </div>
          <div className="panel__body">
            <div className="setting-row">
              <div className="setting-row__label">
                Default RAM
                <div className="setting-row__sub">{(ram / 1024).toFixed(1)} GB of {Math.round(maxRamMb / 1024)} GB</div>
              </div>
              <div className="range-wrap">
                <input
                  type="range"
                  className="range-input"
                  min={512}
                  max={maxRamMb}
                  step={512}
                  value={ram}
                  onChange={(e) => setRam(+e.target.value)}
                />
                <span className="range-val">{(ram / 1024).toFixed(1)} GB</span>
              </div>
            </div>
            <div className="setting-row">
              <div className="setting-row__label">
                API cache
                <div className="setting-row__sub">Force fresh data from Modrinth</div>
              </div>
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => { clearApiCache(); toast("Cache cleared", "success"); }}>
                Clear
              </button>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel__head">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 6h16M4 12h16M4 18h10" />
            </svg>
            Browse &amp; pagination
          </div>
          <div className="panel__body">
            {([["mods", "Mods per page"], ["rp", "Resource packs per page"], ["shaders", "Shaders per page"], ["modpacks", "Modpacks per page"]] as [keyof typeof perPage, string][]).map(([k, label]) => (
              <div key={k} className="setting-row">
                <div className="setting-row__label">{label}</div>
                <select
                  className="form-select"
                  style={{ width: 140 }}
                  value={perPage[k]}
                  onChange={(e) => setPerPage({ [k]: e.target.value === "auto" ? "auto" : +e.target.value })}
                >
                  <option value="auto">Auto</option>
                  {[10, 20, 25, 40, 50].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
            ))}
          </div>
        </section>

        <section className="panel">
          <div className="panel__head">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
              <circle cx={12} cy={12} r={9} /><path d="M12 8v.01M12 11v5" />
            </svg>
            About
          </div>
          <div className="panel__body">
            <div className="setting-row">
              <div className="setting-row__label">
                MLauncher
                <div className="setting-row__sub">Minecraft instance manager powered by Modrinth</div>
              </div>
              <span className="mono" style={{ fontSize: 12, color: "var(--text-3)" }}>v1.0.0</span>
            </div>
            <div className="setting-row">
              <div className="setting-row__label">Built with</div>
              <span className="muted" style={{ fontSize: 12 }}>Tauri · React · Zustand</span>
            </div>
          </div>
        </section>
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

  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);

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

  async function resolveSkinUrl(username: string, token: string) {
    try {
      const skinResp = await fetch(`https://auth.tlauncher.org/textures/${username}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (skinResp.ok) {
        const skinData = await skinResp.json();
        const url = skinData?.SKIN?.url ?? skinData?.textures?.SKIN?.url;
        if (url) return url as string;
      }
    } catch { /* fall through to the direct png */ }
    return `https://auth.tlauncher.org/skin/fileservice/skins/skin_${username.toLowerCase()}.png`;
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
      const skinUrl = await resolveSkinUrl(result.username, result.access_token);
      setAccount({
        type: authServer === "tlauncher" ? "tlauncher" : "elyby",
        username: result.username,
        uuid: result.uuid,
        accessToken: result.access_token,
        email: loginEmail.trim(),
        skinUrl,
      });
      resetForms();
      toast(`Вошли как ${result.username}`, "success");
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
      const skinUrl = await resolveSkinUrl(result.username, result.access_token);
      setAccount({
        type: authServer === "tlauncher" ? "tlauncher" : "elyby",
        username: result.username,
        uuid: result.uuid,
        accessToken: result.access_token,
        email: regEmail.trim(),
        skinUrl,
      });
      resetForms();
      toast(`Аккаунт создан — вошли как ${result.username}`, "success");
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

  const accountLabel = account
    ? account.type === "tlauncher" ? "TLauncher" : "Ely.by"
    : "Offline account";

  return (
    <div className="page profile-page" id="pg-profile">
      <div className="profile-wrap">
        <div className="profile-card">
          <div className="profile-card__avatar">
            {account?.skinUrl ? (
              <div
                style={{
                  width: "100%",
                  height: "100%",
                  backgroundImage: `url(${account.skinUrl})`,
                  backgroundRepeat: "no-repeat",
                  backgroundSize: "576px 576px",
                  backgroundPosition: "-72px -72px",
                  imageRendering: "pixelated",
                }}
                onError={(e) => {
                  const el = e.currentTarget as HTMLDivElement;
                  el.style.backgroundImage = "none";
                  el.textContent = avatarLetter;
                }}
              />
            ) : avatarLetter}
          </div>

          <div className="profile-card__info">
            <div className="profile-card__name">{displayName}</div>
            <div className="profile-card__meta">
              <span className="project-chip">{accountLabel}</span>
            </div>
          </div>

          {account && (
            <button className="btn btn-ghost btn-sm" type="button" onClick={handleLogout}>Выйти</button>
          )}
        </div>

        {!account && (
          <div className="panel" style={{ marginTop: 12 }}>
            {!showLogin ? (
              <div className="panel__body" style={{ alignItems: "center", textAlign: "center", padding: 28 }}>
                <div className="profile-card__name" style={{ fontSize: 15 }}>Войдите в аккаунт</div>
                <p className="panel__hint" style={{ maxWidth: "40ch", lineHeight: 1.55 }}>
                  Поддерживаются аккаунты TLauncher и Ely.by. Аккаунт нужен для игры с друзьями по сети.
                </p>
                <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                  <button className="btn btn-primary btn-sm" type="button" onClick={() => { setAuthTab("login"); setShowLogin(true); }}>
                    Войти
                  </button>
                  <button className="btn btn-ghost btn-sm" type="button" onClick={() => { setAuthTab("register"); setShowLogin(true); }}>
                    Создать аккаунт
                  </button>
                </div>
              </div>
            ) : (
              <div className="panel__body">
                <div className="segmented" style={{ marginBottom: 4 }}>
                  {(["login", "register"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`seg-btn${authTab === t ? " active" : ""}`}
                      onClick={() => setAuthTab(t)}
                    >
                      {t === "login" ? "Войти" : "Регистрация"}
                    </button>
                  ))}
                </div>

                <div>
                  <label className="field-label">Тип аккаунта</label>
                  <div className="segmented">
                    {(["tlauncher", "elyby"] as const).map((srv) => (
                      <button
                        key={srv}
                        type="button"
                        className={`seg-btn${authServer === srv ? " active" : ""}`}
                        onClick={() => setAuthServer(srv)}
                      >
                        {srv === "tlauncher" ? "TLauncher" : "Ely.by"}
                      </button>
                    ))}
                  </div>
                </div>

                {authTab === "login" ? (
                  <>
                    <div>
                      <label className="field-label">Логин</label>
                      <input
                        type="text"
                        className="form-input"
                        placeholder={authServer === "tlauncher" ? "Никнейм TLauncher" : "Email от Ely.by"}
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && handleTlLogin()}
                        style={{ width: "100%" }}
                      />
                    </div>
                    <div>
                      <label className="field-label">Пароль</label>
                      <input
                        type="password"
                        className="form-input"
                        placeholder="Пароль"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && handleTlLogin()}
                        style={{ width: "100%" }}
                      />
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button className="btn btn-primary" type="button" onClick={handleTlLogin} disabled={loginLoading} style={{ flex: 1 }}>
                        {loginLoading ? "Вход…" : "Войти"}
                      </button>
                      <button className="btn btn-ghost" type="button" onClick={resetForms} disabled={loginLoading}>Отмена</button>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <label className="field-label">Никнейм</label>
                      <input
                        type="text"
                        className="form-input"
                        placeholder="Только латиница"
                        value={regUsername}
                        onChange={(e) => setRegUsername(e.target.value)}
                        style={{ width: "100%" }}
                      />
                    </div>
                    <div>
                      <label className="field-label">Email</label>
                      <input
                        type="email"
                        className="form-input"
                        placeholder="you@example.com"
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        style={{ width: "100%" }}
                      />
                    </div>
                    <div>
                      <label className="field-label">Пароль</label>
                      <input
                        type="password"
                        className="form-input"
                        placeholder="Минимум 6 символов"
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        style={{ width: "100%" }}
                      />
                    </div>
                    <div>
                      <label className="field-label">Повторите пароль</label>
                      <input
                        type="password"
                        className="form-input"
                        placeholder="Ещё раз"
                        value={regPassword2}
                        onChange={(e) => setRegPassword2(e.target.value)}
                        style={{
                          width: "100%",
                          borderColor: regPassword2 && regPassword !== regPassword2 ? "var(--danger)" : undefined,
                        }}
                      />
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button className="btn btn-primary" type="button" onClick={handleTlRegister} disabled={regLoading} style={{ flex: 1 }}>
                        {regLoading ? "Создание…" : "Создать аккаунт"}
                      </button>
                      <button className="btn btn-ghost" type="button" onClick={resetForms} disabled={regLoading}>Отмена</button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

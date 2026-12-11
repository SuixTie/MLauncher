import React, { useEffect, useRef, useState } from "react";
import { useStore } from "../store";

const ALL_PAGES = [
  { id: "home", label: "Home", sub: "Dashboard & recent activity" },
  { id: "instances", label: "Instances", sub: "Your Minecraft instances" },
  { id: "mods", label: "Mods", sub: "Browse & install mods from Modrinth" },
  { id: "resourcepacks", label: "Resource Packs", sub: "Browse resource packs" },
  { id: "shaders", label: "Shaders", sub: "Browse shaders" },
  { id: "modpacks", label: "Modpacks", sub: "Browse & install modpacks" },
  { id: "updates", label: "Updates", sub: "Check for mod updates" },
  { id: "history", label: "History", sub: "Recent installs and actions" },
  { id: "discover", label: "Discover", sub: "Browse categories" },
  { id: "settings", label: "Settings", sub: "Preferences and appearance" },
  { id: "profile", label: "Profile", sub: "Your player profile" },
];

export default function Spotlight() {
  const { spotlightOpen, setSpotlightOpen, setPage, instances, setSelectedInstId, setEditInstId } = useStore();
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // Ctrl+K global handler
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyK") { e.preventDefault(); setSpotlightOpen(!spotlightOpen); }
      if (e.key === "Escape" && spotlightOpen) setSpotlightOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [spotlightOpen]);

  useEffect(() => {
    if (spotlightOpen) { setQuery(""); setActiveIdx(0); setTimeout(() => inputRef.current?.focus(), 40); }
  }, [spotlightOpen]);

  if (!spotlightOpen) return null;

  const q = query.trim().toLowerCase();

  interface ResultItem { key: string; icon: React.ReactNode; name: string; sub: string; action: () => void; }
  const sections: { label: string; items: ResultItem[] }[] = [];

  // Instances
  const matchInsts = instances.filter((i) => !q || [i.name, i.version, i.loader, ...i.tags].join(" ").toLowerCase().includes(q)).slice(0, 5);
  if (matchInsts.length) sections.push({
    label: "Instances",
    items: matchInsts.map((inst) => ({
      key: "inst-" + inst.id,
      icon: null,
      name: inst.name,
      sub: `${inst.version} · ${inst.loader} · ${inst.installedMods.length} mods`,
      action: () => { setSelectedInstId(inst.id); setPage("instances"); setSpotlightOpen(false); },
    })),
  });

  // Installed mods (2+ chars)
  if (q.length >= 2) {
    const seen = new Set<string>();
    const modItems: ResultItem[] = [];
    instances.forEach((inst) => inst.installedMods.forEach((m) => {
      if (!seen.has(m.id) && m.name.toLowerCase().includes(q)) {
        seen.add(m.id);
        modItems.push({
          key: "mod-" + m.id,
          icon: null,
          name: m.name,
          sub: `Installed in ${inst.name} · v${m.ver ?? "latest"}`,
          action: () => { setSelectedInstId(inst.id); setEditInstId(inst.id, "instances"); setPage("instance-edit"); setSpotlightOpen(false); },
        });
      }
    }));
    if (modItems.length) sections.push({ label: "Installed Mods", items: modItems.slice(0, 5) });
  }

  // Pages
  const matchPages = ALL_PAGES.filter((p) => !q || p.label.toLowerCase().includes(q) || p.sub.toLowerCase().includes(q)).slice(0, 6);
  if (matchPages.length) sections.push({
    label: "Pages",
    items: matchPages.map((p) => ({
      key: "page-" + p.id,
      icon: null,
      name: p.label,
      sub: p.sub,
      action: () => { setPage(p.id); setSpotlightOpen(false); },
    })),
  });

  const allItems = sections.flatMap((s) => s.items);

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); setActiveIdx((i) => Math.min(i + 1, allItems.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActiveIdx((i) => Math.max(i - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); (allItems[activeIdx] ?? allItems[0])?.action(); }
    else if (e.key === "Escape") { setSpotlightOpen(false); }
  }

  let idx = 0;

  return (
    <div id="spotlightOverlay" className="open" onClick={(e) => { if (e.target === e.currentTarget) setSpotlightOpen(false); }}>
      <div id="spotlightBox">
        <input
          ref={inputRef}
          id="spotlightInput"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setActiveIdx(0); }}
          onKeyDown={onKey}
          placeholder="Search instances, mods, pages…"
          autoComplete="off" spellCheck={false}
        />
        <div id="spotlightResults">
          {sections.length === 0 && q
            ? <div className="sl-empty">No results for "<b>{q}</b>"</div>
            : sections.map((sec) => (
              <div key={sec.label} className="sl-section">
                <div className="sl-section-label">{sec.label}</div>
                {sec.items.map((item) => {
                  const i = idx++;
                  return (
                    <div key={item.key} className={`sl-item${i === activeIdx ? " active" : ""}`} onClick={item.action} onMouseEnter={() => setActiveIdx(i)}>

                      <div className="sl-item-info">
                        <div className="sl-item-name">{item.name}</div>
                        <div className="sl-item-sub">{item.sub}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))
          }
        </div>
        <div className="sl-footer">
          <span className="sl-footer-hint"><kbd>↑↓</kbd> navigate</span>
          <span className="sl-footer-hint"><kbd>↵</kbd> open</span>
          <span className="sl-footer-hint"><kbd>Esc</kbd> close</span>
        </div>
      </div>
    </div>
  );
}
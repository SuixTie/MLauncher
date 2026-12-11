import React, { useState, useEffect, useRef } from "react";
import ReactDOM from "react-dom";

const SORT_OPTS = [
  { val: "downloads", label: "Downloads", icon: "↓" },
  { val: "follows", label: "Followers", icon: "♡" },
  { val: "newest", label: "Newest", icon: "↑" },
  { val: "updated", label: "Updated", icon: "↻" },
];

const VERSION_LIST = [
  "1.21.11","1.21.10","1.21.9","1.21.8","1.21.7","1.21.6","1.21.5","1.21.4","1.21.3","1.21.2","1.21.1","1.21",
  "1.20.6","1.20.5","1.20.4","1.20.3","1.20.2","1.20.1","1.20",
  "1.19.4","1.19.3","1.19.2","1.19.1","1.19",
  "1.18.2","1.18.1","1.18",
  "1.17.1","1.17",
  "1.16.5","1.16.4","1.16.3","1.16.2","1.16.1","1.16",
  "1.15.2","1.15.1","1.15",
  "1.14.4","1.14.3","1.14.2","1.14.1","1.14",
  "1.13.2","1.13.1","1.13",
  "1.12.2","1.12.1","1.12",
  "1.11.2","1.11.1","1.11",
  "1.10.2","1.10.1","1.10",
  "1.9.4","1.9.3","1.9.2","1.9.1","1.9",
  "1.8.9","1.8.8","1.8.7","1.8.6","1.8.5","1.8.4","1.8.3","1.8.2","1.8.1","1.8",
  "1.7.10","1.7.9","1.7.8","1.7.7","1.7.6","1.7.5","1.7.4","1.7.2",
  "1.6.4","1.6.2","1.6.1",
  "1.5.2","1.5.1",
  "1.4.7","1.4.6","1.4.5","1.4.4","1.4.2",
  "1.3.2","1.3.1",
  "1.2.5","1.2.4","1.2.3","1.2.2","1.2.1",
  "1.1","1.0",
];

const LOADER_CHIPS = [
  { val: "fabric", cls: "purple" },
  { val: "forge", cls: "orange" },
  { val: "neoforge", cls: "orange" },
  { val: "quilt", cls: "blue" },
];
const CAT_CHIPS = ["performance","technology","magic","adventure","utility","worldgen","decoration","rpg","food","storage","library","multiplayer"];

function VersionDropdown({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 0 });
  const triggerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  function openList() {
    if (!triggerRef.current) return;
    const r = triggerRef.current.getBoundingClientRect();
    setPos({ top: r.bottom + 4, left: r.left, width: r.width });
    setOpen(o => !o);
  }

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      const t = e.target as Node;
      if (
        listRef.current && !listRef.current.contains(t) &&
        triggerRef.current && !triggerRef.current.contains(t)
      ) setOpen(false);
    }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const el = listRef.current.querySelector('[data-selected="true"]') as HTMLElement | null;
    if (el) el.scrollIntoView({ block: 'center' });
  }, [open]);

  const options = ["Any", ...VERSION_LIST];

  const portal = open ? ReactDOM.createPortal(
    <div ref={listRef} style={{
      position: 'fixed', top: pos.top, left: pos.left, width: pos.width,
      zIndex: 99999, background: 'var(--bg-surface)', border: '1px solid var(--border)',
      borderRadius: 8, boxShadow: '0 8px 32px rgba(0,0,0,.5)',
      maxHeight: 260, overflowY: 'auto',
    }}>
      {options.map((v) => (
        <div
          key={v}
          data-selected={v === value ? 'true' : 'false'}
          onClick={() => { onChange(v); setOpen(false); }}
          style={{
            padding: '7px 12px', fontSize: 13, cursor: 'pointer',
            background: v === value ? 'var(--accent)' : 'transparent',
            color: v === value ? '#000' : 'var(--text-primary)',
            fontWeight: v === value ? 600 : 400,
            transition: 'background .1s',
          }}
          onMouseEnter={(e) => { if (v !== value) (e.currentTarget as HTMLElement).style.background = 'var(--bg-overlay)'; }}
          onMouseLeave={(e) => { if (v !== value) (e.currentTarget as HTMLElement).style.background = 'transparent'; }}
        >
          {v}
        </div>
      ))}
    </div>,
    document.body
  ) : null;

  return (
    <div style={{ position: 'relative' }}>
      <div
        ref={triggerRef}
        onClick={openList}
        className="form-select"
        style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between', userSelect: 'none' }}
      >
        <span>{value}</span>
        <svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}
          style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .15s', flexShrink: 0 }}>
          <polyline points="6 9 12 15 18 9"/>
        </svg>
      </div>
      {portal}
    </div>
  );
}

export interface FilterState {
  sort: string;
  versions: string[];
  loaders: string[];
  cats: string[];
}

interface FilterPanelProps {
  open: boolean;
  onClose: () => void;
  state: FilterState;
  onChange: (s: FilterState) => void;
  type?: "mod" | "rp" | "shader" | "modpack";
}

export default function FilterPanel({ open, onClose, state, onChange, type = "mod" }: FilterPanelProps) {
  function toggleArr(arr: string[], val: string) {
    return arr.includes(val) ? arr.filter((v) => v !== val) : [...arr, val];
  }

  const selectedVersion = state.versions[0] ?? "Any";

  function handleVersionChange(v: string) {
    onChange({ ...state, versions: v === "Any" ? [] : [v] });
  }

  const activeCount =
    state.versions.length +
    state.loaders.length +
    state.cats.length +
    (state.sort !== "downloads" ? 1 : 0);

  return (
    <>
      <div className={`filter-panel-overlay${open ? " open" : ""}`} onClick={onClose} />
      <div className={`filter-panel${open ? " open" : ""}`}>
        <div className="fp-header">
          <div className="fp-title">
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
            </svg>
            Filters
            <span className={`fp-active-count${activeCount > 0 ? " show" : ""}`}>{activeCount}</span>
          </div>
          <div className="fp-close" onClick={onClose}>✕</div>
        </div>

        <div className="fp-body">
          <div className="fp-section">
            <div className="fp-section-label">Sort By</div>
            <div className="fp-sort-opts">
              {SORT_OPTS.map((s) => (
                <div key={s.val} className={`fp-sort-opt${state.sort === s.val ? " on" : ""}`} onClick={() => onChange({ ...state, sort: s.val })}>
                  <span>{s.icon}</span> {s.label} <div className="fp-radio" />
                </div>
              ))}
            </div>
          </div>

          {type !== "shader" && (
            <>
              <div className="fp-divider" />
              <div className="fp-section">
                <div className="fp-section-label">Minecraft Version</div>
                <VersionDropdown value={selectedVersion} onChange={handleVersionChange} />
              </div>
            </>
          )}

          {type === "shader" && (
            <>
              <div className="fp-divider" />
              <div className="fp-section">
                <div className="fp-section-label">Performance</div>
                <div className="fp-chips">
                  <div
                    className={`fp-chip green${state.cats.length === 0 ? " on" : ""}`}
                    onClick={() => onChange({ ...state, cats: [] })}
                  >All</div>
                  {(["Potato","Low-End","Mid-Range","High-End"] as const).map((cat) => (
                    <div
                      key={cat}
                      className={`fp-chip green${state.cats[0] === cat ? " on" : ""}`}
                      onClick={() => onChange({ ...state, cats: [cat] })}
                    >
                      {cat}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {(type === "mod" || type === "modpack") && (
            <>
              <div className="fp-divider" />
              <div className="fp-section">
                <div className="fp-section-label">Mod Loader</div>
                <div className="fp-chips">
                  {LOADER_CHIPS.map((l) => (
                    <div
                      key={l.val}
                      className={`fp-chip ${l.cls}${state.loaders.includes(l.val) ? " on" : ""}`}
                      onClick={() => onChange({ ...state, loaders: toggleArr(state.loaders, l.val) })}
                    >
                      {l.val}
                    </div>
                  ))}
                </div>
              </div>
              <div className="fp-section">
                <div className="fp-section-label">Category</div>
                <div className="fp-chips">
                  {CAT_CHIPS.map((c) => (
                    <div
                      key={c}
                      className={`fp-chip${state.cats.includes(c) ? " on" : ""}`}
                      onClick={() => onChange({ ...state, cats: toggleArr(state.cats, c) })}
                    >
                      {c}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="fp-footer">
          <button className="btn btn-primary" style={{ flex: 1 }} onClick={onClose}>Apply Filters</button>
          <button className="btn btn-ghost" onClick={() => onChange({ sort: "downloads", versions: [], loaders: [], cats: [] })}>Reset</button>
        </div>
      </div>
    </>
  );
}

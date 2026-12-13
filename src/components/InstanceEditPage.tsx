import React, { useState, useEffect, useCallback, useRef } from "react";
import { useStore, Instance } from "../store";
import { listen } from '@tauri-apps/api/event';
import { syncModsFromFolder } from "../utils/modSearch";
import { getSystemMemoryMb, maxAllocatableRamMb, ramPresetsMb } from "../utils/systemMemory";

const LOADERS = [
  { id: "Fabric",   color: "#8b5cf6", icon: "🧵" },
  { id: "Forge",    color: "#f16c37", icon: "🔨" },
  { id: "NeoForge", color: "#f16c37", icon: "🆕" },
  { id: "Quilt",    color: "#4f8ef7", icon: "🪡" },
  { id: "Vanilla",  color: "#1bd96a", icon: "⬜" },
];
const MC_VERSIONS = [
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
  "1.1",
  "1.0",
];
const ICON_OPTS: never[] = []; // No preset icons available
const COLORS = ["#1bd96a","#4f8ef7","#f16c37","#8b5cf6","#00c4b4","#febc2e","#f25252","#28c840","#e879f9","#06b6d4"];
const TAGS_OPT = ["Survival","Tech","Magic","Adventure","Hardcore","Creative","Modded","Vanilla","PvP","RPG","Skyblock","Dungeon","Exploration","Building","Farming","Automation","Kitchen Sink","Expert","Lite","Story","Horror","Sci-Fi","Medieval","Space","Pixelmon","SkyWars","UHC","Anarchy","Semi-Vanilla","Multiplayer","Singleplayer","Optimization","Aesthetic"];
const PAL = ["#1bd96a","#4f8ef7","#f16c37","#8b5cf6","#00c4b4","#febc2e","#f25252","#28c840"];
function pal(id: string) { return PAL[(id.charCodeAt(0) + (id.charCodeAt(1) || 0)) % PAL.length]; }

type CompatibilityStatus = "compatible" | "incompatible" | "unknown";

interface CompatibilityCheckItem {
  mod: Instance["installedMods"][number];
  status: CompatibilityStatus;
  suggestedVersion?: string;
  suggestedLoader?: string;
  reason?: string;
  /** True when the mod file needs to be re-downloaded for the new MC version/loader */
  needsFileUpdate?: boolean;
}

interface CompatibilityDialogState {
  checking: boolean;
  previousVersion: string;
  previousLoader: string;
  targetVersion: string;
  targetLoader: string;
  results: CompatibilityCheckItem[];
}

function compareMcVersions(v1: string, v2: string): number {
  const a = v1.split('.').map((n) => parseInt(n, 10) || 0);
  const b = v2.split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(a.length, b.length);

  for (let i = 0; i < len; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

function isGameVersionStrictlyCompatible(gameVersion: string, targetVersion: string): boolean {
  const v = gameVersion.trim();
  if (!v) return false;

  if (v === targetVersion) return true;

  if (v.endsWith('+')) {
    const base = v.slice(0, -1).trim();
    if (!base) return false;
    return compareMcVersions(targetVersion, base) >= 0;
  }

  if (v.includes('-')) {
    const [minRaw, maxRaw] = v.split('-');
    const min = minRaw?.trim();
    const max = maxRaw?.trim();
    if (!min || !max) return false;
    return compareMcVersions(targetVersion, min) >= 0 && compareMcVersions(targetVersion, max) <= 0;
  }

  return false;
}

function findStrictCompatibleVersion(versions: any[], targetLoader: string, targetVersion: string): any | null {
  if (!Array.isArray(versions) || versions.length === 0) return null;

  const loaderNeedle = targetLoader.toLowerCase();

  const strict = versions.filter((v: any) => {
    const loaders: string[] = (v.loaders ?? []).map((l: string) => l.toLowerCase());
    const gameVersions: string[] = v.game_versions ?? [];

    if (!loaders.includes(loaderNeedle)) return false;
    if (!Array.isArray(gameVersions) || gameVersions.length === 0) return false;

    return gameVersions.some((gv) => isGameVersionStrictlyCompatible(String(gv), targetVersion));
  });

  if (strict.length === 0) return null;

  // Score each version: prefer versions that are purpose-built for targetVersion.
  // A version that lists only ["1.20.2"] is a better match than one listing
  // ["1.20.2", "1.20.3", "1.20.4"] — the latter may have runtime requirements
  // that exceed targetVersion (e.g. GeckoLib listing 1.20.2 but requiring >=1.20.4).
  const scored = strict.map((v: any) => {
    const gameVersions: string[] = v.game_versions ?? [];
    let score = 0;

    // Exact-only match: the version supports exactly targetVersion (and nothing newer)
    const hasExact = gameVersions.includes(targetVersion);
    const hasNewer = gameVersions.some(
      (gv) => compareMcVersions(String(gv), targetVersion) > 0
    );

    if (hasExact && !hasNewer) score += 1000; // purpose-built for this MC version
    else if (hasExact) score += 500;          // supports this version among others

    // Prefer fewer supported game versions (more targeted release)
    score -= gameVersions.length;

    // Tiebreak: newer release date
    score += new Date(v.date_published ?? 0).getTime() / 1e13;

    return { v, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0].v;
}

// ── Editable colour card ─────────────────────────────────────────
function EditableColorCard({ label, display, nums, units, onApply }:
  { label: string; display: string; nums: number[]; units: string[]; onApply: (vals: string[]) => void }
) {
  const [draft, setDraft] = useState<string | null>(null);
  const originalRef = useRef<string>(display);
  const mono = "'JetBrains Mono',monospace";

  function commit(val: string) {
    if (val !== originalRef.current) {
      const parts = val.split(',').map(s => s.trim().replace(/[°%]/g, ''));
      if (parts.length === nums.length) onApply(parts);
    }
    setDraft(null);
  }

  return (
    <div style={{ background:'var(--bg-raised)', border:'1px solid var(--border)', borderRadius:7, padding:'5px 7px', minWidth:0 }}>
      <div style={{ fontSize:9, color:'var(--text-muted)', fontWeight:700, marginBottom:3, fontFamily:mono }}>{label}</div>
      <input
        value={draft !== null ? draft : display}
        onChange={e => setDraft(e.target.value)}
        onFocus={e => { originalRef.current = display; setDraft(display); e.currentTarget.select(); }}
        onBlur={e => commit(e.currentTarget.value)}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setDraft(null); e.currentTarget.blur(); } }}
        style={{
          width:'100%', background:'none', border:'none', outline:'none', padding:0,
          fontSize:10, color:'var(--text-primary)', fontFamily:mono,
          whiteSpace:'nowrap', cursor:'text',
        }}
      />
    </div>
  );
}

// ── Colour Picker ────────────────────────────────────────────────
import ReactDOM from 'react-dom';

function hexToHsv(hex: string): [number, number, number] {
  const r = parseInt(hex.slice(1,3),16)/255, g = parseInt(hex.slice(3,5),16)/255, b = parseInt(hex.slice(5,7),16)/255;
  const max = Math.max(r,g,b), min = Math.min(r,g,b), d = max-min;
  let h = 0;
  if (d) {
    if (max===r) h=((g-b)/d+6)%6;
    else if (max===g) h=(b-r)/d+2;
    else h=(r-g)/d+4;
    h = h/6;
  }
  return [h, max===0?0:d/max, max];
}
function hsvToHex(h: number, s: number, v: number): string {
  const f=(n:number)=>{const k=(n+h*6)%6;return v-v*s*Math.max(0,Math.min(k,4-k,1));};
  const r=f(5),g=f(3),b=f(1);
  return '#'+[r,g,b].map(x=>Math.round(x*255).toString(16).padStart(2,'0')).join('');
}
function isValidHex(h: string) { return /^#[0-9a-fA-F]{6}$/.test(h); }

function ColourPicker({ value, onChange, presets }: { value: string; onChange: (c: string) => void; presets: string[] }) {
  // h is stored separately so it never gets clobbered when s/v go to 0/1 (edges)
  const initHsv = isValidHex(value) ? hexToHsv(value) : [0.33, 0.99, 0.85] as [number,number,number];
  const [h, setH] = useState(initHsv[0]);
  const [s, setS] = useState(initHsv[1]);
  const [v, setV] = useState(initHsv[2]);
  const [hexInput, setHexInput] = useState(value);
  const [open, setOpen] = useState(false);
  const [popPos, setPopPos] = useState({ top: 0, left: 0, width: 560 });
  const triggerRef = useRef<HTMLDivElement>(null);
  const gradRef = useRef<HTMLDivElement>(null);
  const hueRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  // sync external value → internal state (only when value changes from outside)
  const prevValue = useRef(value);
  useEffect(() => {
    if (value !== prevValue.current && isValidHex(value)) {
      const [nh, ns, nv] = hexToHsv(value);
      // only update h if it's a "real" colour (not a grey/black/white edge case)
      if (ns > 0.05 && nv > 0.05) setH(nh);
      setS(ns);
      setV(nv);
      setHexInput(value);
      prevValue.current = value;
    }
  }, [value]);

  // close on outside click
  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      const t = e.target as Node;
      if (
        popRef.current && !popRef.current.contains(t) &&
        triggerRef.current && !triggerRef.current.contains(t)
      ) setOpen(false);
    }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  function calcPos() {
    if (!triggerRef.current) return;
    const r = triggerRef.current.getBoundingClientRect();
    // responsive width: 90% of window, min 300, max 560
    const popW = Math.min(560, Math.max(300, Math.floor(window.innerWidth * 0.9)));
    // use real height if popover is mounted, otherwise estimate
    const popH = popRef.current ? popRef.current.offsetHeight : 340;
    let top = r.bottom + 6;
    let left = r.left;
    // prefer below; flip above only if there's not enough room below AND enough room above
    if (r.bottom + popH + 6 > window.innerHeight && r.top - popH - 6 > 0) {
      top = r.top - popH - 6;
    }
    if (left + popW > window.innerWidth) left = window.innerWidth - popW - 8;
    if (left < 8) left = 8;
    setPopPos({ top, left, width: popW });
  }

  function openPicker() {
    calcPos();
    setOpen(o => !o);
  }

  // recalc once popover is mounted so we have its real height
  useEffect(() => {
    if (open) calcPos();
  }, [open]);

  // reposition on scroll/resize while open
  useEffect(() => {
    if (!open) return;
    window.addEventListener('scroll', calcPos, true);
    window.addEventListener('resize', calcPos);
    return () => {
      window.removeEventListener('scroll', calcPos, true);
      window.removeEventListener('resize', calcPos);
    };
  }, [open]);

  const commit = useCallback((nh: number, ns: number, nv: number) => {
    const hex = hsvToHex(nh, ns, nv);
    setHexInput(hex);
    prevValue.current = hex;
    onChange(hex);
  }, [onChange]);

  function onGradPointer(e: React.PointerEvent<HTMLDivElement>) {
    const el = gradRef.current!;
    el.setPointerCapture(e.pointerId);
    function move(ev: PointerEvent) {
      const r = el.getBoundingClientRect();
      const ns = Math.max(0, Math.min(1, (ev.clientX-r.left)/r.width));
      const nv = Math.max(0, Math.min(1, 1-(ev.clientY-r.top)/r.height));
      setS(ns); setV(nv);
      // h is NOT read from the resulting hex — it stays as-is
      setH(ph => { commit(ph, ns, nv); return ph; });
    }
    move(e.nativeEvent as PointerEvent);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', () => el.removeEventListener('pointermove', move), {once:true});
  }

  function onHuePointer(e: React.PointerEvent<HTMLDivElement>) {
    const el = hueRef.current!;
    el.setPointerCapture(e.pointerId);
    function move(ev: PointerEvent) {
      const r = el.getBoundingClientRect();
      const nh = Math.max(0, Math.min(1, (ev.clientX-r.left)/r.width));
      setH(nh);
      setS(ps => { setV(pv => { commit(nh, ps, pv); return pv; }); return ps; });
    }
    move(e.nativeEvent as PointerEvent);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', () => el.removeEventListener('pointermove', move), {once:true});
  }

  const hueColor = hsvToHex(h, 1, 1);
  const currentHex = hsvToHex(h, s, v);

  const popover = open ? ReactDOM.createPortal(
    <div
      ref={popRef}
      style={{
        position: 'fixed',
        top: popPos.top,
        left: popPos.left,
        zIndex: 99999,
        background: 'var(--bg-surface)',
        border: '1px solid var(--border)',
        borderRadius: 12,
        padding: 12,
        width: popPos.width,
        boxShadow: '0 12px 40px rgba(0,0,0,.6)',
        userSelect: 'none',
      }}
    >
      {/* Saturation/Value gradient */}
      <div
        ref={gradRef}
        onPointerDown={onGradPointer}
        style={{
          height: 150, borderRadius: 8, marginBottom: 10, cursor: 'crosshair', position: 'relative',
          background: hueColor,
        }}
      >
        <div style={{ position:'absolute',inset:0,borderRadius:8, background:'linear-gradient(to right,#fff,transparent)' }}/>
        <div style={{ position:'absolute',inset:0,borderRadius:8, background:'linear-gradient(to bottom,transparent,#000)' }}/>
        <div style={{
          position:'absolute',
          left: `${s*100}%`, top: `${(1-v)*100}%`,
          transform: 'translate(-50%,-50%)',
          width: 14, height: 14, borderRadius: '50%',
          background: currentHex,
          border: '2px solid #fff', boxShadow: '0 0 0 1px rgba(0,0,0,.4)',
          pointerEvents: 'none',
        }}/>
      </div>

      {/* Hue slider */}
      <div
        ref={hueRef}
        onPointerDown={onHuePointer}
        style={{
          height: 14, borderRadius: 7, marginBottom: 12, cursor: 'pointer', position: 'relative',
          background: 'linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)',
        }}
      >
        <div style={{
          position: 'absolute',
          left: `${h*100}%`, top: '50%',
          transform: 'translate(-50%,-50%)',
          width: 16, height: 16, borderRadius: '50%',
          border: '2px solid #fff', background: hueColor,
          boxShadow: '0 0 0 1px rgba(0,0,0,.35)',
          pointerEvents: 'none',
        }}/>
      </div>

      {/* HEX input */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <div style={{
          flex: 1, background: 'var(--bg-raised)', border: '1px solid var(--border)',
          borderRadius: 7, padding: '6px 10px', display: 'flex', alignItems: 'center', gap: 6,
        }}>
          <span style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily:"'JetBrains Mono',monospace" }}>HEX</span>
          <input
            value={hexInput}
            onChange={(e) => {
              setHexInput(e.target.value);
              if (isValidHex(e.target.value)) {
                const [nh, ns, nv] = hexToHsv(e.target.value);
                setH(nh); setS(ns); setV(nv);
                prevValue.current = e.target.value;
                onChange(e.target.value);
              }
            }}
            style={{
              background: 'none', border: 'none', outline: 'none', flex: 1,
              fontFamily: "'JetBrains Mono',monospace", fontSize: 13, color: 'var(--text-primary)',
              letterSpacing: 1,
            }}
            spellCheck={false}
            maxLength={7}
          />
        </div>
        <button
          onClick={() => navigator.clipboard?.writeText(currentHex)}
          style={{
            width: 32, height: 32, borderRadius: 7, border: '1px solid var(--border)',
            background: 'var(--bg-raised)', cursor: 'pointer', display: 'flex',
            alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)',
            flexShrink: 0,
          }}
        >
          <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
            <rect x={9} y={9} width={13} height={13} rx={2}/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
          </svg>
        </button>
      </div>

      {/* RGB / CMYK / HSV / HSL editable inputs */}
      {(() => {
        const rr = Math.round(parseInt(currentHex.slice(1,3),16));
        const gg = Math.round(parseInt(currentHex.slice(3,5),16));
        const bb = Math.round(parseInt(currentHex.slice(5,7),16));
        const rf=rr/255, gf=gg/255, bf=bb/255;
        const k=1-Math.max(rf,gf,bf);
        const kd=k<1?1-k:1;
        const cc=Math.round((1-rf-k)/kd*100)||0, mc=Math.round((1-gf-k)/kd*100)||0, yc=Math.round((1-bf-k)/kd*100)||0, kk=Math.round(k*100);
        const hDeg=Math.round(h*360), sPct=Math.round(s*100), vPct=Math.round(v*100);
        const l2=(2-s)*v/2;
        const sl=l2&&l2<1?s*v/(l2<0.5?l2*2:2-l2*2):s;
        const hslS=Math.round(sl*100), hslL=Math.round(l2*100);

        function applyRgb(vals: string[]) {
          const [r2,g2,b2]=vals.map(x=>Math.max(0,Math.min(255,parseInt(x)||0)));
          const hex='#'+[r2,g2,b2].map(x=>x.toString(16).padStart(2,'0')).join('');
          const [nh,ns,nv]=hexToHsv(hex); setH(nh); setS(ns); setV(nv);
          setHexInput(hex); prevValue.current=hex; onChange(hex);
        }
        function applyCmyk(vals: string[]) {
          const [c2,m2,y2,k2]=vals.map(x=>Math.max(0,Math.min(100,parseInt(x)||0))/100);
          const r2=Math.round(255*(1-c2)*(1-k2)), g2=Math.round(255*(1-m2)*(1-k2)), b2=Math.round(255*(1-y2)*(1-k2));
          const hex='#'+[r2,g2,b2].map(x=>x.toString(16).padStart(2,'0')).join('');
          const [nh,ns,nv]=hexToHsv(hex); setH(nh); setS(ns); setV(nv);
          setHexInput(hex); prevValue.current=hex; onChange(hex);
        }
        function applyHsv(vals: string[]) {
          const nh=Math.max(0,Math.min(360,parseInt(vals[0])||0))/360;
          const ns=Math.max(0,Math.min(100,parseInt(vals[1])||0))/100;
          const nv=Math.max(0,Math.min(100,parseInt(vals[2])||0))/100;
          setH(nh); setS(ns); setV(nv);
          const hex=hsvToHex(nh,ns,nv); setHexInput(hex); prevValue.current=hex; onChange(hex);
        }
        function applyHsl(vals: string[]) {
          const nh=Math.max(0,Math.min(360,parseInt(vals[0])||0))/360;
          const sl2=Math.max(0,Math.min(100,parseInt(vals[1])||0))/100;
          const l3=Math.max(0,Math.min(100,parseInt(vals[2])||0))/100;
          const v2=l3+sl2*Math.min(l3,1-l3);
          const ns=v2===0?0:2*(1-l3/v2);
          setH(nh); setS(ns); setV(v2);
          const hex=hsvToHex(nh,ns,v2); setHexInput(hex); prevValue.current=hex; onChange(hex);
        }

        // Each card: label + raw numeric values + units + apply fn
        const groups = [
          { label:'RGB',  nums:[rr,gg,bb],           units:['','',''],        apply:applyRgb  },
          { label:'CMYK', nums:[cc,mc,yc,kk],         units:['%','%','%','%'], apply:applyCmyk },
          { label:'HSV',  nums:[hDeg,sPct,vPct],      units:['°','%','%'],     apply:applyHsv  },
          { label:'HSL',  nums:[hDeg,hslS,hslL],      units:['°','%','%'],     apply:applyHsl  },
        ];

        return (
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr 1fr', gap:5, marginBottom:10 }}>
            {groups.map(({label, nums, units, apply}) => {
              // local display: "33, 61, 38" or "46%, 0%, 38%, 76%"
              const display = nums.map((n,i) => `${n}${units[i]}`).join(', ');
              return (
                <EditableColorCard
                  key={label}
                  label={label}
                  display={display}
                  nums={nums}
                  units={units}
                  onApply={apply}
                />
              );
            })}
          </div>
        );
      })()}


    </div>,
    document.body
  ) : null;

  return (
    <div style={{ userSelect: 'none' }}>
      {/* Trigger */}
      <div
        ref={triggerRef}
        onClick={openPicker}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 10, cursor: 'pointer',
          padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border)',
          background: 'var(--bg-raised)',
        }}
      >
        <div style={{ width: 20, height: 20, borderRadius: 5, background: currentHex, border: '1px solid rgba(255,255,255,.15)', flexShrink: 0 }} />
        <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 12, color: 'var(--text-secondary)', letterSpacing: 1 }}>{currentHex.toUpperCase()}</span>
        <svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" strokeWidth={2.5} style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }}>
          <polyline points="6 9 12 15 18 9"/>
        </svg>
      </div>
      {popover}
    </div>
  );
}

// ── Version Select (always opens downward via portal) ────────────
function VersionSelect({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: string[] }) {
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
      if (listRef.current && !listRef.current.contains(t) && triggerRef.current && !triggerRef.current.contains(t)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // scroll selected item into view when opened
  useEffect(() => {
    if (!open || !listRef.current) return;
    const el = listRef.current.querySelector('[data-selected="true"]') as HTMLElement | null;
    if (el) el.scrollIntoView({ block: 'center' });
  }, [open]);

  const portal = open ? ReactDOM.createPortal(
    <div
      ref={listRef}
      style={{
        position: 'fixed', top: pos.top, left: pos.left, width: pos.width,
        zIndex: 99999, background: 'var(--bg-surface)', border: '1px solid var(--border)',
        borderRadius: 8, boxShadow: '0 8px 32px rgba(0,0,0,.5)',
        maxHeight: 260, overflowY: 'auto',
      }}
    >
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
        className="form-select version-select-trigger"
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

// ── Reusable section card ────────────────────────────────────────
function Section({ title, icon, children, grow }: { title: string; icon: React.ReactNode; children: React.ReactNode; grow?: boolean }) {
  return (
    <div className={`panel${grow ? " panel--grow" : ""}`}>
      <div className="panel__head">
        {icon}
        {title}
      </div>
      <div className="panel__body">{children}</div>
    </div>
  );
}

// ── Row inside section ───────────────────────────────────────────
function Row({ label, sub, children }: { label: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="setting-row">
      <div className="setting-row__label">
        {label}
        {sub && <div className="setting-row__sub">{sub}</div>}
      </div>
      <div className="setting-row__control">{children}</div>
    </div>
  );
}

export default function InstanceEditPage() {
  const { instances, editInstId, instEditFromPage, setPage, updateInstance, setSelectedInstId, openModDetail, toast, gameDir, filterState } = useStore();
  const [tab, setTab] = useState<"general" | "mods" | "rp" | "shaders" | "java" | "backup">("general");
  const [dragSrcId, setDragSrcId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [hoveredMod, setHoveredMod] = useState<string | null>(null);
  const [form, setForm] = useState<Partial<Instance>>({});
  const [isDragOverIcon, setIsDragOverIcon] = useState(false);
  const [isDragOverMediaIcon, setIsDragOverMediaIcon] = useState(false);
  const [compatDialog, setCompatDialog] = useState<CompatibilityDialogState | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const dropZoneRef = useRef<HTMLDivElement>(null);
  const mediaDropZoneRef = useRef<HTMLDivElement>(null);
  // Map modId → DOM element for hit-testing during drag
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const dragSrcIdRef = useRef<string | null>(null);
  const compatibilityCheckRunRef = useRef(0);

  const inst = instances.find((i) => i.id === editInstId);

  // Memory slider max follows the physically installed RAM.
  // Only clamp the stored value when the query actually succeeded —
  // clamping on a failed query (0 → 16 GB fallback) would reset the user's RAM.
  const [maxRamMb, setMaxRamMb] = useState(16384);
  useEffect(() => {
    let cancelled = false;
    getSystemMemoryMb().then((totalMb) => {
      if (cancelled || !totalMb) return;
      const max = Math.max(maxAllocatableRamMb(totalMb), form.ram ?? 0);
      setMaxRamMb(max);
      if (form.ram && form.ram > max) {
        setForm((f) => ({ ...f, ram: max }));
      }
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Синхронизация установленных модов с файловой системой
  // Синхронизация модов теперь происходит глобально через useModSync в App.tsx
  // Здесь оставляем только обработку drag-and-drop для иконки

  // Tauri drop event as fallback (если HTML5 onDrop не сработал)
  useEffect(() => {
    console.log("Setting up Tauri drop fallback");
    let unlistenDrop: (() => void) | undefined;

    const setup = async () => {
      unlistenDrop = await listen('tauri://drag-drop', (event: any) => {
        console.log("Tauri drop event received");
        if (tab !== "general") return;

        const paths: string[] = event.payload?.paths ?? [];
        if (paths.length === 0) return;
        const filePath = paths[0];
        console.log("Tauri drop file:", filePath);

        if (!/\.(jpg|jpeg|png|gif|webp|bmp|svg|avif)$/i.test(filePath)) {
          toast("Please drop an image file", "warn");
          return;
        }

        // В зависимости от того, где пользователь находится сейчас — грузим в iconUrl или mediaIconUrl
        const targetIsMedia = isDragOverMediaIcon;

        import('@tauri-apps/plugin-fs').then(({ readFile }) => {
          readFile(filePath).then((bytes) => {
            console.log("File read via Tauri, bytes:", bytes.length);
            const ext = filePath.split('.').pop()?.toLowerCase() ?? 'png';
            const mimeMap: Record<string, string> = {
              jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
              gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
              svg: 'image/svg+xml', avif: 'image/avif',
            };
            const blob = new Blob([bytes], { type: mimeMap[ext] ?? 'image/png' });
            const reader = new FileReader();
            reader.onload = (e) => {
              const result = e.target?.result as string;
              console.log("Image converted to base64");

              if (targetIsMedia) {
                setForm((f) => ({ ...f, mediaIconUrl: result }));
                toast('Media updated!', 'success');
              } else {
                setForm((f) => ({ ...f, iconUrl: result, icon: 'custom' }));
                toast('Icon updated!', 'success');
              }
            };
            reader.readAsDataURL(blob);
          }).catch(() => toast('Could not read file', 'warn'));
        });
      });
    };

    setup();

    return () => {
      console.log("Cleaning up Tauri drop listener");
      if (unlistenDrop) unlistenDrop();
    };
  }, [tab, toast, isDragOverMediaIcon]);

  // Debug: log when component mounts
  useEffect(() => {
    console.log("🚀 InstanceEditPage mounted!");
    console.log("Edit instance ID:", editInstId);
    console.log("Instance found:", inst?.name);
  }, []);





  useEffect(() => {
    if (inst) {
      setForm({
        ...inst,
        // Clear any preset icons, only keep custom iconUrl if it exists
        icon: inst.iconUrl ? "custom" : undefined,
        iconUrl: inst.iconUrl || undefined,
        mediaIconUrl: inst.mediaIconUrl || undefined,
      });
    }
    setTab("general");
    // Сбрасываем поиск при смене инстанса
    setSearchQuery("");
  }, [editInstId]);

  // Сбрасываем поиск при смене вкладки
  useEffect(() => {
    setSearchQuery("");
  }, [tab]);

  // Live-preview backups from store
  const backups = useStore((s) => s.backups).filter((b) => b.instId === editInstId);

  if (!inst) {
    return (
      <div className="page active" id="pg-instance-edit">
        <div style={{ padding: 60, color: "var(--text-muted)", textAlign: "center" }}>
          No instance selected.
          <button className="btn btn-ghost" style={{ marginLeft: 12 }} onClick={() => setPage("instances")}>
            Go to Instances
          </button>
        </div>
      </div>
    );
  }

  async function save() {
    if (!form.name?.trim()) { toast("Name is required", "warn"); return; }
    
    // Create build folders if buildPath is specified
    if (form.buildPath) {
      try {
        const { mkdir, exists } = await import('@tauri-apps/plugin-fs');
        const { join } = await import('@tauri-apps/api/path');
        
        console.log('Creating build folders for:', form.name, 'at:', form.buildPath);
        
        // Create instance folder
        const instanceFolder = await join(form.buildPath, form.name!);
        console.log('Instance folder path:', instanceFolder);
        
        // Check if instance folder exists, if not create it
        const instanceExists = await exists(instanceFolder);
        console.log('Instance folder exists:', instanceExists);
        if (!instanceExists) {
          await mkdir(instanceFolder, { recursive: true });
          console.log('Instance folder created');
        }
        
        // Create subfolders for mods, shaders, and resourcepacks
        const modsFolder = await join(instanceFolder, 'mods');
        const shadersFolder = await join(instanceFolder, 'shaderpacks');
        const resourcepacksFolder = await join(instanceFolder, 'resourcepacks');
        
        await mkdir(modsFolder, { recursive: true });
        await mkdir(shadersFolder, { recursive: true });
        await mkdir(resourcepacksFolder, { recursive: true });
        
        console.log('✅ Build folders created:', { instanceFolder, modsFolder, shadersFolder, resourcepacksFolder });
      } catch (err) {
        console.error('❌ Failed to create build folders:', err);
        toast('Failed to create build folders', 'warn');
        return; // Don't save if folder creation failed
      }
    }
    
    console.log('Saving instance with form:', form);
    updateInstance(inst!.id, form);
    
    // Синхронизируем моды после сохранения
    if (form.buildPath) {
      console.log('🔄 Triggering mod sync after save...');
      setTimeout(async () => {
        try {
          const { invoke } = await import('@tauri-apps/api/core');
          
          const allFilesToAdd = await syncModsFromFolder(
            inst!.id.toString(),
            form.name!,
            form.buildPath!,
            invoke,
            form.loader,
            form.version
          );
          
          if (allFilesToAdd.length > 0) {
            updateInstance(inst!.id, {
              installedMods: [...(inst!.installedMods || []), ...allFilesToAdd]
            });
            
            // Подсчитываем по типам
            const addedByType = {
              mod: allFilesToAdd.filter(f => f.type === 'mod').length,
              resourcepack: allFilesToAdd.filter(f => f.type === 'resourcepack').length,
              shader: allFilesToAdd.filter(f => f.type === 'shader').length
            };
            
            const summary = [];
            if (addedByType.mod > 0) summary.push(`${addedByType.mod} mods`);
            if (addedByType.resourcepack > 0) summary.push(`${addedByType.resourcepack} resourcepacks`);
            if (addedByType.shader > 0) summary.push(`${addedByType.shader} shaders`);
            
            console.log(`✅ Auto-synced: added ${summary.join(', ')}`);
            toast(`Found ${summary.join(', ')}`, 'success');
          }
        } catch (err) {
          console.error('Failed to auto-sync:', err);
        }
      }, 1000);
    }
    
    toast("Saved!", "success");
  }

  function back() {
    setPage(instEditFromPage || "instances");
    setSelectedInstId(inst!.id);
  }

  async function removeMod(modId: string) {
    // Удаляем только мод текущего типа (из текущей вкладки)
    const modType = tab === "rp" ? "resourcepack" : tab === "shaders" ? "shader" : "mod";
    
    // Находим мод для удаления
    const modToRemove = inst!.installedMods.find((m) => {
      if (m.id === modId) {
        const mType = m.type || "mod";
        // Для шейдеров проверяем оба варианта
        if (modType === "shader") {
          return mType === "shader" || mType === "shaderpack";
        }
        return mType === modType;
      }
      return false;
    });
    
    if (!modToRemove) {
      console.warn('⚠️ Mod not found for removal:', modId);
      return;
    }
    
    // Если есть filename, удаляем файл
    if (modToRemove.filename) {
      try {
        console.log('🗑️ [InstanceEdit] Deleting file:', modToRemove.filename);
        const { invoke } = await import('@tauri-apps/api/core');
        const result = await invoke('delete_mod', {
          instanceId: inst!.id.toString(),
          instanceName: inst!.name,
          modType: modType,
          filename: modToRemove.filename,
          buildPath: inst!.buildPath || gameDir || null
        });
        console.log('✅ [InstanceEdit] File deleted:', result);
        toast(`File deleted: ${modToRemove.name}`, "success");
      } catch (err) {
        console.error('❌ [InstanceEdit] Failed to delete file:', err);
        toast(`Failed to delete file: ${err}`, "warn");
        // Продолжаем удаление из списка даже если файл не удалился
      }
    } else {
      console.warn('⚠️ [InstanceEdit] No filename for mod:', modToRemove.name);
    }
    
    // Удаляем из списка
    updateInstance(inst!.id, { 
      installedMods: inst!.installedMods.filter((m) => {
        // Удаляем если ID совпадает И тип совпадает
        if (m.id === modId) {
          const mType = m.type || "mod";
          // Для шейдеров проверяем оба варианта
          if (modType === "shader") {
            return mType !== "shader" && mType !== "shaderpack";
          }
          return mType !== modType;
        }
        return true;
      })
    });
    
    if (!modToRemove.filename) {
      toast("Removed from list", "info");
    }
  }

  function handleDrop(targetId: string) {
    const srcId = dragSrcIdRef.current;
    if (!srcId || srcId === targetId) return;
    
    // Get current tab's mod type
    const currentType = tab === "rp" ? "resourcepack" : tab === "shaders" ? "shader" : "mod";
    
    // Get all mods
    const allMods = [...inst!.installedMods];
    
    // Find source and target in the full list
    const sourceIndex = allMods.findIndex((m) => m.id === srcId);
    const targetIndex = allMods.findIndex((m) => m.id === targetId);
    
    if (sourceIndex < 0 || targetIndex < 0) return;
    
    // Verify both are of the same type (safety check)
    const sourceMod = allMods[sourceIndex];
    const targetMod = allMods[targetIndex];
    const sourceType = sourceMod.type || "mod";
    const targetType = targetMod.type || "mod";
    
    if (sourceType !== targetType) return;
    
    // Remove source mod
    const [movedMod] = allMods.splice(sourceIndex, 1);
    
    // Find new target index (it may have shifted if source was before target)
    const newTargetIndex = allMods.findIndex((m) => m.id === targetId);
    
    // Insert at target position
    allMods.splice(newTargetIndex, 0, movedMod);
    
    updateInstance(inst!.id, { installedMods: allMods });
    setDragSrcId(null);
    setDragOver(null);
  }

  function handleIconFile(file: File) {
    console.log("Processing file:", file.name, file.type);
    if (file && file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const imageUrl = event.target?.result as string;
        console.log("Image loaded, setting form");
        setForm((f) => ({ ...f, iconUrl: imageUrl, icon: "custom" }));
        toast("Icon uploaded!", "success");
      };
      reader.onerror = () => {
        console.error("Error reading file");
        toast("Error reading file", "warn");
      };
      reader.readAsDataURL(file);
    } else {
      console.log("Invalid file type:", file.type);
      toast("Please select a valid image file", "warn");
    }
  }

  function handleMediaIconFile(file: File) {
    console.log("Processing media file:", file.name, file.type);
    if (file && file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const imageUrl = event.target?.result as string;
        console.log("Media image loaded, setting form");
        setForm((f) => ({ ...f, mediaIconUrl: imageUrl }));
        toast("Media uploaded!", "success");
      };
      reader.onerror = () => {
        console.error("Error reading media file");
        toast("Error reading file", "warn");
      };
      reader.readAsDataURL(file);
    } else {
      console.log("Invalid media file type:", file.type);
      toast("Please select a valid image file", "warn");
    }
  }

  async function handleVersionOrLoaderChange(changes: Partial<Pick<Instance, "version" | "loader">>) {
    if (!inst) return;

    const currentVersion = form.version ?? inst.version;
    const currentLoader = form.loader ?? inst.loader;
    const nextVersion = changes.version ?? currentVersion;
    const nextLoader = changes.loader ?? currentLoader;

    setForm((f) => ({ ...f, ...changes }));

    if (nextVersion === currentVersion && nextLoader === currentLoader) return;

    const modsToCheck = (form.installedMods ?? inst.installedMods).filter((m) => (m.type || "mod") === "mod");
    if (modsToCheck.length === 0) return;

    const runId = ++compatibilityCheckRunRef.current;
    setCompatDialog({
      checking: true,
      previousVersion: currentVersion,
      previousLoader: currentLoader,
      targetVersion: nextVersion,
      targetLoader: nextLoader,
      results: [],
    });

    const results = await Promise.all(
      modsToCheck.map(async (mod): Promise<CompatibilityCheckItem> => {
        if (!mod.id || mod.id.startsWith("file_")) {
          // For locally-added mods: try to infer compatibility from the filename
          if (mod.filename) {
            const fn = mod.filename.toLowerCase();
            // Check loader compatibility from filename
            const loaderInFile =
              fn.includes('neoforge') ? 'neoforge' :
              fn.includes('fabric') ? 'fabric' :
              fn.includes('forge') ? 'forge' :
              fn.includes('quilt') ? 'quilt' : null;

            const loaderOk = !loaderInFile || loaderInFile === nextLoader.toLowerCase();

            // Check MC version compatibility from filename
            // e.g. mc1.21.1, mc1.21, -1.21.1-, _1.21_
            const mcVerMatch = fn.match(/(?:mc|minecraft)[.\-_]?(\d+\.\d+(?:\.\d+)?)/i)
              ?? fn.match(/[\-_](\d+\.\d+(?:\.\d+)?)[\-_]/);
            const mcVerInFile = mcVerMatch?.[1] ?? null;
            const [tMaj, tMin] = nextVersion.split('.');
            const mcVerOk = !mcVerInFile || (() => {
              const [fMaj, fMin] = mcVerInFile.split('.');
              return fMaj === tMaj && fMin === tMin;
            })();

            if (loaderOk && mcVerOk) {
              return {
                mod,
                status: "compatible",
                suggestedVersion: mod.ver || undefined,
                suggestedLoader: loaderInFile ?? mod.loader,
                needsFileUpdate: false,
              };
            }

            if (!loaderOk) {
              return {
                mod,
                status: "incompatible",
                reason: `File built for ${loaderInFile}, not ${nextLoader}`,
              };
            }

            if (!mcVerOk) {
              return {
                mod,
                status: "incompatible",
                reason: `File built for MC ${mcVerInFile}, not ${nextVersion}`,
              };
            }
          }

          return {
            mod,
            status: "unknown",
            reason: "Local file mod (cannot verify compatibility automatically)",
          };
        }

        try {
          const versionsResponse = await fetch(`https://api.modrinth.com/v2/project/${mod.id}/version`);
          if (!versionsResponse.ok) {
            return {
              mod,
              status: "unknown",
              reason: `Failed to load versions (${versionsResponse.status})`,
            };
          }

          const versions = await versionsResponse.json();
          const compatibleVersion = findStrictCompatibleVersion(versions, nextLoader, nextVersion);

          if (!compatibleVersion) {
            return {
              mod,
              status: "incompatible",
              reason: `No compatible version for ${nextLoader} ${nextVersion}`,
            };
          }

          const loaders: string[] = compatibleVersion.loaders ?? [];
          const suggestedLoader = loaders.find((l) => l.toLowerCase() === nextLoader.toLowerCase()) ?? loaders[0] ?? mod.loader;

          // needsFileUpdate: the suggested version differs from what's stored,
          // OR the stored ver doesn't look like it was built for the target MC version.
          const suggestedVer = compatibleVersion.version_number ?? mod.ver;
          const currentVer = mod.ver ?? "";
          const needsFileUpdate =
            suggestedVer !== currentVer ||
            suggestedLoader !== mod.loader ||
            // If the current ver string embeds a different MC version (e.g. "+1.20.4" when we need 1.20.2)
            (currentVer.includes("+") && !currentVer.includes(nextVersion) && currentVer.includes("."));

          return {
            mod,
            status: "compatible",
            suggestedVersion: suggestedVer,
            suggestedLoader,
            needsFileUpdate,
          };
        } catch (err) {
          console.error("Compatibility check failed:", mod.name, err);
          return {
            mod,
            status: "unknown",
            reason: "Network/API error during compatibility check",
          };
        }
      })
    );

    if (runId !== compatibilityCheckRunRef.current) return;

    setCompatDialog({
      checking: false,
      previousVersion: currentVersion,
      previousLoader: currentLoader,
      targetVersion: nextVersion,
      targetLoader: nextLoader,
      results,
    });
  }

  function applyCompatibilityUpdates() {
    if (!compatDialog || !inst) return;

    const updatable = compatDialog.results.filter((r) =>
      r.status === "compatible" && r.needsFileUpdate
    );

    if (updatable.length === 0) {
      toast("No mod updates required for compatibility", "info");
      setCompatDialog(null);
      return;
    }

    const updateMap = new Map(updatable.map((r) => [r.mod.id, r]));
    setForm((f) => {
      const sourceMods = f.installedMods ?? inst.installedMods;
      return {
        ...f,
        installedMods: sourceMods.map((m) => {
          const hit = updateMap.get(m.id);
          if (!hit) return m;
          return {
            ...m,
            ver: hit.suggestedVersion ?? m.ver,
            loader: hit.suggestedLoader ?? m.loader,
          };
        }),
      };
    });

    toast(`Updated ${updatable.length} mods. Save changes to apply.`, "success");
    setCompatDialog(null);
  }

  function removeAllIncompatibleMods() {
    if (!compatDialog || !inst) return;

    const incompatibleIds = new Set(
      compatDialog.results
        .filter((r) => r.status === "incompatible")
        .map((r) => r.mod.id)
    );

    if (incompatibleIds.size === 0) {
      toast("No incompatible mods found", "info");
      setCompatDialog(null);
      return;
    }

    setForm((f) => {
      const sourceMods = f.installedMods ?? inst.installedMods;
      return {
        ...f,
        installedMods: sourceMods.filter((m) => !incompatibleIds.has(m.id)),
      };
    });

    toast(`Removed ${incompatibleIds.size} incompatible mods. Save changes to apply.`, "warn");
    setCompatDialog(null);
  }

  async function updateCompatibleAndRemoveIncompatible() {
    if (!compatDialog || !inst) return;

    const targetLoader = compatDialog.targetLoader;
    const targetVersion = compatDialog.targetVersion;

    const updatable = compatDialog.results.filter((r) =>
      r.status === "compatible" && r.needsFileUpdate
    );

    const incompatible = compatDialog.results.filter((r) => r.status === "incompatible");
    const incompatibleIds = new Set(incompatible.map((r) => r.mod.id));

    if (updatable.length === 0 && incompatibleIds.size === 0) {
      toast("No changes needed", "info");
      setCompatDialog(null);
      return;
    }

    toast("Processing mods...", "info");
    setCompatDialog(null);

    const { invoke } = await import('@tauri-apps/api/core');

    const normalizeToken = (v?: string) =>
      String(v ?? "")
        .toLowerCase()
        .replace(/\.jar$/i, "")
        .replace(/[^a-z0-9]+/g, "");

    const loaderNeedle = normalizeToken(targetLoader);

    const scanModFiles = async (): Promise<string[]> => {
      try {
        const files = await invoke<string[]>('scan_mods_folder', {
          instanceId: inst.id.toString(),
          instanceName: inst.name,
          modType: 'mod',
          buildPath: inst.buildPath || gameDir || null
        });
        return Array.isArray(files) ? files : [];
      } catch (err) {
        console.warn('⚠️ Failed to scan mods folder:', err);
        return [];
      }
    };

    const findFallbackFilesForMod = (mod: any, files: string[]): string[] => {
      const idToken = normalizeToken(mod.id);
      const slugToken = normalizeToken(String(mod.id || '').split('/').pop());
      const nameToken = normalizeToken(mod.name);

      return files.filter((file) => {
        const nf = normalizeToken(file);
        if (!nf) return false;
        if (mod.filename && normalizeToken(mod.filename) === nf) return true;

        const idMatch = idToken.length >= 5 && nf.includes(idToken);
        const slugMatch = slugToken.length >= 5 && nf.includes(slugToken);
        const nameMatch = nameToken.length >= 6 && nf.includes(nameToken);

        return idMatch || slugMatch || nameMatch;
      });
    };

    const tryDeleteFile = async (filename: string): Promise<boolean> => {
      try {
        await invoke('delete_mod', {
          instanceId: inst.id.toString(),
          instanceName: inst.name,
          modType: 'mod',
          filename,
          buildPath: inst.buildPath || gameDir || null
        });

        try {
          const deleted = await invoke<boolean>('verify_file_deleted', {
            instanceId: inst.id.toString(),
            instanceName: inst.name,
            modType: 'mod',
            filename,
            buildPath: inst.buildPath || gameDir || null
          });
          return !!deleted;
        } catch {
          // Если verify не сработал, считаем удаление успешным по результату delete_mod
          return true;
        }
      } catch (err) {
        console.error('❌ Failed to delete file:', filename, err);
        return false;
      }
    };

    const deleteModWithFallback = async (mod: any): Promise<boolean> => {
      const attempted = new Set<string>();

      // 1) Пробуем по сохраненному filename
      if (mod.filename && String(mod.filename).trim()) {
        attempted.add(mod.filename);
        const deleted = await tryDeleteFile(mod.filename);
        if (deleted) return true;
      }

      // 2) Fallback: ищем кандидат(ы) в папке mods даже без filename
      const currentFiles = await scanModFiles();
      const candidates = findFallbackFilesForMod(mod, currentFiles)
        .filter((f) => !attempted.has(f))
        .sort((a, b) => {
          const an = normalizeToken(a);
          const bn = normalizeToken(b);
          const aScore = (loaderNeedle && an.includes(loaderNeedle) ? 2 : 0) + (mod.loader && an.includes(normalizeToken(mod.loader)) ? 1 : 0);
          const bScore = (loaderNeedle && bn.includes(loaderNeedle) ? 2 : 0) + (mod.loader && bn.includes(normalizeToken(mod.loader)) ? 1 : 0);
          return bScore - aScore;
        });

      if (candidates.length === 0) {
        console.warn('⚠️ No fallback file candidates found for mod:', mod.name, mod.id);
        return false;
      }

      let deletedAny = false;
      for (const candidate of candidates) {
        const deleted = await tryDeleteFile(candidate);
        if (deleted) deletedAny = true;
      }

      return deletedAny;
    };

    let updatedCount = 0;
    let removedCount = 0;
    let failedCount = 0;
    const updatedMods = new Map<string, { ver: string; loader: string; filename: string }>();

    // 1. Удаляем несовместимые моды
    for (const item of incompatible) {
      const mod = item.mod;
      try {
        console.log('🗑️ Deleting incompatible mod:', mod.name, mod.filename || '(fallback search)');
        const deleted = await deleteModWithFallback(mod);
        if (deleted) {
          removedCount++;
        } else {
          failedCount++;
        }
      } catch (err) {
        console.error('❌ Failed to delete incompatible mod:', mod.name, err);
        failedCount++;
      }
    }

    // 2. Обновляем совместимые моды
    for (const item of updatable) {
      const mod = item.mod;
      try {
        console.log('🔄 Updating mod:', mod.name, 'from', mod.ver, 'to', item.suggestedVersion);
        
        // Получаем информацию о новой версии
        const response = await fetch(`https://api.modrinth.com/v2/project/${mod.id}/version`);
        if (!response.ok) throw new Error('Failed to fetch versions');
        
        const versions = await response.json();
        const suggestedLoaderLower = (item.suggestedLoader || mod.loader || '').toLowerCase();
        const targetVersionObj = versions.find((v: any) =>
          v.version_number === item.suggestedVersion &&
          (v.loaders ?? []).map((l: string) => l.toLowerCase()).includes(suggestedLoaderLower)
        ) ?? versions.find((v: any) => v.version_number === item.suggestedVersion);
        const targetVersion = targetVersionObj;
        
        if (!targetVersion) {
          console.error('❌ Target version not found:', item.suggestedVersion);
          failedCount++;
          continue;
        }

        const primaryFile = targetVersion.files?.find((f: any) => f.primary) || targetVersion.files?.[0];
        if (!primaryFile) {
          console.error('❌ No download file found');
          failedCount++;
          continue;
        }

        // Удаляем старую версию (мягко: если не удалось — всё равно скачиваем новую)
        const oldDeleted = await deleteModWithFallback(mod);
        if (!oldDeleted) {
          console.warn('⚠️ Old version was not deleted (may not exist), proceeding with download:', mod.name);
        }

        // Скачиваем новую версию
        await invoke('download_mod', {
          url: primaryFile.url,
          instanceId: inst.id.toString(),
          instanceName: inst.name,
          modType: 'mod',
          filename: primaryFile.filename,
          buildPath: inst.buildPath || gameDir || null
        });

        // Сохраняем информацию об обновлении
        updatedMods.set(mod.id, {
          ver: item.suggestedVersion || mod.ver,
          loader: item.suggestedLoader || mod.loader,
          filename: primaryFile.filename
        });

        updatedCount++;
      } catch (err) {
        console.error('❌ Failed to update mod:', mod.name, err);
        failedCount++;
      }
    }

    // 3. Финальная дедупликация store по project id / slug / filename
    const normalizeProjectKey = (m: any): string => {
      const projectId = normalizeToken(m.id);
      const slug = normalizeToken((m.slug as string) || String(m.id || '').split('/').pop());
      const file = normalizeToken(m.filename);
      return projectId || slug || file || normalizeToken(m.name);
    };

    const sourceInstalled = inst.installedMods
      .filter((m) => !incompatibleIds.has(m.id))
      .map((m) => {
        const updated = updatedMods.get(m.id);
        if (!updated) return m;
        return {
          ...m,
          ver: updated.ver,
          loader: updated.loader,
          filename: updated.filename
        };
      });

    const byProject = new Map<string, any>();
    for (const mod of sourceInstalled) {
      const key = normalizeProjectKey(mod);
      const prev = byProject.get(key);
      if (!prev) {
        byProject.set(key, mod);
        continue;
      }

      const prevScore = (normalizeToken(prev.loader) === loaderNeedle ? 2 : 0) + (updatedMods.has(prev.id) ? 1 : 0);
      const curScore = (normalizeToken(mod.loader) === loaderNeedle ? 2 : 0) + (updatedMods.has(mod.id) ? 1 : 0);
      if (curScore >= prevScore) {
        byProject.set(key, mod);
      }
    }

    const dedupByProject = Array.from(byProject.values());
    const byFilename = new Map<string, any>();
    for (const mod of dedupByProject) {
      const fk = normalizeToken(mod.filename);
      if (!fk) {
        byFilename.set(`__nofile__${mod.id}`, mod);
        continue;
      }

      const prev = byFilename.get(fk);
      if (!prev || (normalizeToken(mod.loader) === loaderNeedle && normalizeToken(prev.loader) !== loaderNeedle)) {
        byFilename.set(fk, mod);
      }
    }

    const dedupedInstalled = Array.from(byFilename.values());

    // 4. Финальная дедупликация физических файлов (по project id/slug/filename)
    try {
      const finalFiles = await scanModFiles();
      const normalizeFile = (f: string) => normalizeToken(f);
      const finalFileSet = new Set(finalFiles.map((f) => normalizeFile(f)));

      for (const mod of dedupedInstalled) {
        const candidates = findFallbackFilesForMod(mod, finalFiles);
        if (candidates.length <= 1) {
          if ((!mod.filename || !String(mod.filename).trim()) && candidates.length === 1) {
            mod.filename = candidates[0];
          }
          continue;
        }

        let keep = candidates.find((c) => normalizeFile(c) === normalizeToken(mod.filename || ''));
        if (!keep) {
          keep = candidates.find((c) => normalizeFile(c).includes(loaderNeedle)) || candidates[0];
        }

        for (const candidate of candidates) {
          if (candidate === keep) continue;
          if (!finalFileSet.has(normalizeFile(candidate))) continue;
          const deleted = await tryDeleteFile(candidate);
          if (deleted) {
            removedCount++;
            finalFileSet.delete(normalizeFile(candidate));
          } else {
            failedCount++;
          }
        }

        mod.filename = keep;
      }
    } catch (err) {
      console.warn('⚠️ Final physical deduplication failed:', err);
    }

    // 5. Обновляем список модов в store
    updateInstance(inst.id, {
      installedMods: dedupedInstalled
    });

    // 6. Показываем результат
    const messages = [];
    if (updatedCount > 0) messages.push(`Updated ${updatedCount} mods`);
    if (removedCount > 0) messages.push(`Removed ${removedCount} incompatible`);
    if (failedCount > 0) messages.push(`Failed: ${failedCount}`);
    
    toast(messages.join(', '), failedCount > 0 ? "warn" : "success");
  }

  function cancelVersionLoaderChange() {
    if (!compatDialog) return;

    setForm((f) => ({
      ...f,
      version: compatDialog.previousVersion,
      loader: compatDialog.previousLoader,
    }));

    toast("Version/loader change cancelled", "info");
    setCompatDialog(null);
  }

  // ── Clipboard paste (Ctrl+V) ────────────────────────────────────
  useEffect(() => {
    if (tab !== "general") return;
    function onPaste(e: ClipboardEvent) {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            handleIconFile(file);
            e.preventDefault();
          }
          return;
        }
      }
    }
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [tab]);

  const tabMods    = inst.installedMods.filter((m) => !m.type || m.type === "mod");
  const tabRp      = inst.installedMods.filter((m) => m.type === "resourcepack");
  const tabShaders = inst.installedMods.filter((m) => m.type === "shader" || m.type === "shaderpack");
  
  // Фильтрация и поиск
  const filterAndSearchMods = (mods: typeof inst.installedMods) => {
    return mods.filter((mod) => {
      // Поиск по имени и описанию
      const matchesSearch = !searchQuery ||
        mod.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (mod.desc && mod.desc.toLowerCase().includes(searchQuery.toLowerCase()));

      // Loader-фильтр применяем только к обычным модам:
      // resource packs и shaders не должны исчезать из списка из-за выбранного loader'а.
      const isModTab = tab === "mods";
      const matchesLoader =
        !isModTab ||
        filterState.loaders.length === 0 ||
        !mod.loader ||
        filterState.loaders.some((loader) => mod.loader.toLowerCase() === loader.toLowerCase());

      return matchesSearch && matchesLoader;
    });
  };
  
  const curMods    = filterAndSearchMods(tab === "rp" ? tabRp : tab === "shaders" ? tabShaders : tabMods);
  const curLabel   = tab === "rp" ? "resource packs" : tab === "shaders" ? "shaders" : "mods";

  const TABS: [string, string][] = [
    ["general", "General"],
    ["mods",    `Mods (${tabMods.length})`],
    ["rp",      `Resource Packs (${tabRp.length})`],
    ["shaders", `Shaders (${tabShaders.length})`],
    ["java",    "Java"],
    ["backup",  `Backups (${backups.length})`],
  ];

  return (
    <div className="page edit-page" id="pg-instance-edit" style={{ paddingBottom: 32 }}>
      <div className="project-back" onClick={back}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <path d="M19 12H5M12 19l-7-7 7-7" />
        </svg>
        Back to {instEditFromPage === "home" ? "Home" : "Instances"}
      </div>

      {/* ── Header ── */}
      <div className="edit-header">
        <div className="edit-header__icon" style={{ background: form.iconBg || inst.iconBg }}>
          {form.iconUrl ? (
            <img src={form.iconUrl} alt="" onError={(e) => { e.currentTarget.style.display = "none"; }} />
          ) : (
            <span style={{ color: form.color || inst.color }}>{(form.name || inst.name).charAt(0).toUpperCase()}</span>
          )}
        </div>

        <div className="edit-header__body">
          <div className="edit-header__name">{inst.name}</div>
          <div className="edit-header__meta">
            <span>{inst.version}</span>
            <span>{inst.loader}</span>
            <span>{tabMods.length} mods</span>
            <span>{((inst.ram ?? 4096) / 1024).toFixed(0)} GB RAM</span>
          </div>
        </div>

        <div className="edit-header__actions">
          <button type="button" className="btn btn-ghost" onClick={back}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={save}>Save</button>
        </div>
      </div>

      {/* ── Tabs ── */}
      <div className="edit-tabs">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`edit-tab${tab === id ? " active" : ""}`}
            onClick={() => setTab(id as any)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* ══════════════ GENERAL ══════════════ */}
      {tab === "general" && (
        <div className="edit-columns">
          <div className="edit-stack">
            <Section title="Identity" icon={
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx={12} cy={7} r={4} />
              </svg>
            }>
              <div className="field-grid" style={{ marginBottom: 12 }}>
                <div>
                  <label className="field-label">Instance name</label>
                  <input
                    className="form-input"
                    value={form.name ?? ""}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="My modpack"
                  />
                </div>
                <div>
                  <label className="field-label">Minecraft version</label>
                  <VersionSelect
                    value={form.version ?? ""}
                    onChange={(v) => handleVersionOrLoaderChange({ version: v })}
                    options={MC_VERSIONS}
                  />
                </div>
              </div>

              <label className="field-label">Icon</label>
              <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleIconFile(file);
                    e.target.value = "";
                  }}
                  style={{ display: "none" }}
                  id="icon-upload"
                />
                <button type="button" className="upload-btn" onClick={() => (document.getElementById("icon-upload") as HTMLInputElement | null)?.click()}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                    <rect x={3} y={3} width={18} height={18} rx={2} /><circle cx={8.5} cy={8.5} r={1.5} /><polyline points="21 15 16 10 5 21" />
                  </svg>
                  Upload
                </button>
                {form.iconUrl && form.icon === "custom" && (
                  <button
                    type="button"
                    className="upload-btn"
                    onClick={() => setForm((f) => ({ ...f, iconUrl: undefined, icon: undefined }))}
                  >
                    Remove
                  </button>
                )}
              </div>

              <div
                ref={dropZoneRef}
                className={`drop-zone${isDragOverIcon ? " is-over" : ""}`}
                onDragEnter={(e) => { e.preventDefault(); e.stopPropagation(); setIsDragOverIcon(true); }}
                onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; }}
                onDragLeave={(e) => {
                  const related = e.relatedTarget as Node | null;
                  if (!related || !e.currentTarget.contains(related)) setIsDragOverIcon(false);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDragOverIcon(false);
                  const file = e.dataTransfer.files[0];
                  if (file) handleIconFile(file);
                }}
              >
                {isDragOverIcon ? "Drop image here" : <span>Drag &amp; drop or <kbd>Ctrl+V</kbd> to paste</span>}
              </div>

              <div>
                <label className="field-label" style={{ marginTop: 12 }}>Media image</label>
                <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleMediaIconFile(file);
                      e.currentTarget.value = "";
                    }}
                    style={{ display: "none" }}
                    id="media-icon-upload"
                  />
                  <button type="button" className="upload-btn" onClick={() => (document.getElementById("media-icon-upload") as HTMLInputElement | null)?.click()}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                      <rect x={3} y={3} width={18} height={18} rx={2} /><circle cx={8.5} cy={8.5} r={1.5} /><polyline points="21 15 16 10 5 21" />
                    </svg>
                    Upload
                  </button>
                  {form.mediaIconUrl && (
                    <button type="button" className="upload-btn" onClick={() => setForm((f) => ({ ...f, mediaIconUrl: undefined }))}>
                      Remove
                    </button>
                  )}
                </div>
                <div
                  ref={mediaDropZoneRef}
                  className={`drop-zone${isDragOverMediaIcon ? " is-over" : ""}`}
                  onDragEnter={(e) => { e.preventDefault(); e.stopPropagation(); setIsDragOverMediaIcon(true); }}
                  onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = "copy"; }}
                  onDragLeave={(e) => {
                    const related = e.relatedTarget as Node | null;
                    if (!related || !e.currentTarget.contains(related)) setIsDragOverMediaIcon(false);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDragOverMediaIcon(false);
                    const file = e.dataTransfer.files[0];
                    if (file) handleMediaIconFile(file);
                  }}
                >
                  {isDragOverMediaIcon ? "Drop image here" : <span>Drag &amp; drop or <kbd>Ctrl+V</kbd> to paste</span>}
                </div>
              </div>

              <div>
                <label className="field-label" style={{ marginTop: 4 }}>Colour</label>
                <ColourPicker
                  value={form.color ?? "#4f9a52"}
                  onChange={(c) => setForm((f) => ({ ...f, color: c, iconBg: c + "18" }))}
                  presets={COLORS}
                />
              </div>
            </Section>

            <Section grow title="Loader" icon={
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
              </svg>
            }>
              <div className="loader-grid">
                {LOADERS.map((l) => (
                  <div
                    key={l.id}
                    className={`loader-option${form.loader === l.id ? " active" : ""}`}
                    onClick={() => handleVersionOrLoaderChange({ loader: l.id })}
                  >
                    {l.id}
                  </div>
                ))}
              </div>
            </Section>
          </div>

          <div className="edit-stack">
            <Section title="Tags" icon={
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                <path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8Z" /><circle cx={7} cy={7} r={0.8} />
              </svg>
            }>
              <div className="project-chips">
                {TAGS_OPT.map((t) => {
                  const on = (form.tags ?? []).includes(t);
                  return (
                    <span
                      key={t}
                      className={`fp-chip${on ? " on" : ""}`}
                      onClick={() => {
                        const tags = on ? (form.tags ?? []).filter((x) => x !== t) : [...(form.tags ?? []), t];
                        setForm((f) => ({ ...f, tags }));
                      }}
                    >
                      {t}
                    </span>
                  );
                })}
              </div>
            </Section>

            <Section grow title="Notes" icon={
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" /><polyline points="14 2 14 8 20 8" />
              </svg>
            }>
              <textarea
                className="form-input"
                rows={5}
                placeholder="Notes about this instance…"
                value={form.notes ?? ""}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                style={{ resize: "none", flex: 1, minHeight: 90 }}
              />
            </Section>
          </div>

          <div className="edit-stack">
            <Section title="Network" icon={
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                <rect x={2} y={2} width={20} height={8} rx={2} /><rect x={2} y={14} width={20} height={8} rx={2} />
              </svg>
            }>
              <Row label="Auto-connect server" sub="Join this server on launch">
                <input
                  className="form-input"
                  style={{ width: 170 }}
                  placeholder="play.example.com"
                  value={(form as any).serverAddress ?? ""}
                  onChange={(e) => setForm((f) => ({ ...f, serverAddress: e.target.value } as any))}
                />
              </Row>
              <Row label="Demo mode" sub="Run in demo mode">
                <div
                  className={`switch${(form as any).demoMode ? " on" : ""}`}
                  onClick={() => setForm((f) => ({ ...f, demoMode: !(f as any).demoMode } as any))}
                />
              </Row>
            </Section>

            <Section grow title="Launch" icon={
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                <polygon points="5 3 19 12 5 21 5 3" />
              </svg>
            }>
              <Row label="Pre-launch command" sub="Runs before Minecraft starts">
                <input
                  className="form-input"
                  style={{ width: 170 }}
                  placeholder="echo starting…"
                  value={(form as any).preLaunchCmd ?? ""}
                  onChange={(e) => setForm((f) => ({ ...f, preLaunchCmd: e.target.value } as any))}
                />
              </Row>
              <Row label="Post-exit command" sub="Runs after Minecraft closes">
                <input
                  className="form-input"
                  style={{ width: 170 }}
                  placeholder="echo done"
                  value={(form as any).postExitCmd ?? ""}
                  onChange={(e) => setForm((f) => ({ ...f, postExitCmd: e.target.value } as any))}
                />
              </Row>
              <Row label="Close launcher on launch" sub="Hide it while playing">
                <div
                  className={`switch${(form as any).closeLauncher ? " on" : ""}`}
                  onClick={() => setForm((f) => ({ ...f, closeLauncher: !(f as any).closeLauncher } as any))}
                />
              </Row>
              <Row label="Reopen on exit" sub="Restore it when the game closes">
                <div
                  className={`switch${(form as any).reopenOnExit ? " on" : ""}`}
                  onClick={() => setForm((f) => ({ ...f, reopenOnExit: !(f as any).reopenOnExit } as any))}
                />
              </Row>
            </Section>
          </div>

          <div className="edit-save-row" style={{ gridColumn: "1 / -1", display: "flex", gap: 8 }}>
            <button className="btn btn-primary" onClick={save} type="button">Save changes</button>
            <button className="btn btn-ghost" onClick={back} type="button">Cancel</button>
            <button
              className="btn btn-ghost"
              type="button"
              style={{ marginLeft: "auto" }}
              onClick={async () => {
                try {
                  const { invoke } = await import("@tauri-apps/api/core");
                  await invoke("open_instance_folder", {
                    instanceId: inst.id.toString(),
                    instanceName: inst.name,
                    buildPath: inst.buildPath || gameDir || null,
                  });
                } catch (err) {
                  console.error("Failed to open build folder:", err);
                  toast("Failed to open folder", "warn");
                }
              }}
            >
              Open folder
            </button>
          </div>
        </div>
      )}

      {/* ══════════════ MODS / RP / SHADERS ══════════════ */}
      {(tab === "mods" || tab === "rp" || tab === "shaders") && (
        <div>
          <div className="edit-section-head">
            <h3 style={{ textTransform: "capitalize" }}>
              {tab === "rp" ? "Resource packs" : tab === "shaders" ? "Shaders" : "Mods"}
              <span className="muted" style={{ fontWeight: 400, marginLeft: 6 }}>{curMods.length}</span>
            </h3>
            <div style={{ flex: 1 }} />
            <div className="search-box" style={{ width: 220 }}>
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5}>
                <circle cx={7} cy={7} r={4.5} /><path d="m10.5 10.5 3 3" strokeLinecap="round" />
              </svg>
              <input
                placeholder={`Search ${curLabel}…`}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>

          {curMods.length === 0 ? (
            <div className="edit-empty">
              <div className="edit-empty__title">
                {searchQuery || filterState.loaders.length > 0 ? `No ${curLabel} found` : `No ${curLabel} installed`}
              </div>
              <div className="edit-empty__sub">
                {searchQuery || filterState.loaders.length > 0
                  ? "Try adjusting your search or filters."
                  : `Browse the ${curLabel} library to find something.`}
              </div>
              <button
                className="btn btn-ghost"
                style={{ marginTop: 12 }}
                type="button"
                onClick={() => setPage(tab === "rp" ? "resourcepacks" : tab === "shaders" ? "shaders" : "mods")}
              >
                Browse {curLabel}
              </button>
            </div>
          ) : (
            <div className="edit-list">
              <div className="edit-list__head">
                <div className="col-handle" />
                <div className="col-icon" />
                <div className="col-name">Name</div>
                <div className="col-meta">Loader · Version</div>
                <div className="col-actions" />
              </div>

              {curMods.map((mod) => (
                <div
                  key={mod.id}
                  ref={(el) => {
                    if (el) cardRefs.current.set(mod.id, el);
                    else cardRefs.current.delete(mod.id);
                  }}
                  className={`edit-mod${dragSrcId === mod.id ? " is-dragging" : ""}${dragOver === mod.id ? " is-over" : ""}`}
                  onClick={() => {
                    if (!dragSrcId) {
                      openModDetail({
                        id: mod.id,
                        name: mod.name,
                        desc: mod.desc,
                        iconUrl: mod.iconUrl,
                        loaders: mod.loader ? [mod.loader] : [],
                        ver: mod.ver,
                        dl: mod.dl,
                        r: mod.r,
                        type: mod.type || (tab === "rp" ? "resourcepack" : tab === "shaders" ? "shader" : "mod"),
                      }, "instance-edit");
                    }
                  }}
                >
                  <div
                    className="edit-mod__handle"
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      dragSrcIdRef.current = mod.id;
                      setDragSrcId(mod.id);

                      function onMove(ev: PointerEvent) {
                        let found: string | null = null;
                        cardRefs.current.forEach((el, id) => {
                          if (id === dragSrcIdRef.current) return;
                          const r = el.getBoundingClientRect();
                          if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) found = id;
                        });
                        setDragOver(found);
                      }

                      function onUp() {
                        document.removeEventListener("pointermove", onMove);
                        document.removeEventListener("pointerup", onUp);
                        setDragOver((prev) => {
                          if (prev && prev !== dragSrcIdRef.current) handleDrop(prev);
                          return null;
                        });
                        dragSrcIdRef.current = null;
                        setDragSrcId(null);
                      }

                      document.addEventListener("pointermove", onMove);
                      document.addEventListener("pointerup", onUp);
                    }}
                  >
                    {[0, 1, 2].map((i) => <span key={i} />)}
                  </div>

                  <div className="edit-mod__icon" style={{ background: pal(mod.id) + "22" }}>
                    {mod.iconUrl
                      ? <img src={mod.iconUrl} alt="" onError={(e) => (e.currentTarget.style.display = "none")} />
                      : <span style={{ color: pal(mod.id) }}>{mod.name.slice(0, 2).toUpperCase()}</span>}
                  </div>

                  <div className="edit-mod__info">
                    <div className="edit-mod__name">{mod.name}</div>
                    {mod.desc && <div className="edit-mod__sub">{mod.desc}</div>}
                  </div>

                  <div className="edit-mod__meta">
                    {mod.loader && <span className="project-chip">{mod.loader}</span>}
                    {mod.ver && <span className="project-chip project-chip--mono">{mod.ver}</span>}
                  </div>

                  <div className="edit-mod__actions">
                    {mod.filename && (
                      <button
                        type="button"
                        className="edit-mod__action"
                        title="Show in folder"
                        onClick={async (e) => {
                          e.stopPropagation();
                          try {
                            const { invoke } = await import("@tauri-apps/api/core");
                            const filePath = await invoke<string>("get_mod_file_path", {
                              instanceId: inst!.id.toString(),
                              instanceName: inst!.name,
                              modType: mod.type || "mod",
                              filename: mod.filename,
                              buildPath: inst!.buildPath || gameDir || null,
                            });
                            await invoke("reveal_file", { path: filePath });
                          } catch (err) {
                            toast(`Failed to open folder: ${err}`, "warn");
                          }
                        }}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                          <path d="M3 7v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-6l-2-2H5a2 2 0 0 0-2 2Z" />
                        </svg>
                      </button>
                    )}
                    <button
                      type="button"
                      className="edit-mod__action edit-mod__action--danger"
                      title="Remove"
                      onClick={async (e) => { e.stopPropagation(); await removeMod(mod.id); }}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                      </svg>
                    </button>
                  </div>
                </div>
              ))}

              <button
                className="btn btn-ghost"
                style={{ marginTop: 12, alignSelf: "flex-start" }}
                type="button"
                onClick={() => setPage(tab === "rp" ? "resourcepacks" : tab === "shaders" ? "shaders" : "mods")}
              >
                Browse {curLabel}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ══════════════ JAVA ══════════════ */}
      {tab === "java" && (
        <div className="edit-columns edit-columns--2">
          <div className="edit-stack">
            <div className="panel">
              <div className="panel__head">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" /><polyline points="9 22 9 12 15 12 15 22" />
                </svg>
                Build location
              </div>
              <div className="panel__body">
                <div className="panel__hint">Where mods, shaders and resource packs are stored.</div>
                <div className="path-field">
                  <div className="path-field__icon">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2Z" />
                    </svg>
                  </div>
                  <div className={`path-field__value${form.buildPath ? "" : " is-empty"}`}>
                    {form.buildPath || "Default location"}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <button
                    className="btn btn-ghost btn-sm"
                    type="button"
                    onClick={async () => {
                      try {
                        const { open } = await import("@tauri-apps/plugin-dialog");
                        const selected = await open({ directory: true, multiple: false, title: "Select build folder" });
                        if (selected) setForm((f) => ({ ...f, buildPath: selected as string }));
                      } catch (err) {
                        console.error("Failed to open folder dialog:", err);
                        toast("Failed to open folder selector", "warn");
                      }
                    }}
                  >
                    Browse
                  </button>
                  {form.buildPath && (
                    <>
                      <button
                        className="btn btn-ghost btn-sm"
                        type="button"
                        onClick={async () => {
                          try {
                            const { invoke } = await import("@tauri-apps/api/core");
                            await invoke("open_instance_folder", {
                              instanceId: inst.id.toString(),
                              instanceName: inst.name,
                              buildPath: form.buildPath || gameDir || null,
                            });
                          } catch (err) {
                            console.error("Failed to open build folder:", err);
                            toast("Failed to open folder", "warn");
                          }
                        }}
                      >
                        Open
                      </button>
                      <button
                        className="btn btn-ghost btn-sm"
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, buildPath: undefined }))}
                      >
                        Clear
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="panel panel--grow">
              <div className="panel__head">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                  <rect x={2} y={3} width={20} height={14} rx={2} /><path d="M8 21h8M12 17v4" />
                </svg>
                Window
              </div>
              <div className="panel__body">
                <div className="panel__hint">Window size on launch.</div>
                <div className="resolution-row">
                  <div style={{ flex: 1 }}>
                    <label className="field-label">Width</label>
                    <input
                      className="form-input"
                      type="number"
                      value={form.resW ?? 1280}
                      onChange={(e) => setForm((f) => ({ ...f, resW: +e.target.value }))}
                    />
                  </div>
                  <div className="resolution-times">×</div>
                  <div style={{ flex: 1 }}>
                    <label className="field-label">Height</label>
                    <input
                      className="form-input"
                      type="number"
                      value={form.resH ?? 720}
                      onChange={(e) => setForm((f) => ({ ...f, resH: +e.target.value }))}
                    />
                  </div>
                </div>
                <div className="res-presets">
                  {([["1280", "720"], ["1920", "1080"], ["2560", "1440"]] as const).map(([w, h]) => {
                    const active = String(form.resW ?? 1280) === w && String(form.resH ?? 720) === h;
                    return (
                      <button
                        key={w}
                        type="button"
                        className={`res-preset${active ? " active" : ""}`}
                        onClick={() => setForm((f) => ({ ...f, resW: +w, resH: +h }))}
                      >
                        {w}×{h}
                      </button>
                    );
                  })}
                </div>
                <div className="setting-row" style={{ marginTop: "auto" }}>
                  <div className="setting-row__label">
                    Fullscreen
                    <div className="setting-row__sub">Launch in fullscreen mode</div>
                  </div>
                  <div
                    className={`switch${(form as any).fullscreen ? " on" : ""}`}
                    onClick={() => {
                      const newFullscreen = !(form as any).fullscreen;
                      if (newFullscreen) {
                        const screenWidth = window.screen.width;
                        const screenHeight = window.screen.height;
                        setForm((f) => ({ ...f, fullscreen: true, resW: screenWidth, resH: screenHeight }));
                        toast(`Resolution set to ${screenWidth}×${screenHeight}`, "info");
                      } else {
                        setForm((f) => ({ ...f, fullscreen: false }));
                      }
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="edit-stack">
            <div className="panel">
              <div className="panel__head">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                  <rect x={2} y={6} width={20} height={12} rx={2} /><path d="M6 6V4M10 6V4M14 6V4M18 6V4M6 20v-2M10 20v-2M14 20v-2M18 20v-2" />
                </svg>
                Memory
              </div>
              <div className="panel__body">
                {(() => {
                  const currentRam = form.ram ?? 4096;
                  const modCount = inst.installedMods.length;

                  let recommendedMin = 2048;
                  let recommendedMax = 4096;
                  let statusMessage = "";
                  let statusColor = "var(--accent)";
                  let buildType = "";

                  if (modCount === 0) {
                    recommendedMin = 2048; recommendedMax = 4096; buildType = "Vanilla";
                  } else if (modCount <= 20) {
                    recommendedMin = 3072; recommendedMax = 6144; buildType = "light pack";
                  } else if (modCount <= 50) {
                    recommendedMin = 4096; recommendedMax = 8192; buildType = "medium pack";
                  } else if (modCount <= 100) {
                    recommendedMin = 6144; recommendedMax = 10240; buildType = "heavy pack";
                  } else {
                    recommendedMin = 8192; recommendedMax = 12288; buildType = "very heavy pack";
                  }

                  if (currentRam < recommendedMin) {
                    statusColor = "var(--danger)";
                    statusMessage = `Not enough for a ${buildType} — needs ${(recommendedMin / 1024).toFixed(0)} GB or more`;
                  } else if (currentRam <= recommendedMax) {
                    statusColor = "var(--accent)";
                    statusMessage = `Optimal for a ${buildType}`;
                  } else if (currentRam <= 12288) {
                    statusColor = "var(--warn)";
                    statusMessage = `High — a ${buildType} runs best up to ${(recommendedMax / 1024).toFixed(0)} GB`;
                  } else {
                    statusColor = "var(--danger)";
                    statusMessage = "Excessive — may hurt system performance";
                  }

                  const RAM_PRESETS = ramPresetsMb(maxRamMb);

                  return (
                    <>
                      <div>
                        <div className="ram-readout">
                          <span className="ram-readout__value" style={{ color: statusColor }}>
                            {currentRam >= 1024 ? (currentRam / 1024).toFixed(currentRam % 1024 === 0 ? 0 : 1) : currentRam}
                          </span>
                          <span className="ram-readout__unit">{currentRam >= 1024 ? "GB" : "MB"}</span>
                        </div>
                        <div className="ram-status" style={{ marginTop: 2 }}>{statusMessage}</div>
                      </div>

                      <input
                        type="range"
                        className="range-input"
                        min={512}
                        max={maxRamMb}
                        step={512}
                        value={currentRam}
                        onChange={(e) => setForm((f) => ({ ...f, ram: +e.target.value }))}
                        style={{ width: "100%", accentColor: statusColor }}
                      />

                      <div className="ram-presets">
                        {RAM_PRESETS.map(({ gb, label, hint }) => {
                          const mb = gb * 1024;
                          const activePreset = currentRam === mb;
                          const isRecommended = mb >= recommendedMin && mb <= recommendedMax;
                          return (
                            <button
                              key={gb}
                              type="button"
                              title={hint}
                              className={`ram-preset${activePreset ? " active" : ""}${isRecommended ? " recommended" : ""}`}
                              onClick={() => setForm((f) => ({ ...f, ram: mb }))}
                            >
                              {gb} GB
                              <small>{hint || label}</small>
                            </button>
                          );
                        })}
                      </div>
                    </>
                  );
                })()}
              </div>
            </div>

            <div className="panel panel--grow">
              <div className="panel__head">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="16 18 22 12 16 6" /><polyline points="8 6 2 12 8 18" />
                </svg>
                Java runtime
              </div>
              <div className="panel__body">
                <div>
                  <label className="field-label">Java executable path</label>
                  <div className="path-field">
                    <div className="path-field__icon">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="16 18 22 12 16 6" /><polyline points="8 6 2 12 8 18" />
                      </svg>
                    </div>
                    <input
                      placeholder="/usr/bin/java  (auto-detect)"
                      value={form.javaPath ?? ""}
                      onChange={(e) => setForm((f) => ({ ...f, javaPath: e.target.value }))}
                    />
                  </div>
                  <div className="panel__hint" style={{ marginTop: 4 }}>Leave blank to auto-detect.</div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
                  <label className="field-label">JVM arguments</label>
                  <textarea
                    className="form-input"
                    placeholder={"-XX:+UseG1GC\n-XX:+UnlockExperimentalVMOptions"}
                    value={form.jvmArgs ?? ""}
                    onChange={(e) => setForm((f) => ({ ...f, jvmArgs: e.target.value }))}
                    style={{ flex: 1, minHeight: 90, resize: "vertical", fontFamily: "var(--font-mono)", fontSize: 11.5, lineHeight: 1.6 }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div style={{ gridColumn: "1 / -1" }}>
            <button className="btn btn-primary" onClick={save} type="button">Save Java settings</button>
          </div>
        </div>
      )}

      {/* ══════════════ BACKUPS ══════════════ */}
      {tab === "backup" && (
        <div>
          <div className="edit-section-head">
            <div>
              <h3>Backups</h3>
              <div className="panel__hint" style={{ marginTop: 2 }}>Snapshots of this instance that can be restored at any time.</div>
            </div>
            <div style={{ flex: 1 }} />
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              onClick={() => {
                useStore.getState().addBackup({
                  id: Date.now(),
                  instId: inst.id,
                  instName: inst.name,
                  instIcon: inst.icon,
                  instColor: inst.color,
                  date: new Date().toISOString(),
                  label: `Backup — ${new Date().toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}`,
                  snapshot: { ...inst },
                });
                toast("Backup created", "success");
              }}
            >
              New backup
            </button>
          </div>

          {backups.length === 0 ? (
            <div className="edit-empty">
              <div className="edit-empty__title">No backups yet</div>
              <div className="edit-empty__sub">Create one before installing new mods.</div>
            </div>
          ) : (
            <div className="backup-list">
              {backups.map((b) => (
                <div key={b.id} className="backup-item">
                  <div className="backup-item__icon">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                    </svg>
                  </div>
                  <div className="backup-item__info">
                    <div className="backup-item__name">{b.label}</div>
                    <div className="backup-item__meta">
                      {new Date(b.date).toLocaleString()} · {b.snapshot.installedMods.length} mods
                    </div>
                  </div>
                  <div className="backup-item__actions">
                    <button
                      className="btn btn-ghost btn-sm"
                      type="button"
                      onClick={() => { updateInstance(inst.id, { installedMods: b.snapshot.installedMods }); toast("Restored", "success"); }}
                    >
                      Restore
                    </button>
                    <button
                      className="edit-mod__action"
                      type="button"
                      title="Open backups folder"
                      onClick={async () => {
                        try {
                          const { invoke } = await import("@tauri-apps/api/core");
                          await invoke("open_backups_folder");
                        } catch (err) {
                          console.error("Failed to open backups folder:", err);
                          toast("Failed to open folder", "warn");
                        }
                      }}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                        <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2Z" />
                      </svg>
                    </button>
                    <button
                      className="edit-mod__action edit-mod__action--danger"
                      type="button"
                      title="Delete backup"
                      onClick={() => { useStore.getState().removeBackup(b.id); toast("Backup deleted", "info"); }}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                      </svg>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {compatDialog && (
        <div className="modal-overlay" onClick={() => { /* closes via the X button only */ }}>
          <div className="compat-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="compat-dialog__head">
              <div>
                <div className="compat-dialog__title">Mods compatibility check</div>
                <div className="compat-dialog__sub">
                  Loader/version changed to <b>{compatDialog.targetLoader}</b> · <b>{compatDialog.targetVersion}</b>
                </div>
              </div>
              <button className="close-btn" type="button" onClick={() => setCompatDialog(null)} title="Close">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
                  <path d="m6 6 12 12M18 6 6 18" />
                </svg>
              </button>
            </div>

            <div className="compat-dialog__body">
              {compatDialog.checking ? (
                <div className="muted" style={{ fontSize: 13 }}>Checking installed mods…</div>
              ) : (() => {
                const incompatible = compatDialog.results.filter((r) => r.status === "incompatible");
                const compatible = compatDialog.results.filter((r) => r.status === "compatible");
                const unknown = compatDialog.results.filter((r) => r.status === "unknown");
                const updatable = compatible.filter((r) => r.needsFileUpdate);

                return (
                  <>
                    <div className="compat-counts">
                      <span className="project-chip">{compatible.length} compatible</span>
                      <span className="project-chip project-chip--danger">{incompatible.length} incompatible</span>
                      <span className="project-chip">{unknown.length} unknown</span>
                    </div>

                    {incompatible.length > 0 && (
                      <div className="compat-group">
                        <div className="compat-group__title compat-group__title--danger">Incompatible mods</div>
                        {incompatible.slice(0, 8).map((item) => (
                          <div key={item.mod.id} className="compat-mod">
                            {item.mod.name}
                            {item.reason && <span className="compat-mod__reason"> — {item.reason}</span>}
                          </div>
                        ))}
                        {incompatible.length > 8 && (
                          <div className="compat-mod__reason" style={{ marginTop: 4, fontSize: 11.5 }}>+{incompatible.length - 8} more</div>
                        )}
                      </div>
                    )}

                    {unknown.length > 0 && (
                      <div className="panel__hint">Some local mods could not be verified automatically.</div>
                    )}
                  </>
                );
              })()}
            </div>

            <div className="compat-dialog__footer">
              {(() => {
                const incompatible = compatDialog.results.filter((r) => r.status === "incompatible");
                const updatable = compatDialog.results.filter((r) => r.status === "compatible" && r.needsFileUpdate);
                return (
                  <>
                    <button className="btn btn-ghost" type="button" onClick={cancelVersionLoaderChange}>Cancel</button>
                    <button
                      className="btn btn-primary"
                      type="button"
                      onClick={updateCompatibleAndRemoveIncompatible}
                      disabled={updatable.length === 0 && incompatible.length === 0}
                    >
                      Update {updatable.length} · Remove {incompatible.length}
                    </button>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

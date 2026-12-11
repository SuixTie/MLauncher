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

// ── Reusable section card ────────────────────────────────────────
function Section({ title, icon, children, grow }: { title: string; icon: React.ReactNode; children: React.ReactNode; grow?: boolean }) {
  return (
    <div style={{
      background: "var(--bg-surface)", border: "1px solid var(--border)",
      borderRadius: 12, overflow: "hidden",
      display: "flex", flexDirection: "column",
      ...(grow ? { flex: 1 } : {}),
    }}>
      <div style={{
        padding: "13px 18px", borderBottom: "1px solid var(--border)",
        display: "flex", alignItems: "center", gap: 8,
        fontSize: 13, fontWeight: 700, flexShrink: 0,
      }}>
        <span style={{ color: "var(--accent)", display: "flex" }}>{icon}</span>
        {title}
      </div>
      <div style={{ padding: "16px 18px", display: "flex", flexDirection: "column", flex: 1 }}>{children}</div>
    </div>
  );
}

// ── Row inside section ───────────────────────────────────────────
function Row({ label, sub, children }: { label: string; sub?: string; children: React.ReactNode }) {
  return (
    <div style={{
      display: "flex", alignItems: "center", gap: 16,
      padding: "10px 0", borderBottom: "1px solid var(--border)",
    }}>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 13.5, fontWeight: 600 }}>{label}</div>
        {sub && <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>{sub}</div>}
      </div>
      <div style={{ flexShrink: 0 }}>{children}</div>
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
    <div className="page active" id="pg-instance-edit" style={{ paddingBottom: 140 }}>

      {/* ── Back button ── */}
      <div className="detail-back" onClick={back} style={{ marginBottom: 16 }}>
        <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
          <polyline points="15 18 9 12 15 6" />
        </svg>
        Back to {instEditFromPage === "home" ? "Home" : "Instances"}
      </div>

      {/* ── Instance header card ── */}
      <div style={{
        display: "flex", alignItems: "center", gap: 18, marginBottom: 20,
        background: "var(--bg-surface)", border: "1px solid var(--border)",
        borderRadius: 14, padding: "18px 22px",
        position: "relative", overflow: "hidden",
      }}>
        {/* Accent glow */}
        <div style={{
          position: "absolute", inset: 0, pointerEvents: "none",
          background: `linear-gradient(120deg, ${form.color || inst.color}10 0%, transparent 60%)`,
        }} />
        {/* Icon */}
        <div style={{
          width: 60, height: 60, borderRadius: 14, flexShrink: 0, zIndex: 1,
          background: form.iconBg || inst.iconBg, border: `2px solid ${form.color || inst.color}40`,
          display: "flex", alignItems: "center", justifyContent: "center", fontSize: 30,
          overflow: "hidden",
        }}>
          {form.iconUrl ? (
            <img 
              src={form.iconUrl} 
              alt={form.name || inst.name}
              style={{ 
                width: "100%", height: "100%", objectFit: "cover", borderRadius: 12 
              }}
              onError={(e) => {
                // Fallback to default icon if image fails to load
                const target = e.currentTarget;
                target.style.display = "none";
                const fallback = document.createElement("div");
                fallback.style.cssText = `
                  width: 100%; height: 100%; display: flex; align-items: center; justify-content: center;
                  background: ${form.iconBg || inst.iconBg}; color: ${form.color || inst.color}; font-weight: 700; font-size: 24px;
                  border-radius: 12px;
                `;
                fallback.textContent = (form.name || inst.name).charAt(0).toUpperCase();
                target.parentElement?.appendChild(fallback);
              }}
            />
          ) : (
            <div style={{
              width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
              background: form.iconBg || inst.iconBg, color: form.color || inst.color, fontWeight: 700, fontSize: 24,
              borderRadius: 12,
            }}>
              {(form.name || inst.name).charAt(0).toUpperCase()}
            </div>
          )}
        </div>
        {/* Info */}
        <div style={{ flex: 1, zIndex: 1 }}>
          <div style={{ fontSize: 18, fontWeight: 800, marginBottom: 4 }}>{inst.name}</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {[inst.version, inst.loader, `${inst.installedMods.length} mods`, `${((inst.ram ?? 4096) / 1024).toFixed(0)}GB RAM`].map((v) => (
              <span key={v} style={{
                fontSize: 11, fontWeight: 600, padding: "2px 8px",
                background: "var(--bg-overlay)", border: "1px solid var(--border)",
                borderRadius: 6, color: "var(--text-secondary)",
                fontFamily: "'JetBrains Mono',monospace",
              }}>{v}</span>
            ))}
          </div>
        </div>
        {/* Actions */}
        <div style={{ display: "flex", gap: 8, zIndex: 1 }}>
          <button className="btn btn-ghost" onClick={back}>Cancel</button>
          <button className="btn btn-ghost" onClick={save}>Save</button>
          <button className="btn btn-primary" onClick={() => toast(`Launching ${inst.name}…`, "info")}>
            <svg width={12} height={12} viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
            Play
          </button>
        </div>
      </div>

      {/* ── Tabs ── */}
      <div style={{
        display: "flex", gap: 2, marginBottom: 20,
        borderBottom: "1px solid var(--border)",
      }}>
        {TABS.map(([id, label]) => (
          <div
            key={id}
            onClick={() => setTab(id as any)}
            style={{
              padding: "8px 14px", fontSize: 12.5, fontWeight: 600, cursor: "pointer",
              borderBottom: `2px solid ${tab === id ? "var(--accent)" : "transparent"}`,
              color: tab === id ? "var(--accent)" : "var(--text-secondary)",
              marginBottom: -1, transition: "all .15s", whiteSpace: "nowrap",
            }}
          >
            {label}
          </div>
        ))}
      </div>

      {/* ══════════════════════════════════════════
          GENERAL TAB
      ══════════════════════════════════════════ */}
      {tab === "general" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 20, alignItems: "stretch" }}>
          
          {/* Left Column: Identity & Loader */}
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <Section title="Identity" icon={
              <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx={12} cy={7} r={4}/>
              </svg>
            }>
              {/* Name + Version row */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 14 }}>
                <div>
                  <label className="form-label">Instance Name</label>
                  <input
                    className="form-input"
                    value={form.name ?? ""}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="My Modpack"
                  />
                </div>
                <div>
                  <label className="form-label">Minecraft Version</label>
                  <VersionSelect
                    value={form.version ?? ""}
                    onChange={(v) => handleVersionOrLoaderChange({ version: v })}
                    options={MC_VERSIONS}
                  />
                </div>
              </div>

              {/* Icon picker */}
              <label className="form-label">Icon</label>
              
              {/* Simple upload button */}
              <div style={{ marginBottom: 12 }}>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    console.log("File input change");
                    const file = e.target.files?.[0];
                    if (file) {
                      console.log("Selected file:", file.name);
                      handleIconFile(file);
                    }
                    e.target.value = '';
                  }}
                  style={{ display: "none" }}
                  id="icon-upload"
                />
                <button
                  type="button"
                  onClick={() => {
                    console.log("Click to upload");
                    const input = document.getElementById("icon-upload") as HTMLInputElement;
                    if (input) {
                      input.click();
                    }
                  }}
                  style={{
                    display: "flex", alignItems: "center", gap: 8,
                    padding: "8px 12px", borderRadius: 8, cursor: "pointer",
                    border: "1px solid var(--border)", background: "var(--bg-raised)",
                    fontSize: 12, fontWeight: 600, color: "var(--text-secondary)",
                    transition: "all .15s",
                  }}
                >
                  <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                    <rect x={3} y={3} width={18} height={18} rx={2} ry={2}/>
                    <circle cx={8.5} cy={8.5} r={1.5}/>
                    <polyline points="21 15 16 10 5 21"/>
                  </svg>
                  Upload Icon
                </button>
              </div>

              {/* Drag & Drop area */}
              <div 
                ref={dropZoneRef}
                className="icon-drop-zone"
                onDragEnter={(e) => { 
                  console.log("DragEnter");
                  e.preventDefault(); 
                  e.stopPropagation(); 
                  setIsDragOverIcon(true); 
                }}
                onDragOver={(e) => { 
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                }}
                onDragLeave={(e) => {
                  console.log("DragLeave", e.relatedTarget);
                  // Проверяем, что мышь покинула именно эту зону, а не перешла на дочерний элемент
                  const related = e.relatedTarget as Node | null;
                  if (!related || !e.currentTarget.contains(related)) {
                    setIsDragOverIcon(false);
                  }
                }}
                onDrop={(e) => {
                  console.log("Drop event");
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDragOverIcon(false);
                  const file = e.dataTransfer.files[0];
                  console.log("Dropped file:", file);
                  if (file) {
                    handleIconFile(file);
                  }
                }}
                style={{
                  border: `2px dashed ${isDragOverIcon ? "var(--accent)" : "var(--border)"}`,
                  borderRadius: 12,
                  padding: 20,
                  textAlign: "center",
                  background: isDragOverIcon ? "color-mix(in srgb,var(--accent) 8%,transparent)" : "var(--bg-raised)",
                  transition: "all .2s",
                  marginBottom: 12,
                  minHeight: 80,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "copy",
                }}
              >
                <div style={{ 
                  fontSize: 13, 
                  color: isDragOverIcon ? "var(--accent)" : "var(--text-muted)",
                  pointerEvents: "none"
                }}>
                  {isDragOverIcon
                    ? "Drop image here"
                    : <span>Drag & drop or <kbd style={{ fontSize: 11, background: "var(--bg-overlay)", border: "1px solid var(--border)", borderRadius: 4, padding: "1px 5px", fontFamily: "'JetBrains Mono',monospace" }}>Ctrl+V</kbd> to paste</span>
                  }
                </div>
              </div>

              {/* Remove icon button (only shown when custom icon exists) */}
              {form.iconUrl && form.icon === "custom" && (
                <div style={{ marginBottom: 14 }}>
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, iconUrl: undefined, icon: undefined }))}
                    style={{
                      padding: "6px 12px", fontSize: 12, borderRadius: 6,
                      border: "1px solid var(--border)", background: "var(--bg-raised)",
                      color: "var(--text-muted)", cursor: "pointer", transition: "all .15s",
                      display: "flex", alignItems: "center", gap: 6,
                    }}
                    onMouseEnter={(e) => {
                      (e.currentTarget as HTMLElement).style.color = "var(--red)";
                      (e.currentTarget as HTMLElement).style.borderColor = "var(--red)";
                    }}
                    onMouseLeave={(e) => {
                      (e.currentTarget as HTMLElement).style.color = "var(--text-muted)";
                      (e.currentTarget as HTMLElement).style.borderColor = "var(--border)";
                    }}
                  >
                    <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                      <polyline points="3 6 5 6 21 6"/>
                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                    </svg>
                    Remove Custom Icon
                  </button>
                </div>
              )}

              {/* Media upload (separate from avatar/icon) */}
              <label className="form-label">Media</label>

              <div style={{ marginBottom: 12 }}>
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

                <button
                  type="button"
                  onClick={() => {
                    const input = document.getElementById("media-icon-upload") as HTMLInputElement | null;
                    input?.click();
                  }}
                  style={{
                    display: "flex", alignItems: "center", gap: 8,
                    padding: "8px 12px", borderRadius: 8, cursor: "pointer",
                    border: "1px solid var(--border)", background: "var(--bg-raised)",
                    fontSize: 12, fontWeight: 600, color: "var(--text-secondary)",
                    transition: "all .15s",
                  }}
                >
                  <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                    <rect x={3} y={3} width={18} height={18} rx={2} ry={2}/>
                    <circle cx={8.5} cy={8.5} r={1.5}/>
                    <polyline points="21 15 16 10 5 21"/>
                  </svg>
                  Upload Media
                </button>
              </div>

              <div
                ref={mediaDropZoneRef}
                className="icon-drop-zone"
                onDragEnter={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDragOverIcon(false);
                  setIsDragOverMediaIcon(true);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = "copy";
                }}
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
                style={{
                  border: `2px dashed ${isDragOverMediaIcon ? "var(--accent)" : "var(--border)"}`,
                  borderRadius: 12,
                  padding: 20,
                  textAlign: "center",
                  background: isDragOverMediaIcon ? "color-mix(in srgb,var(--accent) 8%,transparent)" : "var(--bg-raised)",
                  transition: "all .2s",
                  marginBottom: 12,
                  minHeight: 80,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "copy",
                }}
              >
                <div style={{ fontSize: 13, color: isDragOverMediaIcon ? "var(--accent)" : "var(--text-muted)", pointerEvents: "none" }}>
                  {isDragOverMediaIcon
                    ? "Drop media image here"
                    : (
                      <span>
                        Drag & drop or{" "}
                        <kbd style={{ fontSize: 11, background: "var(--bg-overlay)", border: "1px solid var(--border)", borderRadius: 4, padding: "1px 5px", fontFamily: "'JetBrains Mono',monospace" }}>
                          Ctrl+V
                        </kbd>{" "}
                        to paste
                      </span>
                    )}
                </div>
              </div>

              {form.mediaIconUrl && (
                <div style={{ marginBottom: 14 }}>
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, mediaIconUrl: undefined }))}
                    style={{
                      padding: "6px 12px", fontSize: 12, borderRadius: 6,
                      border: "1px solid var(--border)", background: "var(--bg-raised)",
                      color: "var(--text-muted)", cursor: "pointer", transition: "all .15s",
                      display: "flex", alignItems: "center", gap: 6,
                    }}
                    onMouseEnter={(e) => {
                      (e.currentTarget as HTMLElement).style.color = "var(--red)";
                      (e.currentTarget as HTMLElement).style.borderColor = "var(--red)";
                    }}
                    onMouseLeave={(e) => {
                      (e.currentTarget as HTMLElement).style.color = "var(--text-muted)";
                      (e.currentTarget as HTMLElement).style.borderColor = "var(--border)";
                    }}
                  >
                    <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                      <polyline points="3 6 5 6 21 6"/>
                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                    </svg>
                    Remove Media
                  </button>
                </div>
              )}

              {/* Colour picker */}
              <label className="form-label">Colour</label>
              <ColourPicker
                value={form.color ?? "#1bd96a"}
                onChange={(c) => setForm((f) => ({ ...f, color: c, iconBg: c + "18" }))}
                presets={COLORS}
              />
            </Section>

            <Section grow title="Loader" icon={
              <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
              </svg>
            }>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(5,1fr)", gap: 8 }}>
                {LOADERS.map((l) => {
                  const active = form.loader === l.id;
                    return (
                      <div
                        key={l.id}
                        onClick={() => handleVersionOrLoaderChange({ loader: l.id })}
                        style={{
                          padding: "12px 8px", borderRadius: 10, cursor: "pointer",
                          textAlign: "center", transition: "all .15s",
                        border: `1px solid ${active ? l.color + "60" : "var(--border)"}`,
                        background: active ? l.color + "18" : "var(--bg-raised)",
                      }}
                    >
                      <div style={{
                        fontSize: 11.5, fontWeight: 700,
                        color: active ? l.color : "var(--text-secondary)",
                      }}>
                        {l.id}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Section>
          </div>

          {/* Right Column: Tags & Notes */}
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <Section title="Tags" icon={
              <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1={7} y1={7} x2={7.01} y2={7}/>
              </svg>
            }>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {TAGS_OPT.map((t) => {
                  const on = (form.tags ?? []).includes(t);
                  return (
                    <div
                      key={t}
                      className={`fp-chip${on ? " on" : ""}`}
                      onClick={() => {
                        const tags = on
                          ? (form.tags ?? []).filter((x) => x !== t)
                          : [...(form.tags ?? []), t];
                        setForm((f) => ({ ...f, tags }));
                      }}
                    >
                      {t}
                    </div>
                  );
                })}
              </div>
            </Section>

            <Section grow title="Notes" icon={
              <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
              </svg>
            }>
              <textarea
                className="form-input"
                rows={3}
                placeholder="Notes about this instance…"
                value={form.notes ?? ""}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                style={{ resize: "none", flex: 1, minHeight: 80 }}
              />
            </Section>
          </div>

          {/* Third Column: Network & Launch */}
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <Section title="Network" icon={
              <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                <rect x={2} y={2} width={20} height={8} rx={2}/><rect x={2} y={14} width={20} height={8} rx={2}/>
                <line x1={6} y1={6} x2={6.01} y2={6}/><line x1={6} y1={18} x2={6.01} y2={18}/>
              </svg>
            }>
              <Row label="Auto-connect Server" sub="Join this server on launch">
                <input className="form-input" style={{ width: 180 }} placeholder="play.example.com:25565"
                  value={(form as any).serverAddress ?? ""}
                  onChange={(e) => setForm((f) => ({ ...f, serverAddress: e.target.value } as any))}
                />
              </Row>
              <Row label="Demo Mode" sub="Run instance in demo mode">
                <div
                  onClick={() => setForm((f) => ({ ...f, demoMode: !(f as any).demoMode } as any))}
                  style={{ width: 38, height: 22, borderRadius: 11, cursor: "pointer", transition: "background .2s", background: (form as any).demoMode ? "var(--accent)" : "var(--bg-overlay)", border: "1px solid var(--border)", position: "relative" }}
                >
                  <div style={{ position: "absolute", top: 2, left: (form as any).demoMode ? 18 : 2, width: 16, height: 16, borderRadius: "50%", background: "#fff", transition: "left .2s", boxShadow: "0 1px 3px rgba(0,0,0,.3)" }}/>
                </div>
              </Row>
            </Section>

            <Section grow title="Launch" icon={
              <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                <polygon points="5 3 19 12 5 21 5 3"/>
              </svg>
            }>
              <Row label="Pre-launch Command" sub="Runs before Minecraft starts">
                <input className="form-input" style={{ width: 180 }} placeholder="echo starting…"
                  value={(form as any).preLaunchCmd ?? ""}
                  onChange={(e) => setForm((f) => ({ ...f, preLaunchCmd: e.target.value } as any))}
                />
              </Row>
              <Row label="Post-exit Command" sub="Runs after Minecraft closes">
                <input className="form-input" style={{ width: 180 }} placeholder="echo done"
                  value={(form as any).postExitCmd ?? ""}
                  onChange={(e) => setForm((f) => ({ ...f, postExitCmd: e.target.value } as any))}
                />
              </Row>
              <Row label="Close Launcher on Launch" sub="Hide launcher while playing">
                <div
                  onClick={() => setForm((f) => ({ ...f, closeLauncher: !(f as any).closeLauncher } as any))}
                  style={{ width: 38, height: 22, borderRadius: 11, cursor: "pointer", transition: "background .2s", background: (form as any).closeLauncher ? "var(--accent)" : "var(--bg-overlay)", border: "1px solid var(--border)", position: "relative" }}
                >
                  <div style={{ position: "absolute", top: 2, left: (form as any).closeLauncher ? 18 : 2, width: 16, height: 16, borderRadius: "50%", background: "#fff", transition: "left .2s", boxShadow: "0 1px 3px rgba(0,0,0,.3)" }}/>
                </div>
              </Row>
              <Row label="Reopen on Exit" sub="Restore launcher when game closes">
                <div
                  onClick={() => setForm((f) => ({ ...f, reopenOnExit: !(f as any).reopenOnExit } as any))}
                  style={{ width: 38, height: 22, borderRadius: 11, cursor: "pointer", transition: "background .2s", background: (form as any).reopenOnExit ? "var(--accent)" : "var(--bg-overlay)", border: "1px solid var(--border)", position: "relative" }}
                >
                  <div style={{ position: "absolute", top: 2, left: (form as any).reopenOnExit ? 18 : 2, width: 16, height: 16, borderRadius: "50%", background: "#fff", transition: "left .2s", boxShadow: "0 1px 3px rgba(0,0,0,.3)" }}/>
                </div>
              </Row>
            </Section>
          </div>

          {/* Save buttons spanning both columns */}
          <div style={{ gridColumn: "1 / -1", display: "flex", gap: 8 }}>
            <button className="btn btn-primary" onClick={save}>Save Changes</button>
            <button className="btn btn-ghost" onClick={back}>Cancel</button>
            <button 
              className="btn btn-ghost" 
              onClick={async () => {
                try {
                  const { invoke } = await import('@tauri-apps/api/core');
                  await invoke('open_instance_folder', {
                    instanceId: inst.id.toString(),
                    instanceName: inst.name,
                    buildPath: inst.buildPath || gameDir || null
                  });
                } catch (err) {
                  console.error('Failed to open build folder:', err);
                  toast('Failed to open folder', 'warn');
                }
              }}
              style={{ marginLeft: 'auto' }}
            >
              Open Build Folder
            </button>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════
          MODS / RP / SHADERS TABS
      ══════════════════════════════════════════ */}
      {(tab === "mods" || tab === "rp" || tab === "shaders") && (
        <div>
          {/* Заголовок с поиском (как на странице модов) */}
          <div className="section-header" style={{ marginBottom: 14 }}>
            <h3 className="section-title">
              {tab === "rp" ? "Resource Packs" : tab === "shaders" ? "Shaders" : "Mods"}{" "}
              <span className="count-badge">
                {curMods.length}
              </span>
            </h3>
            <div style={{ flex: 1 }} />
            <div style={{ display: "flex", gap: 8 }}>
              <div className="search-box" style={{ width: 220 }}>
                <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                  <circle cx={11} cy={11} r={8} />
                  <path d="m21 21-4.35-4.35" />
                </svg>
                <input
                  placeholder={`Search ${curLabel}…`}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  style={{
                    background: "none", border: "none", outline: "none",
                    color: "var(--text-primary)", fontFamily: "'Outfit',sans-serif",
                    fontSize: 13.5, width: "100%",
                  }}
                />
              </div>
            </div>
          </div>

          {curMods.length === 0 ? (
            <div style={{
              display: "flex", flexDirection: "column",
              background: "var(--bg-surface)", border: "1px solid var(--border)", borderRadius: 12,
              overflow: "hidden",
            }}>
              {/* Empty state body */}
              <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "60px 20px" }}>
                
                
                <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6, color: "var(--text-primary)" }}>
                  {searchQuery || filterState.loaders.length > 0
                    ? `No ${curLabel} found` 
                    : `No ${curLabel} installed`}
                </div>
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  {searchQuery || filterState.loaders.length > 0
                    ? "Try adjusting your search or filters"
                    : `Browse the ${curLabel} library to find something.`}
                </div>
              </div>
              {/* Full-width button at bottom */}
              <button
                className="btn btn-primary"
                onClick={() => setPage(tab === "rp" ? "resourcepacks" : tab === "shaders" ? "shaders" : "mods")}
                style={{
                  width: "100%", borderRadius: 0, borderBottomLeftRadius: 12, borderBottomRightRadius: 12,
                  padding: "14px 0", fontSize: 13, fontWeight: 700,
                  borderTop: "1px solid var(--border)",
                  display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                }}
              >
                <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
                  <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
                </svg>
                Browse {curLabel}
              </button>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {/* Header row */}
              <div style={{
                display: "flex", alignItems: "center", gap: 10,
                padding: "0 10px 8px", borderBottom: "1px solid var(--border)",
                fontSize: 11, fontWeight: 700, textTransform: "uppercase",
                letterSpacing: ".08em", color: "var(--text-muted)",
              }}>
                <div style={{ width: 20 }} />
                <div style={{ width: 32 }} />
                <div style={{ flex: 1 }}>Name</div>
                <div style={{ width: 120 }}>Loader · Version</div>
                <div style={{ width: 24 }} />
              </div>

              {curMods.map((mod) => (
                <div
                  key={mod.id}
                  ref={(el) => {
                    if (el) cardRefs.current.set(mod.id, el);
                    else cardRefs.current.delete(mod.id);
                  }}
                  onMouseEnter={() => !dragSrcId && setHoveredMod(mod.id)}
                  onMouseLeave={() => setHoveredMod(null)}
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
                        type: mod.type || (tab === "rp" ? "resourcepack" : tab === "shaders" ? "shader" : "mod")
                      }, "instance-edit");
                    }
                  }}
                  style={{
                    display: "flex", alignItems: "center", gap: 10,
                    padding: "8px 10px", borderRadius: 10, cursor: dragSrcId ? "default" : "pointer",
                    background: dragOver === mod.id ? "color-mix(in srgb,var(--accent) 8%,var(--bg-raised))" : hoveredMod === mod.id && !dragSrcId ? "color-mix(in srgb,var(--accent) 4%,var(--bg-raised))" : "var(--bg-raised)",
                    border: `1px solid ${dragSrcId === mod.id ? "var(--border-light)" : dragOver === mod.id ? "var(--accent)" : hoveredMod === mod.id && !dragSrcId ? "var(--border-light)" : "var(--border)"}`,
                    opacity: dragSrcId === mod.id ? 0.4 : 1,
                    transition: "background .12s, border-color .12s, opacity .12s",
                  }}
                >
                  {/* Drag handle — global pointermove hit-testing */}
                  <div
                    style={{
                      width: 20, height: 28, display: "flex", flexDirection: "column",
                      alignItems: "center", justifyContent: "center", gap: 3,
                      cursor: dragSrcId === mod.id ? "grabbing" : "grab",
                      flexShrink: 0, opacity: dragSrcId === mod.id ? 0.6 : 0.35,
                      touchAction: "none", userSelect: "none",
                    }}
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      dragSrcIdRef.current = mod.id;
                      setDragSrcId(mod.id);

                      function onMove(ev: PointerEvent) {
                        // Hit-test every card to find which one is under cursor
                        let found: string | null = null;
                        cardRefs.current.forEach((el, id) => {
                          if (id === dragSrcIdRef.current) return;
                          const r = el.getBoundingClientRect();
                          if (ev.clientX >= r.left && ev.clientX <= r.right &&
                              ev.clientY >= r.top  && ev.clientY <= r.bottom) {
                            found = id;
                          }
                        });
                        setDragOver(found);
                      }

                      function onUp(ev: PointerEvent) {
                        document.removeEventListener('pointermove', onMove);
                        document.removeEventListener('pointerup', onUp);
                        // Read dragOver from ref-like approach via setDragOver callback
                        setDragOver(prev => {
                          if (prev && prev !== dragSrcIdRef.current) {
                            handleDrop(prev);
                          }
                          return null;
                        });
                        dragSrcIdRef.current = null;
                        setDragSrcId(null);
                      }

                      document.addEventListener('pointermove', onMove);
                      document.addEventListener('pointerup', onUp);
                    }}
                  >
                    {[0,1,2].map((i) => (
                      <span key={i} style={{ display: "block", width: 12, height: 2, background: "var(--text-muted)", borderRadius: 1, pointerEvents: "none" }} />
                    ))}
                  </div>

                  {/* Icon */}
                  <div style={{
                    width: 32, height: 32, borderRadius: 8, flexShrink: 0,
                    background: pal(mod.id) + "22", display: "flex",
                    alignItems: "center", justifyContent: "center", overflow: "hidden",
                  }}>
                    {mod.iconUrl
                      ? <img src={mod.iconUrl} width={32} height={32} style={{ objectFit: "cover" }} onError={(e) => (e.currentTarget.style.display = "none")} />
                      : <span style={{ fontSize: 14, fontWeight: 800, color: pal(mod.id), fontFamily: "'JetBrains Mono',monospace" }}>
                          {mod.name.slice(0, 2).toUpperCase()}
                        </span>}
                  </div>

                  {/* Info */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {mod.name}
                    </div>
                    {mod.desc && (
                      <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {mod.desc}
                      </div>
                    )}
                  </div>

                  {/* Meta */}
                  <div style={{ display: "flex", gap: 5, flexShrink: 0 }}>
                    {mod.loader && (
                      <span style={{
                        fontSize: 10, fontWeight: 700, padding: "2px 6px", borderRadius: 4,
                        background: "var(--bg-overlay)", color: "var(--text-muted)",
                        border: "1px solid var(--border)", fontFamily: "'JetBrains Mono',monospace",
                      }}>
                        {mod.loader}
                      </span>
                    )}
                    {mod.ver && (
                      <span style={{
                        fontSize: 10, fontWeight: 700, padding: "2px 6px", borderRadius: 4,
                        background: "var(--bg-overlay)", color: "var(--text-muted)",
                        border: "1px solid var(--border)", fontFamily: "'JetBrains Mono',monospace",
                      }}>
                        {mod.ver}
                      </span>
                    )}
                  </div>

                  {/* Show in folder */}
                  {mod.filename && (
                    <button
                      onClick={async (e) => {
                        e.stopPropagation();
                        try {
                          const { invoke } = await import('@tauri-apps/api/core');
                          const filePath = await invoke<string>('get_mod_file_path', {
                            instanceId: inst!.id.toString(),
                            instanceName: inst!.name,
                            modType: mod.type || 'mod',
                            filename: mod.filename,
                            buildPath: inst!.buildPath || gameDir || null
                          });
                          await invoke('reveal_file', { path: filePath });
                        } catch (err) {
                          console.error('Failed to reveal file:', err);
                          toast(`Failed to open folder: ${err}`, "warn");
                        }
                      }}
                      title="Show in folder"
                      style={{
                        width: 28, height: 28, borderRadius: 6, border: "none",
                        background: "none", cursor: "pointer", flexShrink: 0,
                        display: "flex", alignItems: "center", justifyContent: "center",
                        color: "var(--text-muted)", transition: "all .15s",
                      }}
                      onMouseEnter={(e) => {
                        (e.currentTarget as HTMLElement).style.color = "var(--accent)";
                        (e.currentTarget as HTMLElement).style.background = "color-mix(in srgb,var(--accent) 12%,transparent)";
                      }}
                      onMouseLeave={(e) => {
                        (e.currentTarget as HTMLElement).style.color = "var(--text-muted)";
                        (e.currentTarget as HTMLElement).style.background = "none";
                      }}
                    >
                      <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                        <path d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z"/>
                      </svg>
                    </button>
                  )}

                  {/* Delete */}
                  <button
                    onClick={async (e) => {
                      e.stopPropagation();
                      await removeMod(mod.id);
                    }}
                    title="Remove"
                    style={{
                      width: 28, height: 28, borderRadius: 6, border: "none",
                      background: "none", cursor: "pointer", flexShrink: 0,
                      display: "flex", alignItems: "center", justifyContent: "center",
                      color: "var(--text-muted)", transition: "all .15s",
                    }}
                    onMouseEnter={(e) => {
                      (e.currentTarget as HTMLElement).style.color = "var(--red)";
                      (e.currentTarget as HTMLElement).style.background = "color-mix(in srgb,var(--red) 12%,transparent)";
                    }}
                    onMouseLeave={(e) => {
                      (e.currentTarget as HTMLElement).style.color = "var(--text-muted)";
                      (e.currentTarget as HTMLElement).style.background = "none";
                    }}
                  >
                    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                      <polyline points="3 6 5 6 21 6"/>
                      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                      <path d="M10 11v6M14 11v6"/>
                    </svg>
                  </button>
                </div>
              ))}
              
              {/* Browse button at the bottom of the list */}
              <button
                className="btn btn-primary"
                onClick={() => setPage(tab === "rp" ? "resourcepacks" : tab === "shaders" ? "shaders" : "mods")}
                style={{
                  width: "100%", marginTop: 12,
                  padding: "12px 0", fontSize: 13, fontWeight: 700,
                  borderRadius: 10,
                  display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                }}
              >
                <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
                  <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
                </svg>
                Browse {curLabel}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ══════════════════════════════════════════
          JAVA TAB
      ══════════════════════════════════════════ */}
      {tab === "java" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, alignItems: "stretch" }}>

          {/* ── Left column ── */}
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>

            {/* Build Location */}
            <div style={{
              background: "var(--bg-surface)", border: "1px solid var(--border)",
              borderRadius: 12, overflow: "hidden", display: "flex", flexDirection: "column",
            }}>
              <div style={{
                padding: "13px 18px", borderBottom: "1px solid var(--border)",
                display: "flex", alignItems: "center", gap: 8,
                fontSize: 13, fontWeight: 700, flexShrink: 0,
              }}>
                <span style={{ color: "var(--accent)", display: "flex" }}>
                  <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                    <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>
                  </svg>
                </span>
                Build Location
              </div>
              <div style={{ padding: "16px 18px", display: "flex", flexDirection: "column", flex: 1 }}>
                <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 12 }}>
                  Where mods, shaders, and resource packs are stored
                </div>
                <div style={{
                  display: "flex", alignItems: "center", gap: 0,
                  background: "var(--bg-raised)", border: "1px solid var(--border)",
                  borderRadius: 9, overflow: "hidden", marginBottom: 10,
                }}>
                  <div style={{
                    padding: "9px 10px", display: "flex", alignItems: "center",
                    borderRight: "1px solid var(--border)", flexShrink: 0,
                    color: "var(--text-muted)",
                  }}>
                    <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
                    </svg>
                  </div>
                  <div style={{
                    flex: 1, padding: "9px 10px",
                    fontFamily: "'JetBrains Mono',monospace", fontSize: 11,
                    color: form.buildPath ? "var(--text-primary)" : "var(--text-muted)",
                    whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
                  }}>
                    {form.buildPath || "Default location"}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6, marginTop: "auto" }}>
                  <button
                    className="btn btn-ghost"
                    style={{ flex: 1, fontSize: 12, padding: "7px 0", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}
                    onClick={async () => {
                      try {
                        const { open } = await import('@tauri-apps/plugin-dialog');
                        const selected = await open({ directory: true, multiple: false, title: 'Select Build Folder' });
                        if (selected) setForm((f) => ({ ...f, buildPath: selected as string }));
                      } catch (err) {
                        console.error('Failed to open folder dialog:', err);
                        toast('Failed to open folder selector', 'warn');
                      }
                    }}
                  >
                    <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
                    </svg>
                    Browse
                  </button>
                  {form.buildPath && (
                    <>
                      <button
                        className="btn btn-ghost"
                        style={{ fontSize: 12, padding: "7px 14px" }}
                        onClick={async () => {
                          try {
                            const { invoke } = await import('@tauri-apps/api/core');
                            await invoke('open_instance_folder', {
                              instanceId: inst.id.toString(),
                              instanceName: inst.name,
                              buildPath: form.buildPath || gameDir || null
                            });
                          } catch (err) {
                            console.error('Failed to open build folder:', err);
                            toast('Failed to open folder', 'warn');
                          }
                        }}
                      >
                        Open
                      </button>
                      <button
                        className="btn btn-ghost"
                        style={{ fontSize: 12, padding: "7px 14px", color: "var(--red)", borderColor: "color-mix(in srgb,var(--red) 30%,transparent)" }}
                        onClick={() => setForm((f) => ({ ...f, buildPath: undefined }))}
                      >
                        Clear
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Window / Resolution */}
            <div style={{
              background: "var(--bg-surface)", border: "1px solid var(--border)",
              borderRadius: 12, overflow: "hidden", display: "flex", flexDirection: "column", flex: 1,
            }}>
              <div style={{
                padding: "13px 18px", borderBottom: "1px solid var(--border)",
                display: "flex", alignItems: "center", gap: 8,
                fontSize: 13, fontWeight: 700, flexShrink: 0,
              }}>
                <span style={{ color: "var(--accent)", display: "flex" }}>
                  <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                    <rect x={2} y={3} width={20} height={14} rx={2}/><line x1={8} y1={21} x2={16} y2={21}/><line x1={12} y1={17} x2={12} y2={21}/>
                  </svg>
                </span>
                Window
              </div>
              <div style={{ padding: "16px 18px", display: "flex", flexDirection: "column", flex: 1 }}>
                <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 14 }}>Window size on launch</div>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 10, fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: ".06em", marginBottom: 5 }}>Width</div>
                    <input
                      className="form-input"
                      type="number"
                      style={{ width: "100%", fontFamily: "'JetBrains Mono',monospace", fontSize: 13, textAlign: "center" }}
                      value={form.resW ?? 1280}
                      onChange={(e) => setForm((f) => ({ ...f, resW: +e.target.value }))}
                    />
                  </div>
                  <div style={{ paddingTop: 20, color: "var(--text-muted)", fontSize: 16, fontWeight: 300 }}>×</div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 10, fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: ".06em", marginBottom: 5 }}>Height</div>
                    <input
                      className="form-input"
                      type="number"
                      style={{ width: "100%", fontFamily: "'JetBrains Mono',monospace", fontSize: 13, textAlign: "center" }}
                      value={form.resH ?? 720}
                      onChange={(e) => setForm((f) => ({ ...f, resH: +e.target.value }))}
                    />
                  </div>
                </div>
                <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginTop: 0 }}>
                  {([["1280", "720"], ["1920", "1080"], ["2560", "1440"]] as const).map(([w, h]) => {
                    const active = String(form.resW ?? 1280) === w && String(form.resH ?? 720) === h;
                    return (
                      <button
                        key={w}
                        onClick={() => setForm((f) => ({ ...f, resW: +w, resH: +h }))}
                        style={{
                          fontSize: 10, fontWeight: 700, padding: "3px 8px", borderRadius: 5,
                          border: `1px solid ${active ? "var(--accent)" : "var(--border)"}`,
                          background: active ? "color-mix(in srgb,var(--accent) 15%,transparent)" : "var(--bg-raised)",
                          color: active ? "var(--accent)" : "var(--text-muted)",
                          cursor: "pointer", fontFamily: "'JetBrains Mono',monospace",
                          transition: "all .15s",
                        }}
                      >
                        {w}×{h}
                      </button>
                    );
                  })}
                </div>

                {/* Fullscreen toggle */}
                <div style={{
                  padding: "11px 13px", borderRadius: 9, marginTop: "auto",
                  background: "var(--bg-raised)", border: "1px solid var(--border)",
                  display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8,
                }}>
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 700, marginBottom: 2 }}>Fullscreen</div>
                    <div style={{ fontSize: 10, color: "var(--text-muted)" }}>Launch in fullscreen mode</div>
                  </div>
                  <div
                    onClick={() => {
                      const newFullscreen = !(form as any).fullscreen;
                      if (newFullscreen) {
                        // При включении fullscreen устанавливаем максимальное разрешение экрана
                        const screenWidth = window.screen.width;
                        const screenHeight = window.screen.height;
                        setForm((f) => ({ 
                          ...f, 
                          fullscreen: true,
                          resW: screenWidth,
                          resH: screenHeight
                        }));
                        toast(`Resolution set to ${screenWidth}x${screenHeight}`, "info");
                      } else {
                        setForm((f) => ({ ...f, fullscreen: false }));
                      }
                    }}
                    style={{
                      width: 36, height: 20, borderRadius: 10, cursor: "pointer", flexShrink: 0,
                      background: (form as any).fullscreen ? "var(--accent)" : "var(--border)",
                      position: "relative", transition: "background .2s",
                    }}
                  >
                    <div style={{
                      position: "absolute", top: 3, width: 14, height: 14, borderRadius: "50%",
                      background: "#fff", transition: "left .2s",
                      left: (form as any).fullscreen ? 19 : 3,
                    }} />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ── Right column ── */}
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>

            {/* Memory */}
            <div style={{
              background: "var(--bg-surface)", border: "1px solid var(--border)",
              borderRadius: 12, overflow: "hidden", display: "flex", flexDirection: "column",
            }}>
              <div style={{
                padding: "13px 18px", borderBottom: "1px solid var(--border)",
                display: "flex", alignItems: "center", gap: 8,
                fontSize: 13, fontWeight: 700, flexShrink: 0,
              }}>
                <span style={{ color: "var(--accent)", display: "flex" }}>
                  <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                    <rect x={2} y={6} width={20} height={12} rx={2}/>
                    <path d="M6 6V4M10 6V4M14 6V4M18 6V4M6 20v-2M10 20v-2M14 20v-2M18 20v-2"/>
                  </svg>
                </span>
                Memory
              </div>
              <div style={{ padding: "16px 18px", display: "flex", flexDirection: "column", gap: 14 }}>
                {(() => {
                  const currentRam = form.ram ?? 4096;
                  const modCount = inst.installedMods.length;

                  let recommendedMin = 2048;
                  let recommendedMax = 4096;
                  let status: 'low' | 'optimal' | 'high' | 'excessive' = 'optimal';
                  let statusMessage = '';
                  let statusColor = 'var(--accent)';
                  let buildType = '';

                  if (modCount === 0) {
                    recommendedMin = 2048; recommendedMax = 4096; buildType = 'Vanilla';
                  } else if (modCount <= 20) {
                    recommendedMin = 3072; recommendedMax = 6144; buildType = 'Light Pack';
                  } else if (modCount <= 50) {
                    recommendedMin = 4096; recommendedMax = 8192; buildType = 'Medium Pack';
                  } else if (modCount <= 100) {
                    recommendedMin = 6144; recommendedMax = 10240; buildType = 'Heavy Pack';
                  } else {
                    recommendedMin = 8192; recommendedMax = 12288; buildType = 'Very Heavy Pack';
                  }

                  if (currentRam < recommendedMin) {
                    status = 'low'; statusColor = '#f87171';
                    statusMessage = `Not enough — ${buildType} needs at least ${(recommendedMin / 1024).toFixed(0)} GB`;
                  } else if (currentRam <= recommendedMax) {
                    status = 'optimal'; statusColor = 'var(--accent)';
                    statusMessage = `Optimal for ${buildType}`;
                  } else if (currentRam <= 12288) {
                    status = 'high'; statusColor = '#febc2e';
                    statusMessage = `High — ${buildType} runs best up to ${(recommendedMax / 1024).toFixed(0)} GB`;
                  } else {
                    status = 'excessive'; statusColor = '#f87171';
                    statusMessage = 'Excessive — may reduce system performance';
                  }

                  const RAM_PRESETS = ramPresetsMb(maxRamMb);

                  const filledBars = Math.round((currentRam / maxRamMb) * 20);

                  return (
                    <>
                      {/* Current value display */}
                      <div style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        padding: '12px 14px',
                        background: `color-mix(in srgb, ${statusColor} 8%, var(--bg-raised))`,
                        border: `1px solid color-mix(in srgb, ${statusColor} 25%, transparent)`,
                        borderRadius: 10, transition: 'all 0.3s ease',
                      }}>
                        <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                          <span style={{
                            fontFamily: "'JetBrains Mono',monospace",
                            fontSize: 32, fontWeight: 800,
                            color: statusColor, lineHeight: 1,
                            transition: 'color 0.3s ease',
                          }}>
                            {currentRam >= 1024 ? (currentRam / 1024).toFixed(currentRam % 1024 === 0 ? 0 : 1) : currentRam}
                          </span>
                          <span style={{ fontSize: 15, fontWeight: 700, color: statusColor, opacity: 0.8 }}>
                            {currentRam >= 1024 ? 'GB' : 'MB'}
                          </span>
                          <span style={{ fontSize: 10, color: 'var(--text-muted)', fontFamily: "'JetBrains Mono',monospace", marginLeft: 2 }}>
                            RAM
                          </span>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
                          <div style={{
                            display: 'flex', gap: 2, alignItems: 'center',
                          }}>
                            {Array.from({ length: 20 }).map((_, i) => (
                              <div key={i} style={{
                                width: 5, height: i < filledBars ? 16 : 10,
                                borderRadius: 2,
                                background: i < filledBars
                                  ? `color-mix(in srgb, ${statusColor} ${60 + i * 2}%, transparent)`
                                  : 'var(--border)',
                                transition: 'all 0.2s ease',
                                alignSelf: 'flex-end',
                              }} />
                            ))}
                          </div>
                          <div style={{ fontSize: 9.5, color: statusColor, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                            {statusMessage}
                          </div>
                        </div>
                      </div>

                      {/* Slider */}
                      <div style={{ position: 'relative', padding: '0 2px' }}>
                        <input
                          type="range" className="range-input"
                          min={512} max={maxRamMb} step={512}
                          value={currentRam}
                          onChange={(e) => setForm((f) => ({ ...f, ram: +e.target.value }))}
                          style={{ width: '100%', accentColor: statusColor }}
                        />
                      </div>

                      {/* Preset tiles */}
                      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${RAM_PRESETS.length}, 1fr)`, gap: 5 }}>
                        {RAM_PRESETS.map(({ gb, label, hint }) => {
                          const mb = gb * 1024;
                          const active = currentRam === mb;
                          const isRecommended = mb >= recommendedMin && mb <= recommendedMax;
                          return (
                            <button
                              key={gb}
                              onClick={() => setForm((f) => ({ ...f, ram: mb }))}
                              title={hint}
                              style={{
                                display: 'flex', flexDirection: 'column',
                                alignItems: 'center', justifyContent: 'center',
                                padding: '7px 4px', borderRadius: 8, cursor: 'pointer',
                                border: active
                                  ? `1.5px solid ${statusColor}`
                                  : isRecommended
                                    ? '1.5px solid color-mix(in srgb, var(--accent) 35%, transparent)'
                                    : '1px solid var(--border)',
                                background: active
                                  ? `color-mix(in srgb, ${statusColor} 15%, var(--bg-raised))`
                                  : isRecommended
                                    ? 'color-mix(in srgb, var(--accent) 6%, var(--bg-raised))'
                                    : 'var(--bg-raised)',
                                transition: 'all .18s',
                                position: 'relative',
                              }}
                            >
                              <span style={{
                                fontFamily: "'JetBrains Mono',monospace",
                                fontSize: 10.5, fontWeight: 800,
                                color: active ? statusColor : 'var(--text-primary)',
                                lineHeight: 1, marginBottom: 2,
                              }}>
                                {gb}G
                              </span>
                              <span style={{
                                fontSize: 8, color: active ? statusColor : 'var(--text-muted)',
                                fontWeight: 600, opacity: active ? 1 : 0.7,
                                whiteSpace: 'nowrap',
                              }}>
                                {hint}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                    </>
                  );
                })()}
              </div>
            </div>

            {/* Java Runtime */}
            <div style={{
              background: "var(--bg-surface)", border: "1px solid var(--border)",
              borderRadius: 12, overflow: "hidden", display: "flex", flexDirection: "column", flex: 1,
            }}>
              <div style={{
                padding: "13px 18px", borderBottom: "1px solid var(--border)",
                display: "flex", alignItems: "center", gap: 8,
                fontSize: 13, fontWeight: 700, flexShrink: 0,
              }}>
                <span style={{ color: "var(--accent)", display: "flex" }}>
                  <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                    <polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>
                  </svg>
                </span>
                Java Runtime
              </div>
              <div style={{ padding: "16px 18px", display: "flex", flexDirection: "column", flex: 1, gap: 16 }}>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: ".06em", marginBottom: 6 }}>
                    Java Executable Path
                  </div>
                  <div style={{
                    display: "flex", alignItems: "center",
                    background: "var(--bg-raised)", border: "1px solid var(--border)",
                    borderRadius: 9, overflow: "hidden",
                  }}>
                    <div style={{
                      padding: "8px 10px", display: "flex", alignItems: "center",
                      borderRight: "1px solid var(--border)", flexShrink: 0,
                      color: "var(--text-muted)",
                    }}>
                      <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                        <polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>
                      </svg>
                    </div>
                    <input
                      style={{
                        flex: 1, background: "none", border: "none", outline: "none",
                        padding: "8px 10px", fontFamily: "'JetBrains Mono',monospace",
                        fontSize: 11, color: "var(--text-primary)",
                      }}
                      placeholder="/usr/bin/java  (auto-detect)"
                      value={form.javaPath ?? ""}
                      onChange={(e) => setForm((f) => ({ ...f, javaPath: e.target.value }))}
                    />
                  </div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 5 }}>Leave blank to auto-detect</div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: ".06em", marginBottom: 6 }}>
                    JVM Arguments
                  </div>
                  <textarea
                    className="form-input"
                    placeholder={"-XX:+UseG1GC\n-XX:+UnlockExperimentalVMOptions\n-XX:G1NewSizePercent=20"}
                    value={form.jvmArgs ?? ""}
                    onChange={(e) => setForm((f) => ({ ...f, jvmArgs: e.target.value }))}
                    style={{
                      flex: 1, minHeight: 80, resize: "vertical",
                      fontFamily: "'JetBrains Mono',monospace", fontSize: 11, lineHeight: 1.6,
                    }}
                  />
                  <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 5 }}>Extra flags passed to the JVM on launch</div>
                </div>
              </div>
            </div>
          </div>

          {/* Save — full width */}
          <div style={{ gridColumn: "1 / -1" }}>
            <button className="btn btn-primary" onClick={save} style={{ padding: "10px 28px", fontSize: 13, fontWeight: 700 }}>
              Save Java Settings
            </button>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════
          BACKUP TAB
      ══════════════════════════════════════════ */}
      {tab === "backup" && (
        <div style={{ width: "100%" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 14 }}>Backups</div>
              <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
                Snapshots of this instance that can be restored anytime
              </div>
            </div>
            <button className="btn btn-primary" onClick={() => {
              useStore.getState().addBackup({
                id: Date.now(), instId: inst.id, instName: inst.name,
                instIcon: inst.icon, instColor: inst.color,
                date: new Date().toISOString(),
                label: `Backup — ${new Date().toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}`,
                snapshot: { ...inst },
              });
              toast("Backup created!", "success");
            }}>
              <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
                <line x1={12} y1={5} x2={12} y2={19}/><line x1={5} y1={12} x2={19} y2={12}/>
              </svg>
              New Backup
            </button>
          </div>

          {backups.length === 0 ? (
            <div style={{
              textAlign: "center", padding: "50px 20px",
              background: "var(--bg-surface)", border: "1px solid var(--border)", borderRadius: 12,
            }}>
              <div style={{ fontSize: 36, marginBottom: 10 }}>📦</div>
              <div style={{ fontWeight: 700, marginBottom: 6 }}>No backups yet</div>
              <div style={{ fontSize: 13, color: "var(--text-muted)" }}>
                Create a backup before installing new mods.
              </div>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {backups.map((b) => (
                <div key={b.id} style={{
                  display: "flex", alignItems: "center", gap: 12,
                  padding: "12px 14px", borderRadius: 10,
                  background: "var(--bg-surface)", border: "1px solid var(--border)",
                  transition: "border-color .15s",
                }}>
                  {/* Icon */}
                  <div style={{
                    width: 36, height: 36, borderRadius: 9, flexShrink: 0,
                    background: "color-mix(in srgb,var(--accent-blue) 14%,transparent)",
                    display: "flex", alignItems: "center", justifyContent: "center",
                  }}>
                    <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="var(--accent-blue)" strokeWidth={2}>
                      <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
                    </svg>
                  </div>

                  {/* Info */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{b.label}</div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2, display: "flex", gap: 8 }}>
                      <span>{new Date(b.date).toLocaleString()}</span>
                      <span>·</span>
                      <span>{b.snapshot.installedMods.length} mods</span>
                    </div>
                  </div>

                  {/* Actions */}
                  <div style={{ display: "flex", gap: 6 }}>
                    <button
                      className="btn btn-ghost"
                      style={{ fontSize: 11.5, padding: "5px 12px" }}
                      onClick={() => { updateInstance(inst.id, { installedMods: b.snapshot.installedMods }); toast("Restored!", "success"); }}
                    >
                      Restore
                    </button>
                    <button
                      style={{
                        width: 28, height: 28, borderRadius: 6, border: "1px solid var(--border)",
                        background: "none", cursor: "pointer",
                        display: "flex", alignItems: "center", justifyContent: "center",
                        color: "var(--text-muted)", transition: "all .15s",
                      }}
                      onClick={async () => {
                        try {
                          const { invoke } = await import('@tauri-apps/api/core');
                          await invoke('open_backups_folder');
                        } catch (err) {
                          console.error('Failed to open backups folder:', err);
                          toast("Failed to open folder", "warn");
                        }
                      }}
                      onMouseEnter={(e) => {
                        (e.currentTarget as HTMLElement).style.color = "var(--accent)";
                        (e.currentTarget as HTMLElement).style.borderColor = "color-mix(in srgb,var(--accent) 40%,transparent)";
                        (e.currentTarget as HTMLElement).style.background = "color-mix(in srgb,var(--accent) 10%,transparent)";
                      }}
                      onMouseLeave={(e) => {
                        (e.currentTarget as HTMLElement).style.color = "var(--text-muted)";
                        (e.currentTarget as HTMLElement).style.borderColor = "var(--border)";
                        (e.currentTarget as HTMLElement).style.background = "none";
                      }}
                      title="Open backups folder"
                    >
                      <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                        <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
                      </svg>
                    </button>
                    <button
                      style={{
                        width: 28, height: 28, borderRadius: 6, border: "1px solid var(--border)",
                        background: "none", cursor: "pointer",
                        display: "flex", alignItems: "center", justifyContent: "center",
                        color: "var(--text-muted)", transition: "all .15s",
                      }}
                      onClick={() => { useStore.getState().removeBackup(b.id); toast("Backup deleted", "info"); }}
                      onMouseEnter={(e) => {
                        (e.currentTarget as HTMLElement).style.color = "var(--red)";
                        (e.currentTarget as HTMLElement).style.borderColor = "color-mix(in srgb,var(--red) 40%,transparent)";
                        (e.currentTarget as HTMLElement).style.background = "color-mix(in srgb,var(--red) 10%,transparent)";
                      }}
                      onMouseLeave={(e) => {
                        (e.currentTarget as HTMLElement).style.color = "var(--text-muted)";
                        (e.currentTarget as HTMLElement).style.borderColor = "var(--border)";
                        (e.currentTarget as HTMLElement).style.background = "none";
                      }}
                      title="Delete backup"
                    >
                      <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                        <polyline points="3 6 5 6 21 6"/>
                        <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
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
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,.55)",
            zIndex: 9999,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
          }}
          onClick={() => {
            /* закрытие по клику вне меню отключено: используйте крестик */
          }}
        >
          <div
            style={{
              width: 640,
              maxWidth: "95vw",
              maxHeight: "85vh",
              overflowY: "auto",
              background: "var(--bg-surface)",
              border: "1px solid var(--border-light)",
              borderRadius: 14,
              boxShadow: "0 24px 80px rgba(0,0,0,.65)",
            }}
            onClick={(e) => e.stopPropagation()}
            >
            <div style={{ padding: "16px 18px", borderBottom: "1px solid var(--border)" }}>
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
                <div>
                  <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 4 }}>Mods compatibility check</div>
                  <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                    Loader/version changed to <b>{compatDialog.targetLoader}</b> · <b>{compatDialog.targetVersion}</b>
                  </div>
                </div>
                <button
                  onClick={() => setCompatDialog(null)}
                  title="Close"
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 7,
                    border: "1px solid var(--border)",
                    background: "var(--bg-raised)",
                    color: "var(--text-muted)",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
            </div>

            <div style={{ padding: "16px 18px" }}>
              {compatDialog.checking ? (
                <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                  Checking installed mods compatibility...
                </div>
              ) : (
                (() => {
                  const incompatible = compatDialog.results.filter((r) => r.status === "incompatible");
                  const compatible = compatDialog.results.filter((r) => r.status === "compatible");
                  const unknown = compatDialog.results.filter((r) => r.status === "unknown");
                  const updatable = compatible.filter((r) => r.needsFileUpdate);

                  return (
                    <>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
                        <span style={{ fontSize: 12, padding: "3px 8px", borderRadius: 6, background: "color-mix(in srgb,var(--accent) 12%,transparent)", border: "1px solid color-mix(in srgb,var(--accent) 35%,transparent)" }}>
                          Compatible: {compatible.length}
                        </span>
                        <span style={{ fontSize: 12, padding: "3px 8px", borderRadius: 6, background: "color-mix(in srgb,var(--red) 12%,transparent)", border: "1px solid color-mix(in srgb,var(--red) 35%,transparent)" }}>
                          Incompatible: {incompatible.length}
                        </span>
                        <span style={{ fontSize: 12, padding: "3px 8px", borderRadius: 6, background: "color-mix(in srgb,var(--accent-orange) 12%,transparent)", border: "1px solid color-mix(in srgb,var(--accent-orange) 35%,transparent)" }}>
                          Unknown: {unknown.length}
                        </span>
                      </div>

                      {incompatible.length > 0 && (
                        <div style={{ marginBottom: 12 }}>
                          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6, color: "var(--red)" }}>
                            Incompatible mods ({incompatible.length})
                          </div>
                          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                            {incompatible.slice(0, 8).map((item) => (
                              <div key={item.mod.id} style={{ fontSize: 12, color: "var(--text-secondary)", background: "var(--bg-raised)", border: "1px solid var(--border)", borderRadius: 8, padding: "6px 9px" }}>
                                {item.mod.name}
                                {item.reason && <span style={{ color: "var(--text-muted)" }}> — {item.reason}</span>}
                              </div>
                            ))}
                            {incompatible.length > 8 && (
                              <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                                +{incompatible.length - 8} more
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {unknown.length > 0 && (
                        <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginBottom: 12 }}>
                          Some local/unknown mods could not be verified automatically.
                        </div>
                      )}

                      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
                        <button className="btn btn-ghost" onClick={cancelVersionLoaderChange}>
                          Cancel
                        </button>
                        <button 
                          className="btn btn-primary" 
                          onClick={updateCompatibleAndRemoveIncompatible}
                          disabled={updatable.length === 0 && incompatible.length === 0}
                        >
                          Update compatible ({updatable.length}) / Delete incompatible ({incompatible.length})
                        </button>
                      </div>
                    </>
                  );
                })()
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

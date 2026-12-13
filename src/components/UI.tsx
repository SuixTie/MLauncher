import React, { useState, useRef, useEffect, useCallback } from "react";
import { MrItem, useStore } from "../store";

// ── Colour palette for icon fallbacks ───────────────────────────
const PAL = ["#4f9a52", "#5b8fd6", "#c47a4a", "#8b7bd8", "#4f9a9a", "#c2a04a", "#c2605a", "#5f9e6f"];
function pal(id: string) {
  return PAL[(id.charCodeAt(0) + (id.charCodeAt(1) || 0)) % PAL.length];
}

// ── ModIcon ──────────────────────────────────────────────────────
export function ModIcon({ item, size = 44, style }: { item: MrItem; size?: number; style?: React.CSSProperties }) {
  const [imgErr, setImgErr] = useState(false);
  const bg = pal(item.id);
  const initials = item.name.split(/\s+/).map((w) => w[0] || "").join("").toUpperCase().slice(0, 2);
  return (
    <div
      className="mod-icon"
      style={{
        width: size,
        height: size,
        minWidth: size,
        fontSize: Math.max(11, Math.round(size * 0.32)),
        background: `${bg}1f`,
        color: bg,
        ...style,
      }}
    >
      {!item.iconUrl || imgErr
        ? <span>{initials}</span>
        : <img loading="lazy" src={item.iconUrl} alt="" onError={() => setImgErr(true)} />
      }
    </div>
  );
}

// ── Loader tags ──────────────────────────────────────────────────
const LOADER_MAP: Record<string, string> = { fabric: "fabric", forge: "forge", neoforge: "neoforge", quilt: "quilt" };
export function LoaderTags({ loaders, limit }: { loaders?: string[]; limit?: number }) {
  if (!loaders?.length) return null;
  const unique = [...new Set(loaders.filter((l) => LOADER_MAP[l]))];
  const displayLoaders = limit ? unique.slice(0, limit) : unique;
  return <>{displayLoaders.map((l) => <span key={l} className={`mod-tag ${l}`}>{l}</span>)}</>;
}

// ── Progress bar component for cards ────────────────────────────
function CardProgress({ visible, progress }: { visible: boolean; progress: number }) {
  if (!visible) return null;
  return (
    <div className="card-progress">
      <div style={{ width: `${progress}%` }} />
    </div>
  );
}

function Stat({ icon, children }: { icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className="mod-stat">
      {icon}
      {children}
    </span>
  );
}

const DownloadIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
  </svg>
);

const HeartIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
    <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z" />
  </svg>
);

const TrashIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
    <polyline points="3 6 5 6 21 6" />
    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    <line x1="10" y1="11" x2="10" y2="17" />
    <line x1="14" y1="11" x2="14" y2="17" />
  </svg>
);

const CheckIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

const PlusIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
    <path d="M12 5v14M5 12h14" />
  </svg>
);

function InstallButton({
  installed,
  installing,
  onInstall,
  onHoverChange,
}: {
  installed: boolean;
  installing: boolean;
  onInstall: () => void;
  onHoverChange?: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      className={`btn-install${installed ? " installed" : ""}`}
      onClick={(e) => { e.stopPropagation(); onInstall(); }}
      onMouseEnter={() => onHoverChange?.(true)}
      onMouseLeave={() => onHoverChange?.(false)}
    >
      {installing && !installed ? (
        "Installing…"
      ) : installed ? (
        <span className="btn-install-swap">
          <span className="btn-install-idle"><CheckIcon />Installed</span>
          <span className="btn-install-hover"><TrashIcon />Remove</span>
        </span>
      ) : (
        <><PlusIcon />Install</>
      )}
    </button>
  );
}

function ModToggle({
  disabled,
  onToggle,
}: {
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <div
      className="mod-toggle-wrapper"
      onClick={(e) => { e.stopPropagation(); onToggle(); }}
      title={disabled ? "Enable" : "Disable"}
    >
      <div className={`mod-toggle-switch ${disabled ? "" : "active"}`}>
        <div className="mod-toggle-thumb" />
      </div>
      <span className="mod-toggle-label">{disabled ? "Disabled" : "Enabled"}</span>
    </div>
  );
}

// ── ModCard ──────────────────────────────────────────────────────
interface ModCardProps {
  item: MrItem;
  installed: boolean;
  onInstall: () => void;
  onClick: () => void;
  compactView?: boolean;
  showBackgrounds?: boolean;
  disabled?: boolean;
  onToggle?: () => void;
}
export function ModCard({ item, installed, onInstall, onClick, compactView = false, showBackgrounds = false, disabled = false, onToggle }: ModCardProps) {
  const installingMods = useStore((s) => s.installingMods);
  const installProgress = useStore((s) => s.installProgress);
  const isInstalling = installingMods.includes(item.id);
  const pct = installProgress[item.id] ?? 0;

  const bgImage = item.featured_image || item.iconUrl;

  return (
    <div
      className={`mod-card${showBackgrounds && bgImage ? " mod-card-with-bg" : ""}${disabled ? " mod-card-disabled" : ""}`}
      onClick={onClick}
    >
      {bgImage && showBackgrounds && (
        <div className="mod-card-bg" style={{ backgroundImage: `url(${bgImage})` }} />
      )}

      <ModIcon item={item} size={44} />

      <div className="mod-info">
        <div className="mod-name">{item.name}</div>

        {!compactView && item.desc && <div className="mod-desc">{item.desc}</div>}

        <div className="mod-meta">
          <LoaderTags loaders={item.loaders} limit={compactView ? 1 : undefined} />
          <span className="mod-tag mr">MR</span>
          {!compactView && item.dl && <Stat icon={<DownloadIcon />}>{item.dl}</Stat>}
          {!compactView && item.r && <Stat icon={<HeartIcon />}>{item.r}</Stat>}
          {!compactView && (item.organization || item.author) && (
            <Stat>by {item.organization || item.author}</Stat>
          )}
        </div>
      </div>

      <div className="mod-action">
        <InstallButton installed={installed} installing={isInstalling} onInstall={onInstall} />
        {installed && onToggle && <ModToggle disabled={disabled} onToggle={onToggle} />}
      </div>

      <CardProgress visible={isInstalling && !installed} progress={pct} />
    </div>
  );
}

// ── ResourcePack card ────────────────────────────────────────────
export function RpCard({ item, installed, onInstall, onClick }: ModCardProps) {
  const installingMods = useStore((s) => s.installingMods);
  const installProgress = useStore((s) => s.installProgress);
  const isInstalling = installingMods.includes(item.id);
  const pct = installProgress[item.id] ?? 0;

  return (
    <div className="mod-card rp-card" onClick={onClick}>
      <ModIcon item={item} size={44} />

      <div className="mod-info">
        <div className="mod-name">{item.name}</div>
        {item.desc && <div className="mod-desc">{item.desc}</div>}
        <div className="mod-meta">
          {item.dl && <Stat icon={<DownloadIcon />}>{item.dl}</Stat>}
          {item.r && <Stat icon={<HeartIcon />}>{item.r}</Stat>}
          {item.author && <Stat>by {item.author}</Stat>}
        </div>
      </div>

      <div className="mod-action">
        <InstallButton installed={installed} installing={isInstalling} onInstall={onInstall} />
      </div>

      <CardProgress visible={isInstalling && !installed} progress={pct} />
    </div>
  );
}

// ── Perf category helpers (shared between ShaderCard and filters) ─
export const PERF_CATEGORIES = ["Potato", "Low-End", "Mid-Range", "High-End"] as const;
export type PerfCategory = (typeof PERF_CATEGORIES)[number];
export const PERF_MAP: Record<string, string> = { "Potato": "perf-potato", "Low-End": "perf-low", "Mid-Range": "perf-mid", "High-End": "perf-high" };
export function getPerfCategory(id: string): PerfCategory {
  return PERF_CATEGORIES[id.charCodeAt(0) % PERF_CATEGORIES.length];
}

// ── Shader card ──────────────────────────────────────────────────
export function ShaderCard({ item, installed, onInstall, onClick, compactView = false, showBackgrounds = false, disabled = false, onToggle }: ModCardProps) {
  const [isHovering, setIsHovering] = useState(false);
  const instBtn = useStore((s) => s.installingMods);
  const installProgress = useStore((s) => s.installProgress);
  const isInstalling = instBtn.includes(item.id);
  const pct = installProgress[item.id] ?? 0;
  const perfLabel = getPerfCategory(item.id);
  const perfClass = PERF_MAP[perfLabel];

  // Build slides array: only screenshots from gallery, NO iconUrl
  const slides = React.useMemo(() => {
    const urls: string[] = [];
    const seen = new Set<string>();
    const add = (url: string | undefined | null) => {
      if (url && !seen.has(url) && urls.length < 25) { seen.add(url); urls.push(url); }
    };
    if (item.featured_image) add(item.featured_image);
    if (item.gallery) item.gallery.forEach(add);
    return urls;
  }, [item.featured_image, item.gallery]);

  const hasSlideshow = slides.length > 0;
  const fallbackSrc = React.useMemo(() => {
    if (slides.length > 0) return null;
    return item.iconUrl || null;
  }, [slides, item.iconUrl]);

  const [imgErrors, setImgErrors] = useState<Set<number>>(new Set());
  const [activeSlide, setActiveSlide] = useState(0);
  const [prevSlide, setPrevSlide] = useState<number | null>(null);
  const prevSlideRef = useRef(activeSlide);
  const autoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fadeTimer = useRef<ReturnType<typeof setTimeout>>();
  const isHoveringRef = useRef(false);

  // Smooth crossfade: when activeSlide changes, keep the old slide fading out
  useEffect(() => {
    if (!hasSlideshow) return;
    const prev = prevSlideRef.current;
    if (prev !== activeSlide) {
      setPrevSlide(prev);
      if (fadeTimer.current) clearTimeout(fadeTimer.current);
      fadeTimer.current = setTimeout(() => {
        setPrevSlide(null);
      }, 500);
      prevSlideRef.current = activeSlide;
    }
    return () => { if (fadeTimer.current) clearTimeout(fadeTimer.current); };
  }, [activeSlide, hasSlideshow]);

  const stopAuto = useCallback(() => {
    if (autoTimer.current) { clearTimeout(autoTimer.current); autoTimer.current = null; }
  }, []);

  const startAuto = useCallback(() => {
    stopAuto();
    if (!hasSlideshow) return;
    autoTimer.current = setTimeout(() => {
      if (isHoveringRef.current) {
        setActiveSlide(prev => (prev + 1) % slides.length);
      }
    }, 2200);
  }, [hasSlideshow, slides.length, stopAuto]);

  useEffect(() => {
    isHoveringRef.current = isHovering;
    if (isHovering && hasSlideshow) startAuto();
    else { stopAuto(); setActiveSlide(0); }
    return stopAuto;
  }, [isHovering, hasSlideshow, startAuto, stopAuto]);

  useEffect(() => {
    if (isHovering && hasSlideshow) startAuto();
  }, [activeSlide]);

  const onMouseEnter = useCallback(() => setIsHovering(true), []);
  const onMouseLeave = useCallback(() => setIsHovering(false), []);

  const handleDotClick = useCallback((e: React.MouseEvent, idx: number) => {
    e.stopPropagation();
    setActiveSlide(idx);
  }, []);

  const cardBgSrc = React.useMemo(() => {
    if (hasSlideshow) return slides[activeSlide] || null;
    if (slides.length > 0) return slides[0];
    return item.iconUrl || null;
  }, [slides, activeSlide, hasSlideshow, item.iconUrl]);

  const currentSlide = slides[activeSlide];
  const hasError = imgErrors.has(activeSlide);

  // ── Compact view: render exactly like ModCard ──
  if (compactView) {
    const bgImage = showBackgrounds ? (item.featured_image || item.iconUrl) : null;
    return (
      <div
        className={`mod-card${bgImage ? " mod-card-with-bg" : ""}${disabled ? " mod-card-disabled" : ""}`}
        onClick={onClick}
      >
        {bgImage && <div className="mod-card-bg" style={{ backgroundImage: `url(${bgImage})` }} />}

        <ModIcon item={item} size={44} />

        <div className="mod-info">
          <div className="mod-name">{item.name}</div>
          <div className="mod-meta">
            <span className={`perf-badge ${perfClass}`}>{perfLabel}</span>
            <span className="mod-tag mr">MR</span>
          </div>
        </div>

        <div className="mod-action">
          <InstallButton installed={installed} installing={isInstalling} onInstall={onInstall} />
          {installed && onToggle && <ModToggle disabled={disabled} onToggle={onToggle} />}
        </div>

        <CardProgress visible={isInstalling && !installed} progress={pct} />
      </div>
    );
  }

  // ── Normal (non-compact) view ──
  return (
    <div
      className={`shader-card${disabled ? " shader-card-disabled" : ""}`}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <div className="shader-preview card-thumb">
        {!showBackgrounds && hasSlideshow && (
          <>
            {/* Previous/outgoing slide — fades out with CSS animation */}
            {prevSlide !== null && slides[prevSlide] && !imgErrors.has(prevSlide) && (
              <img
                src={slides[prevSlide]}
                alt=""
                loading="lazy"
                decoding="async"
                className="shader-slide shader-slide--out"
                style={{ animation: "shaderFadeOut 0.45s ease forwards" }}
              />
            )}
            {/* Active/incoming slide — always visible */}
            {currentSlide && !imgErrors.has(activeSlide) && (
              <img
                src={currentSlide}
                alt=""
                loading="lazy"
                decoding="async"
                className="shader-slide"
                onError={() => setImgErrors(prev => new Set(prev).add(activeSlide))}
              />
            )}
          </>
        )}
        {!showBackgrounds && !hasSlideshow && currentSlide && !hasError ? (
          <img className="shader-slide" src={currentSlide} alt="" loading="lazy" decoding="async"
            onError={() => setImgErrors(prev => new Set(prev).add(activeSlide))} />
        ) : !showBackgrounds && fallbackSrc ? (
          <img className="shader-slide" src={fallbackSrc} alt="" loading="lazy" decoding="async"
            onError={() => setImgErrors(prev => new Set(prev).add(-1))} />
        ) : !showBackgrounds ? (
          <span className="shader-preview-fallback">🌅</span>
        ) : null}

        {slides.length > 1 && (
          <div className="card-thumb-dots" style={{ opacity: isHovering ? 1 : 0 }}>
            {slides.map((_, i) => (
              <div
                key={i}
                className={`card-thumb-dot ${i === activeSlide ? "on" : ""}`}
                onClick={(e) => handleDotClick(e, i)}
              />
            ))}
          </div>
        )}
      </div>

      <div className="shader-body">
        <div className="shader-name">{item.name}</div>
        {item.desc && <div className="shader-desc">{item.desc}</div>}
        {item.author && <div className="shader-author">by {item.author}</div>}

        <div className="shader-footer">
          <span className={`perf-badge ${perfClass}`}>{perfLabel}</span>
          <div className="shader-footer-actions">
            {installed && onToggle && <ModToggle disabled={disabled} onToggle={onToggle} />}
            <InstallButton installed={installed} installing={isInstalling} onInstall={onInstall} onHoverChange={setIsHovering} />
          </div>
        </div>
      </div>

      <CardProgress visible={isInstalling && !installed} progress={pct} />
    </div>
  );
}

// ── Skeleton grid ────────────────────────────────────────────────
export function SkeletonGrid({ count = 12, variant = "mod" }: { count?: number; variant?: string }) {
  return <>
    {Array(count).fill(0).map((_, i) => (
      variant === "shader"
        ? <div key={i} className="shader-card">
            <div className="shader-preview skeleton" />
            <div className="shader-body">
              <div className="skeleton sk-line" style={{ height: 13, width: "60%" }} />
              <div className="skeleton sk-line" style={{ height: 11, width: "90%" }} />
              <div className="skeleton sk-line" style={{ height: 10, width: "40%" }} />
            </div>
          </div>
        : <div key={i} className="mod-card">
            <div className="skeleton" style={{ width: 44, height: 44, borderRadius: 6, flexShrink: 0 }} />
            <div className="sk-lines">
              <div className="skeleton sk-line" style={{ width: "55%", height: 13 }} />
              <div className="skeleton sk-line" style={{ width: "85%", height: 11 }} />
              <div className="skeleton sk-line" style={{ width: "45%", height: 10 }} />
            </div>
          </div>
    ))}
  </>;
}

// ── Pagination ───────────────────────────────────────────────────
export function Pagination({ page, total, perPage, onPage }: { page: number; total: number; perPage: number; onPage: (p: number) => void }) {
  const totalPages = Math.ceil(total / perPage);
  if (totalPages <= 1) return null;
  const start = page * perPage + 1;
  const end = Math.min((page + 1) * perPage, total);
  const totalFmt = total >= 1000 ? (total / 1000).toFixed(0) + "k" : total;

  const pages: (number | "…")[] = [];
  if (totalPages <= 7) {
    for (let i = 0; i < totalPages; i++) pages.push(i);
  } else {
    pages.push(0);
    if (page > 2) pages.push("…");
    for (let i = Math.max(1, page - 1); i <= Math.min(totalPages - 2, page + 1); i++) pages.push(i);
    if (page < totalPages - 3) pages.push("…");
    pages.push(totalPages - 1);
  }

  return (
    <div className="pagination-bar">
      <button className="pg-btn" disabled={page === 0} onClick={() => onPage(page - 1)}>← Prev</button>
      {pages.map((p, i) =>
        p === "…"
          ? <span key={`e${i}`} className="pg-ellipsis">…</span>
          : <button key={p} className={`pg-btn${p === page ? " active" : ""}`} onClick={() => onPage(p as number)}>{(p as number) + 1}</button>
      )}
      <button className="pg-btn" disabled={page >= totalPages - 1} onClick={() => onPage(page + 1)}>Next →</button>
      <span className="pg-info">{start}–{end} / {totalFmt}</span>
    </div>
  );
}

// ── Toast container ──────────────────────────────────────────────
const MAX_TOASTS = 3;
const TOAST_DURATION = 1800;
const TOAST_OUT = 200;

interface ToastState {
  id: number;
  phase: "in" | "live" | "out" | "out-up" | "collapse";
  height: number;
}

export function ToastContainer() {
  const { toasts, removeToast } = useStore();
  const [states, setStates] = React.useState<Map<number, ToastState>>(new Map());
  const refs = React.useRef<Map<number, HTMLDivElement>>(new Map());
  const timers = React.useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());
  const prevIds = React.useRef<number[]>([]);

  const visible = toasts.slice(-MAX_TOASTS);
  const visibleIds = visible.map((t) => t.id);

  React.useEffect(() => {
    const prev = prevIds.current;
    visibleIds.forEach((id) => {
      if (!prev.includes(id)) {
        setStates((s) => new Map(s).set(id, { id, phase: "in", height: 0 }));
        requestAnimationFrame(() => {
          setTimeout(() => setStates((s) => {
            const n = new Map(s);
            if (n.get(id)?.phase === "in") n.set(id, { ...n.get(id)!, phase: "live" });
            return n;
          }), 20);
        });
        scheduleRemove(id);
      }
    });
    prev.forEach((id) => {
      if (!visibleIds.includes(id) && toasts.find((t) => t.id === id)) {
        startOutUp(id);
      }
    });
    prevIds.current = visibleIds;
  }, [visibleIds.join(",")]);

  function scheduleRemove(id: number) {
    if (timers.current.has(id)) return;
    const t = setTimeout(() => startOut(id), TOAST_DURATION);
    timers.current.set(id, t);
  }

  function startOut(id: number) {
    const t = timers.current.get(id);
    if (t) { clearTimeout(t); timers.current.delete(id); }
    const el = refs.current.get(id);
    const h = el?.offsetHeight ?? 40;
    setStates((s) => new Map(s).set(id, { id, phase: "out", height: h }));
    setTimeout(() => {
      setStates((s) => new Map(s).set(id, { id, phase: "collapse", height: h }));
      setTimeout(() => {
        removeToast(id);
        setStates((s) => { const n = new Map(s); n.delete(id); return n; });
        refs.current.delete(id);
      }, 180);
    }, TOAST_OUT);
  }

  function startOutUp(id: number) {
    const t = timers.current.get(id);
    if (t) { clearTimeout(t); timers.current.delete(id); }
    const el = refs.current.get(id);
    const h = el?.offsetHeight ?? 40;
    setStates((s) => new Map(s).set(id, { id, phase: "out-up", height: h }));
    setTimeout(() => {
      setStates((s) => new Map(s).set(id, { id, phase: "collapse", height: h }));
      setTimeout(() => {
        removeToast(id);
        setStates((s) => { const n = new Map(s); n.delete(id); return n; });
        refs.current.delete(id);
      }, 180);
    }, TOAST_OUT);
  }

  function dismiss(id: number) { startOut(id); }

  const renderIds = [...new Set([...visibleIds, ...[...states.keys()]])].filter(
    (id) => states.has(id) && toasts.find((t) => t.id === id)
  );

  return (
    <div className="toast-wrap">
      {renderIds.map((id) => {
        const toast = toasts.find((t) => t.id === id)!;
        const state = states.get(id);
        const phase = state?.phase ?? "live";
        const isOut = phase === "out";
        const isOutUp = phase === "out-up";
        const isCollapse = phase === "collapse";
        const isIn = phase === "in";
        return (
          <div key={id} style={{
            height: isCollapse ? 0 : undefined,
            marginBottom: isCollapse ? -6 : undefined,
            overflow: "hidden",
            transition: isCollapse ? `height ${180}ms ease, margin ${180}ms ease` : undefined,
          }}>
            <div ref={(el) => { if (el) refs.current.set(id, el); }}
              className={`toast toast-${toast.type}`}
              onClick={() => dismiss(id)}
              style={{
                opacity: isIn || isOut || isOutUp ? 0 : 1,
                transform: isIn ? "translateY(10px) scale(.96)" : isOut ? "translateY(6px) scale(.97)" : isOutUp ? "translateY(-20px) scale(.95)" : "translateY(0) scale(1)",
                transition: isIn ? "opacity .18s ease, transform .18s cubic-bezier(.34,1.4,.64,1)" : isOutUp ? `opacity ${TOAST_OUT}ms ease, transform ${TOAST_OUT}ms cubic-bezier(.25,.46,.45,.94)` : `opacity ${TOAST_OUT}ms ease, transform ${TOAST_OUT}ms ease`,
              }}
            >
              <span>{toast.msg}</span>
              <div className="toast-dismiss" onClick={(e) => { e.stopPropagation(); dismiss(id); }}>
                <svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
                  <line x1={18} y1={6} x2={6} y2={18}/>
                  <line x1={6} y1={6} x2={18} y2={18}/>
                </svg>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

import React, { useState, useRef, useEffect, useCallback } from "react";
import { MrItem, useStore } from "../store";

// ── Colour palette for icon fallbacks ───────────────────────────
const PAL = ["#1bd96a","#4f8ef7","#f16c37","#8b5cf6","#00c4b4","#febc2e","#f25252","#28c840"];
function pal(id: string) {
  return PAL[(id.charCodeAt(0) + (id.charCodeAt(1) || 0)) % PAL.length];
}

// ── ModIcon ──────────────────────────────────────────────────────
export function ModIcon({ item, size = 52, style }: { item: MrItem; size?: number; style?: React.CSSProperties }) {
  const [imgErr, setImgErr] = useState(false);
  const bg = pal(item.id);
  const initials = item.name.split(/\s+/).map((w) => w[0] || "").join("").toUpperCase().slice(0, 2);
  const s = `${size}px`;
  return (
    <div className="mod-icon" style={{
      width: s, height: s, minWidth: s, borderRadius: 10, overflow: "hidden",
      background: bg + "22", border: "1px solid rgba(255,255,255,.07)",
      display: "flex", alignItems: "center", justifyContent: "center",
      fontSize: Math.round(size * 0.3), fontWeight: 800, color: bg,
      fontFamily: "'JetBrains Mono',monospace", position: "relative", flexShrink: 0,
      ...style
    }}>
      {(!item.iconUrl || imgErr)
        ? <span>{initials}</span>
        : <img loading="lazy" src={item.iconUrl} width={size} height={size}
            style={{ position: "absolute", inset: 0, width: s, height: s, objectFit: "cover" }}
            onError={() => setImgErr(true)} />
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
    <div style={{
      position: "absolute",
      bottom: 0, left: 0, right: 0,
      height: 3,
      zIndex: 10,
      overflow: "hidden",
    }}>
      <div style={{
        height: "100%",
        width: `${progress}%`,
        background: "linear-gradient(90deg, var(--accent), color-mix(in srgb, var(--accent) 70%, #fff))",
        boxShadow: "0 0 8px var(--accent)",
        transition: "width 0.08s ease-out",
      }} />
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
  const [isHovering, setIsHovering] = useState(false);
  const installingMods = useStore((s) => s.installingMods);
  const installProgress = useStore((s) => s.installProgress);
  const isInstalling = installingMods.includes(item.id);
  const pct = installProgress[item.id] ?? 0;
  
  const bgImage = item.featured_image || item.iconUrl;
  const hasBackground = showBackgrounds && !!bgImage;
  
  return (
    <div 
      className={`mod-card ${hasBackground ? 'mod-card-with-bg' : ''} ${disabled ? 'mod-card-disabled' : ''} ${isInstalling ? 'mod-card-installing' : ''}`}
      style={{ cursor: "pointer", position: "relative", overflow: "hidden" }}
      onClick={onClick}
    >
      {bgImage && (
        <div 
          className="mod-card-bg"
          style={{
            backgroundImage: `linear-gradient(to right, rgba(19, 22, 30, 0.98) 0%, rgba(19, 22, 30, 0.92) 40%, rgba(19, 22, 30, 0.85) 60%, rgba(19, 22, 30, 0.75) 100%), url(${bgImage})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center right',
            backgroundRepeat: 'no-repeat',
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            opacity: showBackgrounds ? 1 : 0,
            transition: 'opacity 0.3s ease',
            pointerEvents: 'none',
            zIndex: 0
          }}
        />
      )}
      <ModIcon item={item} size={56} style={{ position: 'relative', zIndex: 1 }} />
      <div className="mod-info" style={{ position: 'relative', zIndex: 1 }}>
        <div className="mod-name">{item.name}</div>
        <div className="mod-tags">
          <LoaderTags loaders={item.loaders} limit={compactView ? 1 : undefined} />
          <span className="mod-tag mr">MR</span>
        </div>
        {!compactView && <div className="mod-desc">{item.desc}</div>}
        {!compactView && (
          <div className="mod-stats">
            {item.dl ? (
              <div className="mod-stat">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>
                </svg>
                {item.dl}
              </div>
            ) : (
              <div className="mod-stat">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>
                </svg>
                Unknown
              </div>
            )}
            {item.r ? (
              <div className="mod-stat">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>
                </svg>
                {item.r}
              </div>
            ) : (
              <div className="mod-stat">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>
                </svg>
                Unknown
              </div>
            )}
            {item.author && (
              <div className="mod-stat">
                by {item.organization || item.author}
              </div>
            )}
            {!item.author && item.organization && (
              <div className="mod-stat">
                by {item.organization}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="mod-action" style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'stretch', justifyContent: 'space-between', height: '100%' }}>
        <button
          className={`btn-install${installed ? " installed" : ""}`}
          onClick={(e) => { e.stopPropagation(); onInstall(); }}
          onMouseEnter={() => setIsHovering(true)}
          onMouseLeave={() => setIsHovering(false)}
        >
          {isInstalling && !installed ? (
            "Installing..."
          ) : installed 
            ? (
              <>
                {isHovering ? (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                    <polyline points="3 6 5 6 21 6" />
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                    <line x1="10" y1="11" x2="10" y2="17" />
                    <line x1="14" y1="11" x2="14" y2="17" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                    <polyline points="20 6 9 17 4 12"/>
                  </svg>
                )}
                {isHovering ? "Delete" : "Installed"}
              </>
            )
            : (
              <>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                  <path d="M12 5v14M5 12h14"/>
                </svg>
                Install
              </>
            )
          }
        </button>
        {installed && onToggle && (
          <div
            className="mod-toggle-wrapper"
            onClick={(e) => { e.stopPropagation(); onToggle(); }}
            title={disabled ? "Enable mod" : "Disable mod"}
          >
            <span className="mod-toggle-label">{disabled ? "Disabled" : "Enabled"}</span>
            <div className={`mod-toggle-switch ${disabled ? "" : "active"}`}>
              <div className="mod-toggle-thumb" />
            </div>
          </div>
        )}
      </div>
      <CardProgress visible={isInstalling && !installed} progress={pct} />
    </div>
  );
}

// ── ResourcePack card ────────────────────────────────────────────
export function RpCard({ item, installed, onInstall, onClick }: ModCardProps) {
  const [isHovering, setIsHovering] = useState(false);
  const installingMods = useStore((s) => s.installingMods);
  const installProgress = useStore((s) => s.installProgress);
  const isInstalling = installingMods.includes(item.id);
  const pct = installProgress[item.id] ?? 0;
  
  return (
    <div className="rp-card" style={{ cursor: "pointer", position: "relative", overflow: "hidden" }} onClick={onClick}>
      <ModIcon item={item} />
      <div className="mod-info">
        <div className="mod-name">{item.name}</div>
        <div className="mod-desc">{item.desc}</div>
        <div className="mod-stats">
          {item.dl && <div className="mod-stat">↓ {item.dl}</div>}
          <div className="mod-stat">★ {item.r}</div>
          {item.author && <div className="mod-stat">by {item.author}</div>}
        </div>
      </div>
      <div className="mod-action">
        <button 
          className={`btn-install${installed ? " installed" : ""}`} 
          onClick={(e) => { e.stopPropagation(); onInstall(); }}
          onMouseEnter={() => setIsHovering(true)}
          onMouseLeave={() => setIsHovering(false)}
        >
          {isInstalling && !installed
            ? "⟳"
            : installed 
              ? (
                <>
                  {isHovering ? (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} width={11} height={11}>
                      <polyline points="3 6 5 6 21 6" />
                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                      <line x1="10" y1="11" x2="10" y2="17" />
                      <line x1="14" y1="11" x2="14" y2="17" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} width={11} height={11}>
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  )}
                  {isHovering ? "Delete" : "Installed"}
                </>
              )
              : "+ Install"
          }
        </button>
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
        className={`mod-card ${bgImage ? 'mod-card-with-bg' : ''} ${isInstalling ? 'mod-card-installing' : ''}`}
        style={{ cursor: "pointer", position: "relative", overflow: "hidden" }}
        onClick={onClick}
      >
        {bgImage && (
          <div
            className="mod-card-bg"
            style={{
              backgroundImage: `linear-gradient(to right, rgba(19, 22, 30, 0.98) 0%, rgba(19, 22, 30, 0.92) 40%, rgba(19, 22, 30, 0.85) 60%, rgba(19, 22, 30, 0.75) 100%), url(${bgImage})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center right',
              backgroundRepeat: 'no-repeat',
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              opacity: 1,
              transition: 'opacity 0.3s ease',
              pointerEvents: 'none',
              zIndex: 0
            }}
          />
        )}
        <ModIcon item={item} size={56} style={{ position: 'relative', zIndex: 1 }} />
        <div className="mod-info" style={{ position: 'relative', zIndex: 1 }}>
          <div className="mod-name">{item.name}</div>
          <div className="mod-tags">
            <span className={`perf-badge ${perfClass}`} style={{ fontSize: 10, padding: '1px 6px', marginRight: 4 }}>{perfLabel}</span>
            <span className="mod-tag mr">MR</span>
          </div>
        </div>
        <div className="mod-action" style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'stretch', justifyContent: 'space-between', height: '100%' }}>
          <button
            className={`btn-install${installed ? " installed" : ""}`}
            onClick={(e) => { e.stopPropagation(); onInstall(); }}
            onMouseEnter={() => setIsHovering(true)}
            onMouseLeave={() => setIsHovering(false)}
          >
            {isInstalling && !installed
              ? "⟳"
              : installed
                ? (
                  <>
                    {isHovering ? (
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} width={11} height={11}>
                        <polyline points="3 6 5 6 21 6" />
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                        <line x1="10" y1="11" x2="10" y2="17" />
                        <line x1="14" y1="11" x2="14" y2="17" />
                      </svg>
                    ) : (
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} width={11} height={11}>
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    )}
                    {isHovering ? "Delete" : "Installed"}
                  </>
                )
                : "+ Install"
            }
          </button>
          {installed && onToggle && (
            <div
              className="mod-toggle-wrapper"
              onClick={(e) => { e.stopPropagation(); onToggle(); }}
              title={disabled ? "Enable mod" : "Disable mod"}
            >
              <span className="mod-toggle-label">{disabled ? "Disabled" : "Enabled"}</span>
              <div className={`mod-toggle-switch ${disabled ? "" : "active"}`}>
                <div className="mod-toggle-thumb" />
              </div>
            </div>
          )}
        </div>
        <CardProgress visible={isInstalling && !installed} progress={pct} />
      </div>
    );
  }

  // ── Normal (non-compact) view ──
  return (
    <div
      className={`shader-card${disabled ? " shader-card-disabled" : ""}`}
      style={{ cursor: "pointer", position: "relative", overflow: "hidden" }}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      {cardBgSrc && showBackgrounds && !hasError && (
        <img
          src={cardBgSrc}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setImgErrors(prev => new Set(prev).add(activeSlide))}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            width: '100%',
            height: '100%',
            minHeight: '180px',
            objectFit: 'cover',
            zIndex: 0,
            WebkitMaskImage: 'linear-gradient(to bottom, black 0%, black 40%, transparent 82%)',
            maskImage: 'linear-gradient(to bottom, black 0%, black 40%, transparent 82%)',
            pointerEvents: 'none',
          }}
        />
      )}

      <div className="shader-preview card-thumb" style={{ position: 'relative' }}>
        {/* Crossfade slideshow: only render active + prev slides (max 2) */}
        {!showBackgrounds && hasSlideshow && (
          <>
            {/* Previous/outgoing slide — fades out with CSS animation */}
            {prevSlide !== null && slides[prevSlide] && !imgErrors.has(prevSlide) && (
              <img
                src={slides[prevSlide]}
                alt=""
                loading="lazy"
                decoding="async"
                style={{
                  position: 'absolute', top: 0, left: 0, width: '100%', height: '100%',
                  objectFit: 'cover', zIndex: 1, pointerEvents: 'none',
                  animation: 'shaderFadeOut 0.45s ease forwards',
                }}
              />
            )}
            {/* Active/incoming slide — always visible */}
            {currentSlide && !imgErrors.has(activeSlide) && (
              <img
                src={currentSlide}
                alt=""
                loading="lazy"
                decoding="async"
                onError={() => setImgErrors(prev => new Set(prev).add(activeSlide))}
                style={{
                  position: 'absolute', top: 0, left: 0, width: '100%', height: '100%',
                  objectFit: 'cover', zIndex: 2, opacity: 1,
                  transition: 'opacity 0.45s ease',
                }}
              />
            )}
          </>
        )}
        {!showBackgrounds && !hasSlideshow && currentSlide && !hasError ? (
          <img src={currentSlide} style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            loading="lazy" decoding="async"
            onError={() => setImgErrors(prev => new Set(prev).add(activeSlide))} />
        ) : !showBackgrounds && fallbackSrc ? (
          <img src={fallbackSrc} style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            loading="lazy" decoding="async"
            onError={() => setImgErrors(prev => new Set(prev).add(-1))} />
        ) : !showBackgrounds ? (
          <span style={{ fontSize: 40 }}>🌅</span>
        ) : null}

        {slides.length > 1 && (
          <div className="card-thumb-dots" style={{ opacity: isHovering ? 1 : 0, transition: 'opacity 0.2s ease' }}>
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

      <div className="shader-body" style={{ position: 'relative', zIndex: 1 }}>
        <div className="shader-name">{item.name}</div>
        <div className="shader-desc">{item.desc}</div>
        {item.author && (
          <div className="mod-stats" style={{ marginTop: 8, marginBottom: 8 }}>
            <div className="mod-stat">by {item.author}</div>
          </div>
        )}
        <div className="shader-footer">
          <span className={`perf-badge ${perfClass}`}>{perfLabel}</span>
          <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
            {installed && onToggle && (
              <div
                className="mod-toggle-wrapper"
                onClick={(e) => { e.stopPropagation(); onToggle(); }}
                title={disabled ? "Enable mod" : "Disable mod"}
                style={{ height: 32, padding: "0 10px", borderRadius: 6 }}
              >
                <span className="mod-toggle-label">{disabled ? "Disabled" : "Enabled"}</span>
                <div className={`mod-toggle-switch ${disabled ? "" : "active"}`}>
                  <div className="mod-toggle-thumb" />
                </div>
              </div>
            )}
            <button 
              className={`btn-install${installed ? " installed" : ""}`} 
              style={{ padding: "4px 10px", fontSize: 11, height: 32 }} 
              onClick={(e) => { e.stopPropagation(); onInstall(); }}
              onMouseEnter={() => setIsHovering(true)}
              onMouseLeave={() => setIsHovering(false)}
            >
              {isInstalling && !installed
                ? "⟳"
                : installed 
                  ? (
                    <>
                      {isHovering ? (
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} width={11} height={11}>
                          <polyline points="3 6 5 6 21 6" />
                          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                          <line x1="10" y1="11" x2="10" y2="17" />
                          <line x1="14" y1="11" x2="14" y2="17" />
                        </svg>
                      ) : (
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} width={11} height={11}>
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      )}
                      {isHovering ? "Delete" : "Installed"}
                    </>
                  )
                  : "+ Install"
              }
            </button>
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
        ? <div key={i} className="shader-card" style={{ opacity: 0.4 }}>
            <div className="shader-preview skeleton" />
            <div className="shader-body">
              <div className="skeleton sk-line" style={{ height: 14, width: "60%", marginBottom: 8 }} />
              <div className="skeleton sk-line" style={{ height: 11, width: "90%" }} />
            </div>
          </div>
        : <div key={i} className={variant === "rp" ? "rp-card" : "mod-card"} style={{ opacity: 0.4 }}>
            <div className="sk-icon skeleton" style={{ width: 52, height: 52, borderRadius: 10, flexShrink: 0 }} />
            <div className="sk-lines">
              <div className="sk-line skeleton" style={{ width: "55%", height: 13 }} />
              <div className="sk-line skeleton" style={{ width: "85%", height: 11 }} />
              <div className="sk-line skeleton" style={{ width: "65%", height: 10 }} />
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

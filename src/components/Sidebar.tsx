import React from "react";
import { useStore } from "../store";

interface NavItem {
  id: string;
  label: string;
  badge?: number;
}

export default function Sidebar() {
  const { currentPage, setPage, setSpotlightOpen, updateCounts, account } = useStore();

  const sections: { heading?: string; items: NavItem[] }[] = [
    {
      items: [
        { id: "home", label: "Home" },
        { id: "instances", label: "Instances" },
      ],
    },
    {
      heading: "Content",
      items: [
        { id: "mods", label: "Mods", badge: updateCounts.mods },
        { id: "resourcepacks", label: "Resource packs", badge: updateCounts.resourcepacks },
        { id: "shaders", label: "Shaders", badge: updateCounts.shaders },
        { id: "modpacks", label: "Modpacks" },
      ],
    },
    {
      heading: "Library",
      items: [
        { id: "updates", label: "Updates" },
        { id: "history", label: "History" },
        { id: "discover", label: "Discover" },
        { id: "featured", label: "Featured" },
      ],
    },
  ];

  const displayName = account?.username ?? "Steve";
  const accountLabel = account
    ? account.type === "tlauncher" ? "TLauncher"
    : account.type === "elyby" ? "Ely.by"
    : "Offline account"
    : "Offline account";

  return (
    <div className="sidebar">
      <button type="button" className="search-box sidebar-search" onClick={() => setSpotlightOpen(true)}>
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5}>
          <circle cx="7" cy="7" r="4.5" />
          <path d="m10.5 10.5 3 3" strokeLinecap="round" />
        </svg>
        <input readOnly placeholder="Search" tabIndex={-1} />
        <kbd>Ctrl K</kbd>
      </button>

      {sections.map((section, i) => (
        <div className="sidebar-section" key={section.heading ?? i}>
          {section.heading && <div className="sidebar-label">{section.heading}</div>}
          {section.items.map((item) => (
            <div
              key={item.id}
              className={`sidebar-item${currentPage === item.id ? " active" : ""}`}
              onClick={() => setPage(item.id)}
            >
              <span className="sidebar-item-text">{item.label}</span>
              {item.badge ? <span className="sidebar-badge">{item.badge}</span> : null}
            </div>
          ))}
        </div>
      ))}

      <div className="sidebar-spacer" />

      <div className="sidebar-section">
        <div className={`sidebar-item${currentPage === "settings" ? " active" : ""}`} onClick={() => setPage("settings")}>
          <span className="sidebar-item-text">Settings</span>
        </div>
      </div>

      <div className="sidebar-divider" />

      <div
        className={`profile-card${currentPage === "profile" ? " active" : ""}`}
        onClick={() => setPage("profile")}
      >
        <div className="profile-avatar">
          {account?.skinUrl ? (
            <img
              src={account.skinUrl}
              alt={displayName}
              style={{ width: 256, height: 256, imageRendering: "pixelated", position: "absolute", top: -32, left: -32 }}
              onError={(e) => {
                const el = e.target as HTMLImageElement;
                el.style.display = "none";
                el.parentElement!.textContent = displayName.charAt(0).toUpperCase();
              }}
            />
          ) : (
            <div style={{ width: "100%", height: "100%", display: "grid", placeItems: "center", background: "var(--surface-3)", color: "var(--text-2)", fontWeight: 600, fontSize: 12 }}>
              {displayName.charAt(0).toUpperCase()}
            </div>
          )}
        </div>
        <div style={{ minWidth: 0 }}>
          <div className="profile-name truncate">{displayName}</div>
          <div className="profile-type">{accountLabel}</div>
        </div>
      </div>
    </div>
  );
}

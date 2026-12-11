import React from "react";
import { useStore } from "../store";

const NAV_SECTIONS = {
  navigation: [
    { id: "home", label: "Home", icon: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></> },
    { id: "instances", label: "Instances", icon: <path strokeLinecap="round" strokeLinejoin="round" d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" /> },
    { id: "mods", label: "Mods", icon: <><path strokeLinecap="round" strokeLinejoin="round" d="M12 2L2 7l10 5 10-5-10-5z" /><path strokeLinecap="round" strokeLinejoin="round" d="M2 17l10 5 10-5" /><path strokeLinecap="round" strokeLinejoin="round" d="M2 12l10 5 10-5" /></> },
    { id: "resourcepacks", label: "Resource Packs", icon: <path strokeLinecap="round" strokeLinejoin="round" d="M4 16l4.586-4.586a2 2 0 0 1 2.828 0L16 16m-2-2 1.586-1.586a2 2 0 0 1 2.828 0L20 14m-6-6h.01M6 20h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2z" /> },
    { id: "shaders", label: "Shaders", icon: <><path strokeLinecap="round" strokeLinejoin="round" d="M12 3v1m0 16v1M3 12h1m16 0h1m-2.636-7.364-.707.707M4.343 19.657l.707-.707m0-14.02-.707-.707M19.657 19.657l-.707-.707" /><circle cx="12" cy="12" r="3" /></> },
    { id: "modpacks", label: "Modpacks", icon: <><rect x="3" y="3" width="18" height="18" rx="2" /><path strokeLinecap="round" strokeLinejoin="round" d="M9 3v18M3 9h18M3 15h18" /></> },
  ],
  browse: [
    { id: "updates", label: "Updates", icon: <><path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 0 0 4.582 9m0 0H9" /><path strokeLinecap="round" strokeLinejoin="round" d="M20 20v-5h-.581m0 0a8.003 8.003 0 0 1-15.357-2m15.357 2H15" /></> },
    { id: "history", label: "History", icon: <><circle cx="12" cy="12" r="9" /><path strokeLinecap="round" strokeLinejoin="round" d="M12 7v5l3 3" /></> },
    { id: "discover", label: "Discover", icon: <><circle cx="11" cy="11" r="8" /><path strokeLinecap="round" strokeLinejoin="round" d="m21 21-4.35-4.35" /></> },
    { id: "featured", label: "Featured", icon: <><path strokeLinecap="round" strokeLinejoin="round" d="M11.48 3.499a.562.562 0 0 1 1.04 0l2.125 5.111a.563.563 0 0 0 .475.345l5.518.442c.499.04.701.663.321.988l-4.204 3.602a.563.563 0 0 0-.182.557l1.285 5.385a.562.562 0 0 1-.84.61l-4.725-2.885a.562.562 0 0 0-.586 0L6.982 20.54a.562.562 0 0 1-.84-.61l1.285-5.386a.562.562 0 0 0-.182-.557l-4.204-3.602a.562.562 0 0 1 .321-.988l5.518-.442a.563.563 0 0 0 .475-.345L11.48 3.5Z" /></> },
  ],
  system: [
    { id: "settings", label: "Settings", icon: <><circle cx="12" cy="12" r="3" /><path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 0 0-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 0 0-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 0 0-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 0 0-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 0 0 1.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" /></> },
    { id: "profile", label: "Profile", icon: <><path strokeLinecap="round" strokeLinejoin="round" d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></> },
  ],
};

function Svg({ children }: { children: React.ReactNode }) {
  return (
    <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
      {children}
    </svg>
  );
}

export default function Sidebar() {
  const { currentPage, setPage, instances, selectedInstId, updateCounts, account } = useStore();
  
  const selInst = instances.find((i) => i.id === selectedInstId);
  const displayName = account?.username ?? "Steve";
  const accountLabel = account
    ? account.type === "tlauncher" ? "TLauncher"
    : account.type === "elyby" ? "Ely.by"
    : "Offline"
    : "Offline";

  return (
    <div className="sidebar">
      {/* NAVIGATION Section */}
      <div className="sidebar-section">
        <div className="sidebar-label">NAVIGATION</div>
        {NAV_SECTIONS.navigation.map(({ id, label, icon }) => (
          <div
            key={id}
            className={`sidebar-item${currentPage === id ? " active" : ""}`}
            onClick={() => setPage(id)}
          >
            <Svg>{icon}</Svg>
            <span className="sidebar-item-text">{label}</span>
            {id === "mods" && updateCounts.mods > 0 && (
              <span className="sidebar-badge">{updateCounts.mods}</span>
            )}
            {id === "resourcepacks" && updateCounts.resourcepacks > 0 && (
              <span className="sidebar-badge">{updateCounts.resourcepacks}</span>
            )}
            {id === "shaders" && updateCounts.shaders > 0 && (
              <span className="sidebar-badge">{updateCounts.shaders}</span>
            )}
          </div>
        ))}
      </div>

      {/* BROWSE Section */}
      <div className="sidebar-section">
        <div className="sidebar-label">BROWSE</div>
        {NAV_SECTIONS.browse.map(({ id, label, icon }) => (
          <div
            key={id}
            className={`sidebar-item${currentPage === id ? " active" : ""}`}
            onClick={() => setPage(id)}
          >
            <Svg>{icon}</Svg>
            <span className="sidebar-item-text">{label}</span>
          </div>
        ))}
      </div>

      {/* SYSTEM Section */}
      <div className="sidebar-section">
        <div className="sidebar-label">SYSTEM</div>
        {NAV_SECTIONS.system.map(({ id, label, icon }) => (
          <div
            key={id}
            className={`sidebar-item${currentPage === id ? " active" : ""}`}
            onClick={() => setPage(id)}
          >
            <Svg>{icon}</Svg>
            <span className="sidebar-item-text">{label}</span>
          </div>
        ))}
      </div>

      <div className="sidebar-spacer" />

      <div className="sidebar-divider" />
      <div
        className={`profile-card${currentPage === "profile" ? " active" : ""}`}
        onClick={() => setPage("profile")}
        style={{ cursor: "pointer" }}
      >
        <div className="profile-avatar" style={{ background: "var(--bg-elevated)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 16, color: "var(--accent)", overflow: "hidden", position: "relative" }}>
          {account?.skinUrl ? (
            <img
              src={account.skinUrl}
              alt={displayName}
              style={{
                width: 256,
                height: 256,
                imageRendering: "pixelated",
                position: "absolute",
                top: -32,
                left: -32,
              }}
              onError={(e) => {
                const el = e.target as HTMLImageElement;
                el.style.display = "none";
                el.parentElement!.textContent = displayName.charAt(0).toUpperCase();
              }}
            />
          ) : (
            displayName.charAt(0).toUpperCase()
          )}
        </div>
        <div>
          <div className="profile-name">{displayName}</div>
          <div className="profile-type" style={{ color: account ? "var(--accent)" : "var(--text-muted)" }}>{accountLabel}</div>
        </div>
        <div className="profile-more">›</div>
      </div>
    </div>
  );
}

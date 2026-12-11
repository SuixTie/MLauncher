import React from "react";
import { ActivityItem } from "../store";

interface ActivityPanelProps {
  isOpen: boolean;
  onClose: () => void;
  activities: ActivityItem[];
}

// ── Определяем тип действия по тексту сообщения ──────────────────
type ActionType = "install" | "remove" | "update" | "launch" | "create" | "config" | "default";

function getActionType(message: string): ActionType {
  const m = message.toLowerCase();
  if (m.includes("install") || m.includes("added")) return "install";
  if (m.includes("remov") || m.includes("delet") || m.includes("uninstall")) return "remove";
  if (m.includes("updat")) return "update";
  if (m.includes("launch") || m.includes("start") || m.includes("play")) return "launch";
  if (m.includes("creat") || m.includes("new instance")) return "create";
  if (m.includes("config") || m.includes("setting") || m.includes("edit") || m.includes("saved")) return "config";
  return "default";
}

const ACTION_META: Record<ActionType, { icon: React.ReactNode; color: string; bg: string; label: string }> = {
  install: {
    icon: (
      <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
        <polyline points="7 10 12 15 17 10"/>
        <line x1={12} y1={15} x2={12} y2={3}/>
      </svg>
    ),
    color: "var(--accent)",
    bg: "color-mix(in srgb,var(--accent) 15%,transparent)",
    label: "Installed",
  },
  remove: {
    icon: (
      <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
        <polyline points="3 6 5 6 21 6"/>
        <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
        <path d="M10 11v6M14 11v6"/>
      </svg>
    ),
    color: "var(--red)",
    bg: "color-mix(in srgb,var(--red) 15%,transparent)",
    label: "Removed",
  },
  update: {
    icon: (
      <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
        <polyline points="23 4 23 10 17 10"/>
        <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
      </svg>
    ),
    color: "var(--accent-blue)",
    bg: "color-mix(in srgb,var(--accent-blue) 15%,transparent)",
    label: "Updated",
  },
  launch: {
    icon: (
      <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
        <polygon points="5 3 19 12 5 21 5 3"/>
      </svg>
    ),
    color: "var(--accent-purple)",
    bg: "color-mix(in srgb,var(--accent-purple) 15%,transparent)",
    label: "Launched",
  },
  create: {
    icon: (
      <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
        <line x1={12} y1={5} x2={12} y2={19}/>
        <line x1={5} y1={12} x2={19} y2={12}/>
      </svg>
    ),
    color: "var(--accent-teal)",
    bg: "color-mix(in srgb,var(--accent-teal) 15%,transparent)",
    label: "Created",
  },
  config: {
    icon: (
      <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
        <path d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 0 0-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 0 0-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 0 0-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 0 0-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 0 0 1.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"/>
        <circle cx={12} cy={12} r={3}/>
      </svg>
    ),
    color: "var(--accent-orange)",
    bg: "color-mix(in srgb,var(--accent-orange) 15%,transparent)",
    label: "Configured",
  },
  default: {
    icon: (
      <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
        <circle cx={12} cy={12} r={10}/>
        <line x1={12} y1={8} x2={12} y2={12}/>
        <line x1={12} y1={16} x2={12.01} y2={16}/>
      </svg>
    ),
    color: "var(--text-muted)",
    bg: "var(--bg-overlay)",
    label: "Action",
  },
};

function formatTime(date: Date) {
  const now = new Date();
  const diff = now.getTime() - date.getTime();
  const seconds = Math.floor(diff / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (seconds < 60) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (hours < 24) return `${hours}h ago`;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

// Группируем по дате (сегодня / вчера / дата)
function groupByDate(activities: ActivityItem[]) {
  const groups: { label: string; items: ActivityItem[] }[] = [];
  const today = new Date().toDateString();
  const yesterday = new Date(Date.now() - 86400000).toDateString();

  for (const a of activities) {
    const d = new Date(a.timestamp).toDateString();
    const label = d === today ? "Today" : d === yesterday ? "Yesterday"
      : new Date(a.timestamp).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
    const last = groups[groups.length - 1];
    if (last?.label === label) last.items.push(a);
    else groups.push({ label, items: [a] });
  }
  return groups;
}

export default function ActivityPanel({ isOpen, onClose, activities }: ActivityPanelProps) {
  if (!isOpen) return null;
  const groups = groupByDate(activities);

  return (
    <>
      <div className="activity-overlay" onClick={onClose} />
      <div className="activity-panel-side">

        {/* Header */}
        <div className="activity-header">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth={2}>
              <path d="M12 8v4l3 3m6-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0z"/>
            </svg>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Activity Log</h3>
            {activities.length > 0 && (
              <span style={{
                background: "var(--accent)", color: "#0d0f14",
                fontSize: 10, fontWeight: 800, padding: "1px 6px",
                borderRadius: 10, fontFamily: "'JetBrains Mono',monospace",
              }}>
                {activities.length}
              </span>
            )}
          </div>
          <button className="close-btn" onClick={onClose} title="Close" style={{
            width: 28, height: 28, borderRadius: 6, background: "var(--bg-overlay)",
            border: "1px solid var(--border)", cursor: "pointer", display: "flex",
            alignItems: "center", justifyContent: "center", color: "var(--text-muted)",
            transition: "all .15s",
          }}>
            <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <line x1={18} y1={6} x2={6} y2={18}/>
              <line x1={6} y1={6} x2={18} y2={18}/>
            </svg>
          </button>
        </div>

        {/* Content */}
        <div className="activity-content">
          {activities.length === 0 ? (
            <div className="activity-empty">
              <div style={{
                width: 48, height: 48, borderRadius: "50%", marginBottom: 14,
                background: "var(--bg-overlay)", display: "flex",
                alignItems: "center", justifyContent: "center",
              }}>
                <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" strokeWidth={1.5}>
                  <path d="M12 8v4l3 3m6-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0z"/>
                </svg>
              </div>
              <p className="activity-empty-title">No activity yet</p>
              <p className="activity-empty-subtitle">Install some mods to get started!</p>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
              {groups.map((group) => (
                <div key={group.label}>
                  {/* Date label */}
                  <div style={{
                    fontSize: 10, fontWeight: 700, textTransform: "uppercase",
                    letterSpacing: ".1em", color: "var(--text-muted)",
                    marginBottom: 8, paddingLeft: 2,
                  }}>
                    {group.label}
                  </div>

                  {/* Cards */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {group.items.map((activity) => {
                      const type = getActionType(activity.message);
                      const meta = ACTION_META[type];
                      return (
                        <div key={activity.id} style={{
                          display: "flex", gap: 10, padding: "10px 12px",
                          background: "var(--bg-raised)", border: "1px solid var(--border)",
                          borderRadius: 10, transition: "all .15s", alignItems: "flex-start",
                          borderLeft: `3px solid ${meta.color}`,
                          cursor: "default",
                        }}
                          onMouseEnter={(e) => {
                            (e.currentTarget as HTMLElement).style.background = "var(--bg-hover)";
                            (e.currentTarget as HTMLElement).style.borderColor = "var(--border-light)";
                            (e.currentTarget as HTMLElement).style.borderLeftColor = meta.color;
                          }}
                          onMouseLeave={(e) => {
                            (e.currentTarget as HTMLElement).style.background = "var(--bg-raised)";
                            (e.currentTarget as HTMLElement).style.borderColor = "var(--border)";
                            (e.currentTarget as HTMLElement).style.borderLeftColor = meta.color;
                          }}
                        >
                          {/* Icon */}
                          <div style={{
                            width: 30, height: 30, borderRadius: 8, flexShrink: 0,
                            background: meta.bg, color: meta.color,
                            display: "flex", alignItems: "center", justifyContent: "center",
                            marginTop: 1,
                          }}>
                            {meta.icon}
                          </div>

                          {/* Text */}
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{
                              fontSize: 12.5, fontWeight: 600, color: "var(--text-primary)",
                              lineHeight: 1.4, marginBottom: 3,
                              wordBreak: "break-word",
                            }}>
                              {activity.message}
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                              <span style={{
                                fontSize: 10, fontWeight: 700, textTransform: "uppercase",
                                letterSpacing: ".06em", color: meta.color,
                                background: meta.bg, padding: "1px 5px", borderRadius: 4,
                              }}>
                                {meta.label}
                              </span>
                              <span style={{
                                fontSize: 11, color: "var(--text-muted)",
                                fontFamily: "'JetBrains Mono',monospace",
                              }}>
                                {formatTime(activity.timestamp)}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
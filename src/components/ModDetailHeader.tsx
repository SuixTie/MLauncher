import React, { useState } from "react";
import { MrItem, useStore } from "../store";
import { ModIcon, LoaderTags } from "./UI";

function formatNum(n: string | number | undefined): string {
  if (n == null) return "?";
  const num = typeof n === "string" ? parseFloat(n.replace(/[^0-9.]/g, "")) : n;
  if (isNaN(num)) return String(n);
  if (num >= 1_000_000) return (num / 1_000_000).toFixed(1) + "M";
  if (num >= 1_000) return (num / 1_000).toFixed(0) + "K";
  return String(num);
}

interface ModDetailHeaderProps {
  item: MrItem;
  installed: boolean;
  installedModVer: string | null;
  bestVersion: any | null;
  isLoading: boolean;
  projectData: any | null;
  isHoveringInstall: boolean;
  setIsHoveringInstall: (v: boolean) => void;
  installing: boolean;
  installProgress: number;
  showRemove: boolean;
  disabled: boolean;
  onInstall: () => void;
  onShowFile: () => void;
  onToggleDisabled: () => void;
}

export default function ModDetailHeader({
  item,
  installed,
  installedModVer,
  bestVersion,
  isLoading,
  projectData,
  isHoveringInstall,
  setIsHoveringInstall,
  installing,
  installProgress,
  showRemove,
  disabled,
  onInstall,
  onShowFile,
  onToggleDisabled,
}: ModDetailHeaderProps) {
  return (
    <div
      style={{
        background: "var(--bg-surface)",
        border: "1px solid var(--border)",
        borderRadius: "12px",
        padding: "20px 24px",
        boxShadow: "none",
        position: "relative",
        borderBottomColor: "var(--border)",
        borderBottomStyle: "solid",
        borderBottomWidth: "1px",
      }}
    >
      <div style={{ display: "flex", gap: 18, alignItems: "flex-start" }}>
        <div style={{ flexShrink: 0 }}>
          {isLoading ? (
            <div
              className="skeleton"
              style={{ width: 96, height: 96, borderRadius: 12 }}
            />
          ) : (
            <ModIcon item={item} size={96} />
          )}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              marginBottom: 6,
              flexWrap: "wrap",
            }}
          >
            {isLoading ? (
              <div
                className="skeleton"
                style={{ height: 26, width: 180, borderRadius: 6 }}
              />
            ) : (
              <>
                <h2
                  style={{
                    fontSize: 22,
                    fontWeight: 800,
                    margin: 0,
                    color: "#ffffff",
                  }}
                >
                  {item.name}
                </h2>
                <LoaderTags loaders={item.loaders} />
              </>
            )}
          </div>
          {isLoading ? (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
                marginBottom: 14,
              }}
            >
              <div className="skeleton" style={{ height: 13, width: "85%" }} />
              <div className="skeleton" style={{ height: 13, width: "70%" }} />
            </div>
          ) : (
            <div
              style={{
                fontSize: 13,
                color: "var(--text-secondary)",
                marginBottom: 14,
                lineHeight: 1.6,
              }}
            >
              {item.desc}
            </div>
          )}
          <div
  style={{
    display: "flex",
    gap: 8,
    marginBottom: 14,
    flexWrap: "wrap",
  }}
>
  {/* Приоритет: item.dl (из search API, более свежие) > projectData?.downloads */}
  {!isLoading && (item.dl || projectData?.downloads) && (
    <div
      style={{
        fontSize: 12,
        padding: "4px 10px",
        borderRadius: 6,
        background: "#13161e",
        border: "1px solid var(--border)",
        fontWeight: 700,
        color: "#8892a8",
        display: "flex",
        alignItems: "center",
        gap: 4,
      }}
    >
      <svg
        width={13}
        height={13}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.5}
        style={{ marginRight: 4, flexShrink: 0 }}
      >
        <path d="M12 3v13M6 11l6 6 6-6" />
        <path d="M4 20h16" />
      </svg>
      {item.dl || formatNum(projectData?.downloads ?? 0)} downloads
    </div>
  )}
  {/* Приоритет: item.r (из search API, более свежие) > projectData?.followers */}
  {!isLoading && (item.r || projectData?.followers) && (
    <div
      style={{
        fontSize: 12,
        padding: "4px 10px",
        borderRadius: 6,
        background: "#13161e",
        border: "1px solid var(--border)",
        fontWeight: 700,
        color: "#8892a8",
      }}
    >
      {item.r || formatNum(projectData?.followers ?? 0)} followers
    </div>
  )}
{(installed || installedModVer || bestVersion?.version_number || item.ver) && !isLoading && (
              <div
                style={{
                  fontSize: 12,
                  padding: "4px 10px",
                  borderRadius: 6,
                  background: "#13161e",
                  border: "1px solid var(--border)",
                  fontWeight: 600,
                  fontFamily: "'JetBrains Mono',monospace",
                  color: "#8892a8",
                  display: "flex",
                  alignItems: "center",
                  gap: 5,
                }}
              >
                {(installedModVer ?? bestVersion?.version_number ?? item.ver) || "—"}
                {installed && (
                  <span
                    style={{
                      fontSize: 10,
                      color: "var(--text-muted)",
                      fontWeight: 600,
                    }}
                  >
                    installed
                  </span>
                )}
              </div>
            )}
          </div>

          <div style={{ display: "flex", gap: 10 }}>
            <button
              disabled={!installed && !bestVersion}
              style={{
                width: 130,
                height: 34,
                fontWeight: 700,
                fontSize: 13,
                position: "relative",
                overflow: "hidden",
                padding: 0,
                background: installed
                  ? "var(--bg-raised)"
                  : !bestVersion
                  ? "var(--bg-overlay)"
                  : "var(--accent)",
                border: `1px solid ${
                  showRemove
                    ? "#f87171"
                    : installed
                    ? "var(--border)"
                    : "transparent"
                }`,
                borderRadius: 8,
                cursor:
                  !installed && !bestVersion ? "not-allowed" : "pointer",
                opacity: !installed && !bestVersion ? 0.5 : 1,
                boxShadow: isHoveringInstall
                  ? showRemove
                    ? "0 6px 20px 0 rgba(248,113,113,0.4)"
                    : !installed
                    ? "0 6px 20px 0 color-mix(in srgb, var(--accent) 50%, transparent)"
                    : "0 6px 20px 0 rgba(255,255,255,0.1)"
                  : "none",
                transition:
                  "border-color .15s, background .15s, box-shadow .15s, transform .15s, opacity .15s",
                transform:
                  isHoveringInstall && !installed && bestVersion
                    ? "translateY(-2px)"
                    : "translateY(0)",
              }}
              onMouseEnter={() => setIsHoveringInstall(true)}
              onMouseLeave={() => setIsHoveringInstall(false)}
              onClick={() => {
                if (!installing && (installed || bestVersion)) onInstall();
              }}
            >
              <span
                style={{
                  position: "absolute",
                  inset: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "flex-start",
                  paddingLeft: 14,
                  color: "#000",
                  fontWeight: 700,
                  opacity: installed ? 0 : 1,
                  transition: "opacity .15s",
                  pointerEvents: "none",
                  animation: installing
                    ? "install-pulse 0.8s ease-in-out infinite"
                    : "none",
                }}
              >
                {installing
                  ? `Installing… ${Math.round(installProgress)}%`
                  : "+ Install"}
              </span>
              <span
                style={{
                  position: "absolute",
                  inset: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "flex-start",
                  paddingLeft: 14,
                  gap: 5,
                  color: "#8892a8",
                  opacity: installed && !showRemove ? 1 : 0,
                  transition: "opacity .15s",
                  pointerEvents: "none",
                }}
              >
                ✓ Installed
              </span>
              <span
                style={{
                  position: "absolute",
                  inset: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "flex-start",
                  paddingLeft: 14,
                  gap: 6,
                  color: "#f87171",
                  opacity: showRemove ? 1 : 0,
                  transition: "opacity .15s",
                  pointerEvents: "none",
                }}
              >
                <svg
                  width={14}
                  height={14}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#f87171"
                  strokeWidth={2}
                >
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6" />
                  <path d="M10 11v6M14 11v6" />
                  <path d="M9 6V4h6v2" />
                </svg>
                Remove
              </span>
            </button>
            {installed && (
              <button
                className="btn btn-ghost"
                style={{ fontSize: 13 }}
                title="Show in folder"
                onClick={onShowFile}
              >
                <svg
                  width={13}
                  height={13}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  style={{ marginRight: 4 }}
                >
                  <path d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
                </svg>
                Show file
              </button>
            )}
            {installed && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "6px 12px",
                  borderRadius: 8,
                  border: "1px solid var(--border)",
                  background: "var(--bg-raised)",
                  cursor: "pointer",
                  transition: "all 0.15s",
                  userSelect: "none",
                }}
                onClick={onToggleDisabled}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = "var(--bg-hover)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = "var(--bg-raised)";
                }}
              >
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    color: disabled ? "var(--text-muted)" : "var(--text-primary)",
                    transition: "color 0.15s",
                  }}
                >
                  {disabled ? "Disabled" : "Enabled"}
                </span>
                <div
                  style={{
                    width: 36,
                    height: 20,
                    borderRadius: 10,
                    background: disabled ? "var(--bg-overlay)" : "var(--accent)",
                    position: "relative",
                    transition: "background 0.2s",
                  }}
                >
                  <div
                    style={{
                      width: 16,
                      height: 16,
                      borderRadius: "50%",
                      background: "#fff",
                      position: "absolute",
                      top: 2,
                      left: disabled ? 2 : 18,
                      transition: "left 0.2s",
                      boxShadow: "0 2px 4px rgba(0,0,0,0.2)",
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

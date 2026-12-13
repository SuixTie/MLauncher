import React from "react";
import { MrItem } from "../store";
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
  installing,
  installProgress,
  showRemove,
  disabled,
  onInstall,
  onShowFile,
  onToggleDisabled,
}: ModDetailHeaderProps) {
  const downloads = item.dl || (projectData?.downloads != null ? formatNum(projectData.downloads) : null);
  const followers = item.r || (projectData?.followers != null ? formatNum(projectData.followers) : null);
  const version = installedModVer ?? bestVersion?.version_number ?? item.ver;

  const installButtonClass = installed
    ? showRemove
      ? "btn btn-danger"
      : "btn btn-ghost"
    : "btn btn-primary";

  const installLabel = installing
    ? `Installing ${Math.round(installProgress)}%`
    : installed
      ? showRemove
        ? "Remove"
        : "Installed"
      : "Install";

  return (
    <div className="project-hero">
      <div style={{ flexShrink: 0 }}>
        {isLoading ? (
          <div className="skeleton" style={{ width: 72, height: 72, borderRadius: 6 }} />
        ) : (
          <ModIcon item={item} size={72} />
        )}
      </div>

      <div className="project-hero__body">
        <div className="project-hero__title-row">
          {isLoading ? (
            <div className="skeleton" style={{ height: 22, width: 200, borderRadius: 4 }} />
          ) : (
            <>
              <h1 className="project-hero__title">{item.name}</h1>
              <LoaderTags loaders={item.loaders} />
            </>
          )}
        </div>

        {!isLoading && item.desc && <p className="project-hero__desc">{item.desc}</p>}

        {!isLoading && (
          <div className="project-hero__meta">
            {downloads && <span><strong>{downloads}</strong> downloads</span>}
            {followers && <span><strong>{followers}</strong> followers</span>}
            {version && <span className="project-hero__version">{version}</span>}
            {installed && <span className="project-hero__installed">Installed</span>}
          </div>
        )}

        {!isLoading && (
          <div className="project-hero__actions">
            <button
              type="button"
              className={`${installButtonClass} project-install`}
              disabled={installing || (!installed && !bestVersion)}
              onClick={onInstall}
              title={!installed && !bestVersion ? "No compatible version for this instance" : undefined}
            >
              {installLabel}
            </button>

            {installed && (
              <button type="button" className="btn btn-ghost" onClick={onShowFile} title="Show in folder">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 7v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-6l-2-2H5a2 2 0 0 0-2 2Z" />
                </svg>
                Show file
              </button>
            )}

            {installed && (
              <div className="mod-toggle-wrapper" onClick={onToggleDisabled} title={disabled ? "Enable" : "Disable"}>
                <div className={`mod-toggle-switch ${disabled ? "" : "active"}`}>
                  <div className="mod-toggle-thumb" />
                </div>
                <span className="mod-toggle-label">{disabled ? "Disabled" : "Enabled"}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {installing && (
        <div className="project-hero__progress">
          <div style={{ width: `${installProgress}%` }} />
        </div>
      )}
    </div>
  );
}

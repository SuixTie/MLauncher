import { useState, useRef, useEffect } from "react";
import { useStore } from "../store";


interface LaunchProgress {
  stage: string;
  progress: number;
  message: string;
}

export default function InstanceActionBar() {
  const { instances, selectedInstId, setSelectedInstId, setPage, setEditInstId, toast, gameDir, updateInstance, account } = useStore();
  const selectedInstance = instances.find((i) => i.id === selectedInstId);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [isLaunching, setIsLaunching] = useState(false);
  const [launchProgress, setLaunchProgress] = useState<LaunchProgress | null>(null);
  const [hoverCancel, setHoverCancel] = useState(false);
  const cancelledRef = useRef(false);
  const launchButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isLaunching) {
      setHoverCancel(false);
      return;
    }
    // Когда переходим в isLaunching, проверяем — курсор уже над кнопкой?
    if (launchButtonRef.current) {
      const isAlreadyHovered = launchButtonRef.current.matches(':hover');
      if (isAlreadyHovered) setHoverCancel(true);
    }
  }, [isLaunching]);
  const dropdownRef = useRef<HTMLDivElement>(null);

  function isTauriRuntime(): boolean {
    if (typeof window === "undefined") return false;
    const w = window as Window & {
      __TAURI__?: unknown;
      __TAURI_INTERNALS__?: { transformCallback?: unknown };
    };

    return Boolean(w.__TAURI__ || typeof w.__TAURI_INTERNALS__?.transformCallback === "function");
  }

  useEffect(() => {
    if (!isTauriRuntime()) return;

    let unlisten: (() => void) | null = null;
    let cancelled = false;

    async function subscribe() {
      try {
        const { listen } = await import("@tauri-apps/api/event");
        unlisten = await listen<LaunchProgress>("launch-progress", (event) => {
          if (!cancelled) setLaunchProgress(event.payload);
        });
      } catch (err) {
        console.error("Failed to listen to launch progress:", err);
      }
    }

    void subscribe();

    return () => {
      cancelled = true;
      if (unlisten) {
        void unlisten();
      }
    };
  }, []);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    }

    if (dropdownOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [dropdownOpen]);

  if (!selectedInstance) return null;

  async function handleLaunch() {
    try {
      setIsLaunching(true);
      cancelledRef.current = false;
      setLaunchProgress({ stage: "starting", progress: 0, message: "Starting..." });
      toast(`Launching ${selectedInstance.name}...`, "info");

      const { invoke } = await import("@tauri-apps/api/core");

      // Сбрасываем флаг отмены перед новым запуском
      await invoke("reset_launch_cancel");

      // Финальная проверка перед запуском
      if (cancelledRef.current) {
        return;
      }
      
      console.log("🔑 Account type:", account?.type, "| Account:", account);
      console.log("🔑 Passing to launch_game → accountType:", account?.type || null);

      // Начинаем отслеживание сессии
      await invoke("start_play_session", { instanceId: selectedInstance.id.toString() });

      const result = await invoke("launch_game", {
        instanceId: selectedInstance.id.toString(),
        instanceName: selectedInstance.name,
        version: selectedInstance.version,
        loader: selectedInstance.loader,
        ram: selectedInstance.ram,
        javaPath: selectedInstance.javaPath || null,
        jvmArgs: selectedInstance.jvmArgs || null,
        resW: selectedInstance.resW,
        resH: selectedInstance.resH,
        fullscreen: selectedInstance.fullscreen || false,
        buildPath: selectedInstance.buildPath || gameDir || null,
        username: account?.username || null,
        uuid: account?.uuid || null,
        accessToken: account?.accessToken || null,
        accountType: account?.type || null,
      });
      
      // Обновляем статус: игра запущена
      const now = new Date();
      const launchTimeStr = now.toLocaleString("en-US", { 
        month: "short", 
        day: "numeric", 
        hour: "numeric", 
        minute: "2-digit",
        hour12: true 
      });
      updateInstance(selectedInstance.id, { 
        lastPlayed: launchTimeStr,
        isPlaying: true 
      });
      
      toast(result as string, "success");
      setLaunchProgress(null);
      setIsLaunching(false);
      
      // Мониторинг процесса игры
      const monitorInterval = setInterval(async () => {
        try {
          const isRunning = await invoke("check_process_status", { 
            instanceId: selectedInstance.id.toString() 
          }) as boolean;
          
          if (!isRunning) {
            clearInterval(monitorInterval);
            
            const playedMinutes = await invoke("end_play_session", { 
              instanceId: selectedInstance.id.toString() 
            }) as number;
            
            const closeTime = new Date();
            const closeTimeStr = closeTime.toLocaleString("en-US", { 
              month: "short", 
              day: "numeric", 
              hour: "numeric", 
              minute: "2-digit",
              hour12: true 
            });
            
            if (playedMinutes > 0) {
              const currentPlayTime = selectedInstance.playTime || 0;
              updateInstance(selectedInstance.id, { 
                playTime: currentPlayTime + playedMinutes,
                lastPlayed: closeTimeStr,
                isPlaying: false
              });
              console.log(`✅ Game closed at ${closeTimeStr}. Played ${playedMinutes} minutes`);
              toast(`Played ${playedMinutes} minutes`, "info");
            } else {
              updateInstance(selectedInstance.id, { 
                lastPlayed: closeTimeStr,
                isPlaying: false
              });
            }
          }
        } catch (err) {
          console.error("Error monitoring process:", err);
          clearInterval(monitorInterval);
        }
      }, 5000);
      
      setTimeout(() => {
        clearInterval(monitorInterval);
        invoke("end_play_session", { instanceId: selectedInstance.id.toString() })
          .then((playedMinutes) => {
            if (typeof playedMinutes === 'number' && playedMinutes > 0) {
              const currentPlayTime = selectedInstance.playTime || 0;
              const closeTime = new Date();
              const closeTimeStr = closeTime.toLocaleString("en-US", { 
                month: "short", 
                day: "numeric", 
                hour: "numeric", 
                minute: "2-digit",
                hour12: true 
              });
              updateInstance(selectedInstance.id, { 
                playTime: currentPlayTime + playedMinutes,
                lastPlayed: closeTimeStr,
                isPlaying: false
              });
            }
          })
          .catch(console.error);
      }, 8 * 60 * 60 * 1000);
      
    } catch (err) {
      console.error("Failed to launch game:", err);
      toast(`Failed to launch: ${err}`, "error");
      setLaunchProgress(null);
      setIsLaunching(false);
    }
  }

  async function handleCancelLaunch() {
    cancelledRef.current = true;
    setIsLaunching(false);
    setLaunchProgress(null);
    setHoverCancel(false);
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("cancel_launch");
      toast("Запуск отменён", "info");
    } catch (err) {
      console.error("Failed to cancel launch:", err);
    }
  }

  async function handleOpenFolder() {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("open_instance_folder", {
        instanceId: selectedInstance.id.toString(),
        instanceName: selectedInstance.name,
        buildPath: selectedInstance.buildPath || gameDir || null
      });
      toast("Opened instance folder", "success");
    } catch (err) {
      console.error("Failed to open folder:", err);
      toast("Failed to open folder", "error");
    }
  }

  function handleOpenSettings() {
    setEditInstId(selectedInstance.id, "instances");
    setPage("instance-edit");
  }

  function handleSelectInstance(id: number) {
    setSelectedInstId(id);
    setDropdownOpen(false);
  }

  return (
    <div className="instance-action-bar">
      {isLaunching && launchProgress && (
        <div 
          className="instance-action-progress"
          style={{
            width: `${launchProgress.progress * 100}%`,
          }}
        />
      )}
      <div className="instance-action-info" ref={dropdownRef}>
        <div 
          className="instance-action-icon" 
          style={{ background: selectedInstance.iconBg }}
        >
          {selectedInstance.iconUrl ? (
            <img 
              src={selectedInstance.iconUrl} 
              alt={selectedInstance.name}
              style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: 8 }} 
            />
          ) : (
            <div style={{
              width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
              color: selectedInstance.color, fontWeight: 700, fontSize: 16, borderRadius: 8,
            }}>
              {selectedInstance.name.charAt(0).toUpperCase()}
            </div>
          )}
        </div>
        <div 
          className="instance-action-details" 
          onClick={() => setDropdownOpen(!dropdownOpen)}
          style={{ cursor: "pointer" }}
        >
          <div className="instance-action-name">
            {selectedInstance.name}
            <svg 
              width={12} 
              height={12} 
              viewBox="0 0 24 24" 
              fill="none" 
              stroke="currentColor" 
              strokeWidth={2}
              style={{ 
                marginLeft: 6, 
                transition: "transform .2s",
                transform: dropdownOpen ? "rotate(180deg)" : "rotate(0deg)"
              }}
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </div>
          <div className="instance-action-meta">
            {isLaunching && launchProgress ? (
              <span style={{ color: "var(--accent)", fontWeight: 600 }}>
                {launchProgress.message}
              </span>
            ) : (
              <>
                {selectedInstance.version} · {selectedInstance.loader} · {selectedInstance.installedMods.filter(m => !m.type || m.type === 'mod').length} mods
              </>
            )}
          </div>
        </div>

        {dropdownOpen && (
          <div className="instance-dropdown">
            {instances.map((inst) => (
              <div
                key={inst.id}
                className={`instance-dropdown-item${inst.id === selectedInstId ? " active" : ""}`}
                onClick={() => handleSelectInstance(inst.id)}
              >
                <div 
                  className="instance-dropdown-icon" 
                  style={{ background: inst.iconBg }}
                >
                  {inst.iconUrl ? (
                    <img 
                      src={inst.iconUrl} 
                      alt={inst.name}
                      style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: 6 }} 
                    />
                  ) : (
                    <div style={{
                      width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
                      color: inst.color, fontWeight: 700, fontSize: 12, borderRadius: 6,
                    }}>
                      {inst.name.charAt(0).toUpperCase()}
                    </div>
                  )}
                </div>
                <div className="instance-dropdown-details">
                  <div className="instance-dropdown-name">{inst.name}</div>
                  <div className="instance-dropdown-meta">
                    {inst.version} · {inst.loader}
                  </div>
                </div>
                {inst.id === selectedInstId && (
                  <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} style={{ marginLeft: "auto" }}>
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="instance-action-buttons">
        {isLaunching ? (
          <button 
            ref={launchButtonRef}
            className={hoverCancel ? "btn-action btn-action-danger" : "btn-action btn-action-primary"}
            onClick={handleCancelLaunch}
            onMouseEnter={() => setHoverCancel(true)}
            onMouseLeave={() => setHoverCancel(false)}
            style={{ position: "relative", overflow: "hidden" }}
          >
            {launchProgress && (
              <div 
                style={{
                  position: "absolute",
                  left: 0,
                  top: 0,
                  bottom: 0,
                  background: "rgba(255,255,255,0.15)",
                  width: `${launchProgress.progress * 100}%`,
                  transition: "width 0.3s ease",
                  pointerEvents: "none"
                }}
              />
            )}
            {hoverCancel ? (
              <>
                <svg width={16} height={16} viewBox="0 0 24 24" fill="currentColor" style={{ position: "relative", zIndex: 1 }}>
                  <rect x="6" y="6" width="12" height="12" />
                </svg>
                <span style={{ position: "relative", zIndex: 1 }}>Cancel</span>
              </>
            ) : (
              <>
                <svg width={16} height={16} viewBox="0 0 24 24" fill="currentColor" style={{ position: "relative", zIndex: 1 }}>
                  <path d="M8 5v14l11-7z" />
                </svg>
                <span style={{ position: "relative", zIndex: 1 }}>
                  Launching {launchProgress ? `${Math.round(launchProgress.progress * 100)}%` : ""}
                </span>
              </>
            )}
          </button>
        ) : (
          <button 
            className="btn-action btn-action-primary" 
            onClick={handleLaunch}
            style={{ position: "relative", overflow: "hidden" }}
          >
            <svg width={16} height={16} viewBox="0 0 24 24" fill="currentColor" style={{ position: "relative", zIndex: 1 }}>
              <path d="M8 5v14l11-7z" />
            </svg>
            <span style={{ position: "relative", zIndex: 1 }}>Launch</span>
          </button>
        )}
        <button className="btn-action" onClick={handleOpenFolder}>
          <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
          </svg>
          Open Folder
        </button>
        <button className="btn-action" onClick={handleOpenSettings}>
          <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
            <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
            <circle cx={12} cy={12} r={3} />
          </svg>
          Settings
        </button>
      </div>
    </div>
  );
}

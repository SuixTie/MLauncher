import { useCallback, useEffect, useRef, useState } from "react";
import { Instance, useStore } from "../store";

export interface LaunchProgress {
  stage: string;
  progress: number;
  message: string;
}

const MONITOR_INTERVAL = 5000;
const MAX_SESSION = 8 * 60 * 60 * 1000;

function isTauriRuntime(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as Window & {
    __TAURI__?: unknown;
    __TAURI_INTERNALS__?: { transformCallback?: unknown };
  };
  return Boolean(w.__TAURI__ || typeof w.__TAURI_INTERNALS__?.transformCallback === "function");
}

function timeLabel(date: Date) {
  return date.toLocaleString("en-US", {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true,
  });
}

/**
 * Launch + session lifecycle for one instance at a time.
 * Shared by the bottom bar, the home hero and the instances page.
 */
export function useLaunchGame() {
  const { toast, updateInstance, account, gameDir } = useStore();
  const [launchingId, setLaunchingId] = useState<number | null>(null);
  const [progress, setProgress] = useState<LaunchProgress | null>(null);
  const cancelledRef = useRef(false);

  useEffect(() => {
    if (!isTauriRuntime()) return;

    let unlisten: (() => void) | null = null;
    let disposed = false;

    void (async () => {
      try {
        const { listen } = await import("@tauri-apps/api/event");
        unlisten = await listen<LaunchProgress>("launch-progress", (event) => {
          if (!disposed) setProgress(event.payload);
        });
      } catch (err) {
        console.error("Failed to listen to launch progress:", err);
      }
    })();

    return () => {
      disposed = true;
      if (unlisten) void unlisten();
    };
  }, []);

  const cancel = useCallback(async () => {
    cancelledRef.current = true;
    setLaunchingId(null);
    setProgress(null);
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("cancel_launch");
      toast("Launch cancelled", "info");
    } catch (err) {
      console.error("Failed to cancel launch:", err);
    }
  }, [toast]);

  const launch = useCallback(async (inst: Instance) => {
    try {
      cancelledRef.current = false;
      setLaunchingId(inst.id);
      setProgress({ stage: "starting", progress: 0, message: "Starting" });
      toast(`Launching ${inst.name}`, "info");

      const { invoke } = await import("@tauri-apps/api/core");

      await invoke("reset_launch_cancel");
      if (cancelledRef.current) return;

      await invoke("start_play_session", { instanceId: inst.id.toString() });

      const result = await invoke("launch_game", {
        instanceId: inst.id.toString(),
        instanceName: inst.name,
        version: inst.version,
        loader: inst.loader,
        ram: inst.ram,
        javaPath: inst.javaPath || null,
        jvmArgs: inst.jvmArgs || null,
        resW: inst.resW,
        resH: inst.resH,
        fullscreen: inst.fullscreen || false,
        buildPath: inst.buildPath || gameDir || null,
        username: account?.username || null,
        uuid: account?.uuid || null,
        accessToken: account?.accessToken || null,
        accountType: account?.type || null,
      });

      updateInstance(inst.id, { lastPlayed: timeLabel(new Date()), isPlaying: true });
      toast(result as string, "success");
      setProgress(null);
      setLaunchingId(null);

      const monitor = window.setInterval(async () => {
        try {
          const running = await invoke("check_process_status", {
            instanceId: inst.id.toString(),
          }) as boolean;
          if (running) return;

          window.clearInterval(monitor);
          const played = await invoke("end_play_session", {
            instanceId: inst.id.toString(),
          }) as number;

          if (played > 0) {
            updateInstance(inst.id, {
              playTime: (inst.playTime || 0) + played,
              lastPlayed: timeLabel(new Date()),
              isPlaying: false,
            });
            toast(`Played ${played} minutes`, "info");
          } else {
            updateInstance(inst.id, { lastPlayed: timeLabel(new Date()), isPlaying: false });
          }
        } catch (err) {
          console.error("Error monitoring process:", err);
          window.clearInterval(monitor);
        }
      }, MONITOR_INTERVAL);

      window.setTimeout(() => {
        window.clearInterval(monitor);
        invoke("end_play_session", { instanceId: inst.id.toString() })
          .then((played) => {
            if (typeof played === "number" && played > 0) {
              updateInstance(inst.id, {
                playTime: (inst.playTime || 0) + played,
                lastPlayed: timeLabel(new Date()),
                isPlaying: false,
              });
            }
          })
          .catch(console.error);
      }, MAX_SESSION);
    } catch (err) {
      console.error("Failed to launch game:", err);
      toast(`Failed to launch: ${err}`, "error");
      setProgress(null);
      setLaunchingId(null);
    }
  }, [account, gameDir, toast, updateInstance]);

  return {
    launch,
    cancel,
    progress,
    launchingId,
    isLaunching: launchingId !== null,
  };
}

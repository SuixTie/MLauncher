// System RAM awareness for the memory selectors.
// The slider/presets max depends on the physically installed RAM instead of a
// hardcoded 16 GB: the game can use everything except a 2 GB reserve for the OS.

let cachedTotalMb: number | null = null;

/**
 * Total physical memory in MB. Returns 0 when it cannot be determined
 * (e.g. outside the Tauri runtime) — callers then fall back to the old 16 GB cap.
 */
export async function getSystemMemoryMb(): Promise<number> {
  if (cachedTotalMb !== null) return cachedTotalMb;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const bytes = await invoke<number>('get_system_memory');
    if (typeof bytes === 'number' && bytes > 0) {
      cachedTotalMb = Math.floor(bytes / (1024 * 1024));
    }
  } catch (err) {
    console.warn('Failed to query system memory:', err);
  }
  return cachedTotalMb ?? 0;
}

/**
 * Highest value the memory slider allows: the full physically installed RAM,
 * rounded down to the 512 MB step. Falls back to 16 GB when RAM is unknown.
 */
export function maxAllocatableRamMb(totalMb: number): number {
  if (!totalMb || totalMb <= 0) return 16384;
  return Math.max(2048, Math.floor(totalMb / 512) * 512);
}

const RAM_LADDER_GB = [2, 4, 6, 12, 16, 24, 32, 48, 64, 96, 128];
const RAM_HINTS: Record<number, string> = {
  2: 'Vanilla', 4: 'Light', 6: 'Medium', 12: 'Very Heavy',
  16: 'High', 24: 'Extreme', 32: 'Extreme', 48: 'Extreme', 64: 'Extreme',
};

/**
 * Preset tiles for the memory selector: the five highest rungs of the standard
 * ladder that fit the system RAM. For a 32 GB machine that is 6/12/16/24/32.
 * For small systems a full-RAM tile is appended when it is missing.
 */
export function ramPresetsMb(maxRamMb: number): { gb: number; label: string; hint: string }[] {
  const maxGb = Math.floor(maxRamMb / 1024);
  const fitting = RAM_LADDER_GB.filter((gb) => gb * 1024 <= maxRamMb);
  if (Number.isInteger(maxGb) && maxGb >= 2 && !fitting.includes(maxGb)) {
    fitting.push(maxGb);
    fitting.sort((a, b) => a - b);
  }
  const chosen = fitting.slice(-5);

  return chosen.map((gb) => ({
    gb,
    label: `${gb} GB`,
    hint: RAM_HINTS[gb] ?? '',
  }));
}

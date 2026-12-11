import { invoke } from '@tauri-apps/api/core';
import { findCompatibleVersion, stripMcVersionSuffix, isVersionNewer } from './modSearch';
import { MrItem } from '../store';

const CDN_API = "https://api.modrinth.com/v2";

interface InstalledMod {
  id: string;
  name: string;
  ver?: string;
  filename?: string;
  iconUrl?: string;
  type?: string;
}

export interface ModUpdate extends MrItem {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
}

/**
 * Проверяет установленные моды на наличие обновлений,
 * возвращает массив объектов, совместимых с MrItem для рендера.
 */
export async function checkModUpdates(
  installedMods: InstalledMod[],
  loader?: string,
  minecraftVersion?: string,
  modType: string = 'mod'
): Promise<ModUpdate[]> {
  const realMods = installedMods.filter(m => !m.id.startsWith('file_') && (!m.type || m.type === modType));

  // Если нет реальных модов для проверки — возвращаем пустой массив
  if (realMods.length === 0) return [];
  
  const results = await Promise.allSettled(
    realMods.map(async (mod): Promise<ModUpdate | null> => {
      if (!mod.ver) return null; // Нет версии — не можем сравнить

      try {
        const fullUrl = `${CDN_API}/project/${mod.id}/version`;
        const jsonStr = await invoke<string>('fetch_modrinth_api', { url: fullUrl });
        const versions = JSON.parse(jsonStr) as any[];

        if (!versions || versions.length === 0) return null;

        // Ищем последнюю совместимую версию
        const compatibleVersion = findCompatibleVersion(versions, loader, minecraftVersion, modType);
        if (!compatibleVersion) return null;

        const latestVersionNumber = compatibleVersion.version_number;
        // Compare stripped versions so "0.8.12" isn't flagged against "0.8.12+mc1.21.1",
        // and never offer a "downgrade" to an older compatible version.
        const hasUpdate =
          isVersionNewer(stripMcVersionSuffix(mod.ver), stripMcVersionSuffix(latestVersionNumber));

        if (!hasUpdate) return null; // Нет обновления

        // Формируем MrItem-совместимый объект для отображения как карточка
        return {
          id: mod.id,
          name: mod.name,
          desc: compatibleVersion.changelog || `Update available: ${mod.ver} → ${latestVersionNumber}`,
          iconUrl: mod.iconUrl || '',
          loaders: compatibleVersion.loaders || [],
          ver: latestVersionNumber,
          dl: '',
          r: '',
          type: modType,
          currentVersion: mod.ver,
          latestVersion: latestVersionNumber,
          hasUpdate: true,
          // Создаём дату из changelog
          date_published: compatibleVersion.date_published || new Date().toISOString(),
        } as unknown as ModUpdate;
      } catch (err) {
        console.error(`❌ Failed to check updates for ${mod.name}:`, err);
        return null;
      }
    })
  );

  return results
    .filter((r): r is PromiseFulfilledResult<ModUpdate | null> => r.status === 'fulfilled')
    .map(r => r.value)
    .filter((v): v is ModUpdate => v !== null && v.hasUpdate);
}
import { useEffect, useRef, useCallback } from 'react';
import { useStore } from '../store';
import { fetchModrinthAPI } from '../utils/modrinthProxy';

function extractVersionFromFilename(filename: string): string {
  const s = filename.replace(/\.(jar|zip)$/i, '');

  // Collect all x.y.z candidates with their positions, then pick the best one.
  // Strategy: prefer the LAST occurrence that is NOT a plain MC version (1.x.y)
  // because mod version numbers typically come after the MC version in the filename.
  // e.g. "MouseTweaks-neoforge-mc1.21-2.26.1" → 2.26.1
  //      "sodium-fabric-0.6.13+mc1.21.4"       → 0.6.13
  //      "createbigcannons-5.11.2-mc.1.21.1"   → 5.11.2

  const allMatches: Array<{ ver: string; index: number; isMcVer: boolean }> = [];
  const re = /[\s\-_+]v?(\d+\.\d+(?:\.\d+)?(?:\.\d+)?)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) {
    const ver = m[1];
    // Heuristic: if the token before this version is "mc" or "minecraft", it's an MC version
    const prefix = s.slice(0, m.index).toLowerCase();
    const isMcVer = /(?:mc|minecraft)$/.test(prefix.replace(/[\s\-_+]$/, ''));
    allMatches.push({ ver, index: m.index, isMcVer });
  }

  if (allMatches.length === 0) return '';

  // Prefer non-MC versions; among those pick the last one (mod ver usually trails MC ver)
  const nonMc = allMatches.filter(x => !x.isMcVer);
  if (nonMc.length > 0) return nonMc[nonMc.length - 1].ver;

  // All matches look like MC versions — return the last one as best guess
  return allMatches[allMatches.length - 1].ver;
}

function detectLoader(filename: string, fallback?: string): string {
  const f = filename.toLowerCase();
  if (f.includes('neoforge')) return 'neoforge';
  if (f.includes('fabric')) return 'fabric';
  if (f.includes('forge')) return 'forge';
  if (f.includes('quilt')) return 'quilt';
  return fallback || 'unknown';
}

function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as Window & { __TAURI__?: unknown; __TAURI_INTERNALS__?: unknown };
  return Boolean(w.__TAURI__ || w.__TAURI_INTERNALS__);
}

/**
 * Batch lookup: отправляет все SHA1 хеши одним запросом к Modrinth.
 * Возвращает map hash → project info.
 * Использует Rust-прокси для GET запросов; POST (version_files) пробует напрямую
 * и при ошибке возвращает пустой результат — тогда sync переходит к поиску по имени.
 */
async function batchHashLookup(
  hashes: string[]
): Promise<Map<string, { id: string; name: string; iconUrl?: string; desc?: string; loaders?: string[]; ver?: string; dl?: string; r?: string }>> {
  const result = new Map();
  if (hashes.length === 0) return result;

  try {
    // POST запрос к version_files — пробуем напрямую (может не работать из WebView)
    const resp = await fetch('https://api.modrinth.com/v2/version_files', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hashes, algorithm: 'sha1' }),
    });

    if (!resp.ok) {
      console.warn('[BatchHash] POST version_files failed with status:', resp.status);
      return result;
    }

    const data: Record<string, any> = await resp.json();
    if (!data || Object.keys(data).length === 0) return result;

    // Собираем уникальные project_id
    const projectIds = [...new Set(Object.values(data).map((v: any) => v.project_id as string))];
    if (projectIds.length === 0) return result;

    // Batch fetch проектов через Rust-прокси (надежный GET).
    // Разбиваем на чанки по 20 ID чтобы избежать TLS handshake failures
    // на слишком длинных URL (90+ ID в одном запросе → "unexpected EOF during handshake").
    const { invoke: tauriInvoke } = await import('@tauri-apps/api/core');
    const CHUNK_SIZE = 20;
    const projectMap = new Map<string, any>();
    for (let i = 0; i < projectIds.length; i += CHUNK_SIZE) {
      const chunk = projectIds.slice(i, i + CHUNK_SIZE);
      const idsParam = encodeURIComponent(JSON.stringify(chunk));
      try {
        const projectJsonStr = await tauriInvoke<string>('fetch_modrinth_api', {
          url: `https://api.modrinth.com/v2/projects?ids=${idsParam}`,
        });
        const projects: any[] = JSON.parse(projectJsonStr);
        for (const p of projects) {
          projectMap.set(p.id, p);
        }
      } catch (err) {
        console.warn(`[BatchHash] Failed to fetch project chunk ${i / CHUNK_SIZE}:`, err);
        // Continue with partial results
      }
    }

    for (const [hash, versionData] of Object.entries(data)) {
      const project = projectMap.get((versionData as any).project_id);
      if (!project) continue;

      const dl = project.downloads ?? 0;
      const follows = project.followers ?? 0;

      result.set(hash, {
        id: project.id,
        name: project.title,
        desc: project.description || '',
        iconUrl: project.icon_url,
        loaders: project.loaders || [],
        ver: project.latest_version || '',
        dl: dl >= 1_000_000 ? (dl / 1_000_000).toFixed(1) + 'M' : dl >= 1000 ? (dl / 1000).toFixed(0) + 'k' : String(dl),
        r: follows >= 1000 ? (follows / 1000).toFixed(1) + 'k' : String(follows),
      });
    }
  } catch (err) {
    console.error('[BatchHash] Failed:', err);
  }

  return result;
}

export function useModSync() {
  const { instances, selectedInstId, updateInstance, gameDir, currentPage } = useStore();
  const selInst = instances.find((i) => i.id === selectedInstId);
  const lastSyncRef = useRef<string | null>(null);
  const syncInProgressRef = useRef(false);

  // Функция для ручной очистки дубликатов
  const cleanupDuplicates = useCallback(async () => {
    if (!selInst) {
      console.error('❌ No instance selected');
      return;
    }

    console.log('🧹 [Cleanup] Starting duplicate cleanup...');
    
    const modsToRemove: string[] = [];
    const modTypes = ['mod', 'resourcepack', 'shader'] as const;
    
    for (const modType of modTypes) {
      const filenameToMods = new Map<string, any[]>();
      
      // Группируем моды по filename
      for (const mod of selInst.installedMods.filter(m => (m.type || 'mod') === modType && m.filename)) {
        if (!filenameToMods.has(mod.filename)) {
          filenameToMods.set(mod.filename, []);
        }
        filenameToMods.get(mod.filename)!.push(mod);
      }
      
      // Для каждого файла с дубликатами, оставляем только лучший вариант
      for (const [filename, mods] of filenameToMods.entries()) {
        if (mods.length > 1) {
          console.log(`🔍 [Cleanup] Found ${mods.length} duplicates for ${filename}:`, mods.map(m => ({ id: m.id, name: m.name, hasIcon: !!m.iconUrl })));
          
          // Сортируем: Modrinth ID с иконкой > Modrinth ID без иконки > file_ ID
          mods.sort((a, b) => {
            const aScore = (!a.id.startsWith('file_') && a.iconUrl) ? 3 :
                          (!a.id.startsWith('file_')) ? 2 :
                          (a.id.startsWith('file_')) ? 1 : 0;
            const bScore = (!b.id.startsWith('file_') && b.iconUrl) ? 3 :
                          (!b.id.startsWith('file_')) ? 2 :
                          (b.id.startsWith('file_')) ? 1 : 0;
            return bScore - aScore;
          });
          
          console.log(`✅ [Cleanup] Keeping: ${mods[0].id} (${mods[0].name})`);
          
          // Удаляем все кроме первого (лучшего)
          for (let i = 1; i < mods.length; i++) {
            console.log(`🗑️ [Cleanup] Removing: ${mods[i].id} (${mods[i].name})`);
            modsToRemove.push(mods[i].id);
          }
        }
      }
    }
    
    if (modsToRemove.length > 0) {
      const updatedMods = selInst.installedMods.filter(m => !modsToRemove.includes(m.id));
      updateInstance(selInst.id, { installedMods: updatedMods });
      console.log(`✅ [Cleanup] Removed ${modsToRemove.length} duplicates`);
      return { removed: modsToRemove.length, success: true };
    } else {
      console.log('✅ [Cleanup] No duplicates found');
      return { removed: 0, success: true };
    }
  }, [selInst, updateInstance]);

  // Экспортируем функцию в window для доступа из консоли
  useEffect(() => {
    (window as any).cleanupModDuplicates = cleanupDuplicates;
    return () => {
      delete (window as any).cleanupModDuplicates;
    };
  }, [cleanupDuplicates]);

  useEffect(() => {
    if (!selInst || syncInProgressRef.current) return;
    if (!isTauriRuntime()) return;

    const stableKey = `${selInst.id}_${selInst.installedMods.length}_stable`;
    if (currentPage !== 'instance-edit' && lastSyncRef.current === stableKey) return;

    async function syncInstalledMods() {
      if (syncInProgressRef.current) return;
      syncInProgressRef.current = true;

      const { invoke } = await import('@tauri-apps/api/core');

      try {
        console.log('🔄 [Sync] Starting for:', selInst.name);
        await new Promise(r => setTimeout(r, 200));

        const modTypes = ['mod', 'resourcepack', 'shader'] as const;
        const allFilesToAdd: any[] = [];
        const modsToRemove: string[] = [];

        for (const modType of modTypes) {
          const filesInFolder: string[] = await invoke('scan_mods_folder', {
            instanceId: selInst.id.toString(),
            instanceName: selInst.name,
            modType,
            buildPath: selInst.buildPath || gameDir || null,
          });

          console.log(`📁 [Sync] ${modType}: ${filesInFolder.length} files`);

          // Очистка существующих дубликатов по filename
          const filenameToMods = new Map<string, any[]>();
          for (const mod of selInst.installedMods.filter(m => (m.type || 'mod') === modType && m.filename)) {
            if (!filenameToMods.has(mod.filename)) {
              filenameToMods.set(mod.filename, []);
            }
            filenameToMods.get(mod.filename)!.push(mod);
          }
          
          // Для каждого файла с дубликатами, оставляем только лучший вариант
          for (const [filename, mods] of filenameToMods.entries()) {
            if (mods.length > 1) {
              console.log(`🔍 [Sync] Found ${mods.length} duplicates for ${filename}`);
              
              // Сортируем: Modrinth ID с иконкой > Modrinth ID без иконки > file_ ID > unknown
              mods.sort((a, b) => {
                const aScore = (!a.id.startsWith('file_') && a.iconUrl) ? 3 :
                              (!a.id.startsWith('file_')) ? 2 :
                              (a.id.startsWith('file_')) ? 1 : 0;
                const bScore = (!b.id.startsWith('file_') && b.iconUrl) ? 3 :
                              (!b.id.startsWith('file_')) ? 2 :
                              (b.id.startsWith('file_')) ? 1 : 0;
                return bScore - aScore;
              });
              
              // Удаляем все кроме первого (лучшего)
              for (let i = 1; i < mods.length; i++) {
                if (!modsToRemove.includes(mods[i].id)) {
                  console.log(`🗑️ [Sync] Removing duplicate: ${mods[i].id} (keeping ${mods[0].id})`);
                  modsToRemove.push(mods[i].id);
                }
              }
            }
          }

          // Удаляем из store моды чьи файлы исчезли
          for (const mod of selInst.installedMods.filter(m => (m.type || 'mod') === modType)) {
            if (!mod.filename || filesInFolder.includes(mod.filename)) continue;

            const token = mod.filename
              .replace(/\.(jar|zip)$/i, '')
              .replace(/[\s\-_]\d+[\d.]*/g, '')
              .replace(/[\s\-_](neoforge|fabric|forge|quilt)/gi, '')
              .toLowerCase().replace(/[^a-z0-9]/g, '');

            const hasSimilar = filesInFolder.some(f => {
              const ft = f.replace(/\.(jar|zip)$/i, '')
                .replace(/[\s\-_]\d+[\d.]*/g, '')
                .replace(/[\s\-_](neoforge|fabric|forge|quilt)/gi, '')
                .toLowerCase().replace(/[^a-z0-9]/g, '');
              return token.length >= 4 && ft.includes(token);
            });

            if (!hasSimilar) {
              console.log(`⚠️ [Sync] Removing missing: ${mod.filename}`);
              modsToRemove.push(mod.id);
            }
          }

          // Находим файлы не отслеживаемые в store
          const installedFilenames = new Set(
            selInst.installedMods
              .filter(m => (m.type || 'mod') === modType)
              .map(m => m.filename).filter(Boolean)
          );
          const installedById = new Map(
            selInst.installedMods
              .filter(m => (m.type || 'mod') === modType)
              .map(m => [m.id, m])
          );

          const untrackedFiles = filesInFolder.filter(f => !installedFilenames.has(f));

          // Моды которые уже отслеживаются, но не имеют данных с Modrinth (unknown/no icon).
          // Включаем file_ моды (сохранённые как fallback) — они тоже должны быть повторно найдены.
          const staleMods = selInst.installedMods.filter(m =>
            (m.type || 'mod') === modType &&
            m.filename &&
            filesInFolder.includes(m.filename) &&
            (m.loader === 'unknown' || !m.iconUrl || m.id.startsWith('file_'))
          );
          const staleFiles = staleMods.map(m => m.filename!);

          const filesToProcess = [...new Set([...untrackedFiles, ...staleFiles])];
          if (filesToProcess.length === 0) continue;

          if (untrackedFiles.length > 0)
            console.log(`📦 [Sync] ${untrackedFiles.length} untracked ${modType} files`);
          if (staleFiles.length > 0)
            console.log(`🔁 [Sync] ${staleFiles.length} stale ${modType} mods (no icon/unknown loader)`);

          // ── Batch hash lookup ──────────────────────────────────────────────
          let hashMap: Map<string, string> = new Map(); // filename → sha1
          try {
            const hashes: Record<string, string> = await invoke('hash_all_mod_files', {
              instanceId: selInst.id.toString(),
              instanceName: selInst.name,
              modType,
              buildPath: selInst.buildPath || gameDir || null,
            });
            hashMap = new Map(Object.entries(hashes));
            console.log(`🔑 [Sync] Got ${hashMap.size} hashes`);
          } catch (e) {
            console.warn('[Sync] hash_all_mod_files not available yet:', e);
          }

          // Собираем хеши для всех файлов к обработке (untracked + stale)
          const untrackedHashes = filesToProcess
            .map(f => hashMap.get(f))
            .filter((h): h is string => !!h);

          // Один batch запрос к Modrinth для всех хешей
          const hashToProject = await batchHashLookup(untrackedHashes);

          // Строим обратный map: hash → filename
          const hashToFilename = new Map<string, string>();
          for (const f of untrackedFiles) {
            const h = hashMap.get(f);
            if (h) hashToFilename.set(h, f);
          }

          for (const filename of filesToProcess) {
            const hash = hashMap.get(filename);
            const matchedItem = hash ? hashToProject.get(hash) : undefined;
            const isStale = staleFiles.includes(filename);

            if (matchedItem) {
              console.log(`✅ [Sync] Hash matched: ${filename} → ${matchedItem.name}`);

              // Удаляем все старые записи для этого файла (file_* и unknown моды)
              const oldFileId = `file_${modType}_${filename}`;
              if (!modsToRemove.includes(oldFileId) && installedById.has(oldFileId)) {
                console.log(`🗑️ [Sync] Removing old file_ entry: ${oldFileId}`);
                modsToRemove.push(oldFileId);
              }
              
              // Также удаляем любые моды с таким же filename но другим ID
              for (const [existingId, existingMod] of installedById.entries()) {
                if (existingMod.filename === filename && existingId !== matchedItem.id && !modsToRemove.includes(existingId)) {
                  console.log(`🗑️ [Sync] Removing duplicate with same filename: ${existingId}`);
                  modsToRemove.push(existingId);
                }
              }

              // Если уже отслеживается под этим Modrinth ID — обновляем
              if (installedById.has(matchedItem.id)) {
                const existing = installedById.get(matchedItem.id)!;
                // Обновляем stale мод данными с Modrinth
                if (isStale || existing.filename !== filename) {
                  const ri = modsToRemove.indexOf(existing.id);
                  if (ri !== -1) modsToRemove.splice(ri, 1);
                  allFilesToAdd.push({
                    ...existing,
                    filename,
                    name: matchedItem.name,
                    iconUrl: matchedItem.iconUrl || existing.iconUrl,
                    loader: matchedItem.loaders?.[0] || existing.loader,
                    desc: matchedItem.desc || existing.desc,
                  });
                  modsToRemove.push(existing.id);
                }
                continue;
              }

              allFilesToAdd.push({
                id: matchedItem.id,
                name: matchedItem.name,
                loader: matchedItem.loaders?.[0] || detectLoader(filename, selInst.loader),
                iconUrl: matchedItem.iconUrl,
                desc: matchedItem.desc,
                ver: extractVersionFromFilename(filename) || matchedItem.ver || '',
                filename,
                type: modType,
              });
            } else if (!isStale) {
              // Hash не найден — пробуем поиск по имени файла на Modrinth
              console.log(`⚠️ [Sync] No hash match for: ${filename}, trying name search…`);
              const { searchModByFilename } = await import('../utils/modSearch');
              const nameMatch = await searchModByFilename(filename, modType === 'mod' ? 'mod' : modType);
              const extractedVer = extractVersionFromFilename(filename);

              if (nameMatch) {
                console.log(`✅ [Sync] Name search matched: ${filename} → ${nameMatch.name}`);
                
                // Удаляем все старые записи для этого файла
                const oldFileId = `file_${modType}_${filename}`;
                if (!modsToRemove.includes(oldFileId) && installedById.has(oldFileId)) {
                  console.log(`🗑️ [Sync] Removing old file_ entry: ${oldFileId}`);
                  modsToRemove.push(oldFileId);
                }
                
                // Также удаляем любые моды с таким же filename но другим ID
                for (const [existingId, existingMod] of installedById.entries()) {
                  if (existingMod.filename === filename && existingId !== nameMatch.id && !modsToRemove.includes(existingId)) {
                    console.log(`🗑️ [Sync] Removing duplicate with same filename: ${existingId}`);
                    modsToRemove.push(existingId);
                  }
                }
                
                // Если уже отслеживается под этим Modrinth ID — не дублируем
                if (installedById.has(nameMatch.id)) {
                  const existing = installedById.get(nameMatch.id)!;
                  if (existing.filename !== filename) {
                    modsToRemove.push(existing.id);
                    allFilesToAdd.push({ ...existing, filename, ver: extractedVer || existing.ver });
                  }
                } else {
                  allFilesToAdd.push({
                    id: nameMatch.id,
                    name: nameMatch.name,
                    loader: detectLoader(filename, selInst.loader) || nameMatch.loaders?.[0] || selInst.loader || 'unknown',
                    iconUrl: nameMatch.iconUrl,
                    desc: nameMatch.desc,
                    ver: extractedVer || nameMatch.ver || '',
                    filename,
                    type: modType,
                  });
                }
              } else {
                // Ничего не найдено — базовая запись
                console.log(`⚠️ [Sync] No match found for: ${filename}`);
                allFilesToAdd.push({
                  id: `file_${modType}_${filename}`,
                  name: filename.replace(/\.(jar|zip)$/, '').replace(/[\s\-_]+/g, ' ').trim(),
                  loader: detectLoader(filename, selInst.loader),
                  filename,
                  type: modType,
                  desc: 'Manually added file',
                  ver: extractedVer,
                });
              }
            }
          }
        }

        if (modsToRemove.length > 0 || allFilesToAdd.length > 0) {
          let updatedMods = selInst.installedMods
            .filter(m => !modsToRemove.includes(m.id))
            .concat(allFilesToAdd);

          // Дедупликация по ID и filename
          const seen = new Map<string, any>();
          const seenFilenames = new Map<string, any>();
          updatedMods = updatedMods.filter(mod => {
            const key = `${mod.id}_${mod.type || 'mod'}`;
            
            // Если мод с таким ID уже есть, пропускаем
            if (seen.has(key)) return false;
            
            // Если файл с таким именем уже есть, выбираем лучший вариант
            if (mod.filename && seenFilenames.has(mod.filename)) {
              const existing = seenFilenames.get(mod.filename);
              
              // Приоритет: Modrinth ID > file_ ID
              // Если текущий мод имеет Modrinth ID, а существующий file_, заменяем
              if (!mod.id.startsWith('file_') && existing.id.startsWith('file_')) {
                seenFilenames.set(mod.filename, mod);
                seen.set(key, mod);
                // Удаляем старую запись
                const existingKey = `${existing.id}_${existing.type || 'mod'}`;
                seen.delete(existingKey);
                return true;
              }
              
              // Если оба имеют Modrinth ID или оба file_, оставляем первый
              return false;
            }
            
            seen.set(key, mod);
            if (mod.filename) {
              seenFilenames.set(mod.filename, mod);
            }
            return true;
          });

          updateInstance(selInst.id, { installedMods: updatedMods });
          console.log(`✅ [Sync] Done: -${modsToRemove.length} +${allFilesToAdd.length}`);
        } else {
          console.log('✅ [Sync] No changes');
        }

        lastSyncRef.current = stableKey;
      } catch (err) {
        console.error('❌ [Sync] Failed:', err);
      } finally {
        syncInProgressRef.current = false;
      }
    }

    const t = setTimeout(syncInstalledMods, 1000);
    return () => clearTimeout(t);
  }, [selInst?.id, selInst?.installedMods.length, gameDir, updateInstance, currentPage]);
}

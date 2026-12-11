# Исправление удаления модов в Instance Edit

## Проблема

При удалении модов через настройки инстанса (Instance Edit Page) JAR файлы не удалялись с диска, хотя мод удалялся из списка в интерфейсе. При этом удаление модов из других мест (ModsPage, BrowsePages, ModDetailPage) работало корректно и удаляло файлы.

## Причина

Функция `removeMod` в `InstanceEditPage.tsx` только удаляла мод из списка `installedMods`, но не вызывала Tauri команду `delete_mod` для физического удаления файла с диска.

### Код до исправления:

```typescript
function removeMod(modId: string) {
  const modType = tab === "rp" ? "resourcepack" : tab === "shaders" ? "shader" : "mod";
  updateInstance(inst!.id, { 
    installedMods: inst!.installedMods.filter((m) => {
      if (m.id === modId) {
        const mType = m.type || "mod";
        if (modType === "shader") {
          return mType !== "shader" && mType !== "shaderpack";
        }
        return mType !== modType;
      }
      return true;
    })
  });
  toast("Removed", "info");
}
```

## Решение

Обновлена функция `removeMod` для:
1. Поиска мода с нужным ID и типом
2. Вызова `delete_mod` для удаления файла с диска (если есть filename)
3. Удаления мода из списка `installedMods`
4. Обработки ошибок при удалении файла

### Код после исправления:

```typescript
async function removeMod(modId: string) {
  const modType = tab === "rp" ? "resourcepack" : tab === "shaders" ? "shader" : "mod";
  
  // Находим мод для удаления
  const modToRemove = inst!.installedMods.find((m) => {
    if (m.id === modId) {
      const mType = m.type || "mod";
      if (modType === "shader") {
        return mType === "shader" || mType === "shaderpack";
      }
      return mType === modType;
    }
    return false;
  });
  
  if (!modToRemove) {
    console.warn('⚠️ Mod not found for removal:', modId);
    return;
  }
  
  // Если есть filename, удаляем файл
  if (modToRemove.filename) {
    try {
      console.log('🗑️ [InstanceEdit] Deleting file:', modToRemove.filename);
      const { invoke } = await import('@tauri-apps/api/core');
      const result = await invoke('delete_mod', {
        instanceId: inst!.id.toString(),
        instanceName: inst!.name,
        modType: modType,
        filename: modToRemove.filename,
        buildPath: inst!.buildPath || gameDir || null
      });
      console.log('✅ [InstanceEdit] File deleted:', result);
      toast(`File deleted: ${modToRemove.name}`, "success");
    } catch (err) {
      console.error('❌ [InstanceEdit] Failed to delete file:', err);
      toast(`Failed to delete file: ${err}`, "warn");
      // Продолжаем удаление из списка даже если файл не удалился
    }
  } else {
    console.warn('⚠️ [InstanceEdit] No filename for mod:', modToRemove.name);
  }
  
  // Удаляем из списка
  updateInstance(inst!.id, { 
    installedMods: inst!.installedMods.filter((m) => {
      if (m.id === modId) {
        const mType = m.type || "mod";
        if (modType === "shader") {
          return mType !== "shader" && mType !== "shaderpack";
        }
        return mType !== modType;
      }
      return true;
    })
  });
  
  if (!modToRemove.filename) {
    toast("Removed from list", "info");
  }
}
```

## Изменения в вызове

Обновлен обработчик onClick для кнопки удаления:

```typescript
// До:
onClick={(e) => {
  e.stopPropagation();
  removeMod(mod.id);
}}

// После:
onClick={async (e) => {
  e.stopPropagation();
  await removeMod(mod.id);
}}
```

## Логирование

Добавлено логирование с префиксом `[InstanceEdit]` для отладки:

```
🗑️ [InstanceEdit] Deleting file: sodium-fabric-0.6.13+mc1.21.4.jar
✅ [InstanceEdit] File deleted: /path/to/file
```

## Обработка ошибок

- Если файл не удается удалить, показывается предупреждение, но мод все равно удаляется из списка
- Если у мода нет filename, показывается сообщение "Removed from list"
- Все ошибки логируются в консоль для отладки

## Тестирование

Для проверки исправления:

1. Откройте Instance Edit (настройки инстанса)
2. Перейдите на вкладку Mods/Resource Packs/Shaders
3. Нажмите кнопку удаления (корзина) на любом моде
4. Проверьте, что:
   - Файл удален с диска
   - Мод удален из списка в UI
   - Показано уведомление об успешном удалении

## Связанные файлы

- `mlauncher-tauri/src/components/InstanceEditPage.tsx` - исправлена функция `removeMod`

## Совместимость

Исправление работает для всех типов файлов:
- Моды (mod)
- Ресурспаки (resourcepack)
- Шейдеры (shader/shaderpack)

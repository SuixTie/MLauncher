# Исправление определения ресурспаков и шейдеров

## Проблема

Ресурспаки и шейдеры (например, "+1.21.3 Fresh Moves v3.1.1 (With Animated Eyes)") не распознавались через Modrinth API и отображались как "unknown" с базовым именем файла.

## Причина

В глобальной синхронизации (`useModSync.ts`) для ресурспаков и шейдеров не выполнялся поиск через Modrinth API. Вместо этого сразу создавалась базовая запись с `loader: 'unknown'`.

### Код до исправления:

```typescript
// Для модов пытаемся найти через API
if (modType === 'mod') {
  const matchedItem = await searchModByFilename(filename, 'mod');
  // ... обработка результата
} else {
  // Для ресурспаков и шейдеров просто добавляем базовую запись
  allFilesToAdd.push({
    id: `file_${modType}_${filename}`,
    name: filename.replace(/\.(jar|zip)$/, '').replace(/[-_]/g, ' '),
    loader: 'unknown',
    filename: filename,
    type: modType,
    desc: 'Manually added file'
  });
}
```

## Решение

Обновлена логика синхронизации для поиска **всех типов файлов** через Modrinth API:

### Код после исправления:

```typescript
// Пытаемся найти через API для всех типов файлов
const matchedItem = await searchModByFilename(filename, modType);

if (matchedItem) {
  console.log(`✅ [Global Sync] Matched ${modType}: ${matchedItem.name}`);
  
  const extractedVersion = extractVersionFromFilename(filename);
  const finalVersion = extractedVersion || matchedItem.ver || '';
  
  let detectedLoader = 'unknown';
  if (matchedItem.loaders && matchedItem.loaders.length > 0) {
    detectedLoader = matchedItem.loaders[0];
  }
  
  // Для модов пытаемся определить loader из имени файла
  if (modType === 'mod' && detectedLoader === 'unknown') {
    // ... логика определения loader
  }
  
  allFilesToAdd.push({
    id: matchedItem.id,
    name: matchedItem.name,
    loader: detectedLoader,
    iconUrl: matchedItem.iconUrl,
    desc: matchedItem.desc,
    ver: finalVersion,
    filename: filename,
    type: modType
  });
} else {
  // Не найдено через API - создаем базовую запись
  console.log(`⚠️ [Global Sync] No match found for ${modType}: ${filename}`);
  // ... создание базовой записи
}
```

## Что изменилось

1. **Единая логика поиска** - теперь `searchModByFilename` вызывается для всех типов файлов (mod, resourcepack, shader)

2. **Правильный тип проекта** - параметр `modType` передается в `searchModByFilename`, который использует его для поиска в Modrinth:
   - `'mod'` → ищет моды
   - `'resourcepack'` → ищет ресурспаки
   - `'shader'` → ищет шейдеры

3. **Улучшенное логирование** - добавлены сообщения о типе найденного файла:
   ```
   ✅ [Global Sync] Matched resourcepack: Fresh Moves
   ✅ [Global Sync] Matched shader: BSL Shaders
   ```

4. **Извлечение версии** - для всех типов файлов извлекается версия из имени файла

5. **Fallback для неопознанных файлов** - если файл не найден через API, создается базовая запись с извлеченной версией

## Функция searchModByFilename

Функция уже поддерживала параметр `projectType`:

```typescript
export async function searchModByFilename(
  filename: string, 
  projectType: string = 'mod'
): Promise<any | null>
```

Она использует Modrinth API с фильтром по типу проекта:

```typescript
const response = await fetch(
  `https://api.modrinth.com/v2/search?query=${encodeURIComponent(searchName)}&limit=10&facets=[["project_type:${projectType}"]]`
);
```

## Примеры работы

### До исправления:
```
📦 [Global Sync] Adding untracked file: +1.21.3 Fresh Moves v3.1.1 (With Animated Eyes).zip
⚠️ File added as: "+ 1 21 3 Fresh Moves v3 1 1 (With Animated Eyes)"
Loader: unknown
Type: resourcepack
```

### После исправления:
```
📦 [Global Sync] Adding untracked file: +1.21.3 Fresh Moves v3.1.1 (With Animated Eyes).zip
🔍 Searching for mod by filename: +1.21.3 Fresh Moves v3.1.1 (With Animated Eyes).zip
✅ [Global Sync] Matched resourcepack: Fresh Moves
Name: Fresh Moves
Version: 3.1.1
Loader: fabric (или другой, если указан в Modrinth)
Type: resourcepack
Icon: [иконка с Modrinth]
Description: [описание с Modrinth]
```

## Преимущества

✅ **Правильное распознавание** - ресурспаки и шейдеры теперь находятся через Modrinth API  
✅ **Полная информация** - название, описание, иконка, версия берутся из Modrinth  
✅ **Единая логика** - один и тот же код для всех типов файлов  
✅ **Лучший UX** - пользователи видят правильные названия вместо имен файлов  
✅ **Извлечение версии** - версия извлекается из имени файла для всех типов

## Тестирование

Для проверки исправления:

1. Добавьте ресурспак в папку `resourcepacks` инстанса
2. Добавьте шейдер в папку `shaderpacks` инстанса
3. Переключитесь на другой инстанс и обратно (или перезапустите приложение)
4. Проверьте, что:
   - Файлы распознаны с правильными названиями
   - Отображается иконка из Modrinth
   - Показывается описание
   - Версия извлечена из имени файла

## Связанные файлы

- `mlauncher-tauri/src/hooks/useModSync.ts` - исправлена логика синхронизации
- `mlauncher-tauri/src/utils/modSearch.ts` - функция `searchModByFilename` уже поддерживала все типы

## Совместимость

Исправление работает для всех типов файлов:
- Моды (mod)
- Ресурспаки (resourcepack)
- Шейдеры (shader)

Fallback на базовую запись сохранен для файлов, которые не найдены в Modrinth.

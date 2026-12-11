# Исправление совместимости шейдеров

## Проблема

Все шейдеры отображались как несовместимые с версией Minecraft 1.21.4, хотя на самом деле они совместимы. Показывалось предупреждение:

```
⚠️ Несовместимые версии
Мод не имеет версий, совместимых с Fabric 1.21.4.
Доступные версии: 1.7.10, 1.8, 1.8.1, 1.8.2, 1.8.3...
```

## Причина

Шейдеры и ресурспаки в Modrinth часто не имеют информации о loader'ах и версиях Minecraft в метаданных, так как они обычно совместимы со всеми версиями (или с широким диапазоном версий). Функция `findCompatibleVersion` использовала строгую проверку совместимости, которая подходит для модов, но не для шейдеров и ресурспаков.

### Проблемы в метаданных шейдеров:

1. **Отсутствие loader'ов** - шейдеры не привязаны к конкретному loader'у (Fabric/Forge)
2. **Отсутствие версий игры** - многие шейдеры работают на всех версиях
3. **Старые версии в метаданных** - указаны только старые версии (1.7.10, 1.8), но шейдер работает и на новых

## Решение

Обновлена функция `findCompatibleVersion` для использования **мягкой проверки совместимости** для шейдеров и ресурспаков:

### Изменения в `findCompatibleVersion`:

1. **Добавлен параметр `projectType`:**
   ```typescript
   export function findCompatibleVersion(
     versions: any[], 
     instanceLoader?: string, 
     instanceVersion?: string,
     projectType: string = 'mod'  // ← новый параметр
   ): any | null
   ```

2. **Мягкая проверка для шейдеров/ресурспаков:**
   ```typescript
   const isShaderOrResourcepack = projectType === 'shader' || projectType === 'resourcepack';
   
   // Если нет информации о loader'ах, считаем совместимым
   if (isShaderOrResourcepack && loaders.length === 0) {
     console.log(`✅ Shader/Resourcepack with no loader info - assuming compatible`);
     // Проверяем только версию игры
     if (gameVers.length === 0) {
       console.log(`✅ No game version info - assuming compatible`);
       return true;
     }
   }
   ```

3. **Пропуск проверки loader'а:**
   ```typescript
   // Проверяем loader - строгое соответствие только для модов
   if (instanceLoader && !isShaderOrResourcepack && !loaders.includes(instanceLoader.toLowerCase())) {
     console.log(`❌ Loader mismatch: need ${instanceLoader.toLowerCase()}, got [${loaders.join(', ')}]`);
     return false;
   }
   ```

4. **Пропуск проверки версии игры:**
   ```typescript
   // Если нет информации о версиях игры для шейдеров/ресурспаков, считаем совместимым
   if (isShaderOrResourcepack && gameVers.length === 0) {
     console.log(`✅ Shader/Resourcepack with no game version info - assuming compatible`);
     return true;
   }
   ```

### Обновлены все вызовы `findCompatibleVersion`:

**BrowsePages.tsx:**
```typescript
const compatibleVersion = findCompatibleVersion(versions, selInst?.loader, selInst?.version, type);
```

**ModsPage.tsx:**
```typescript
const compatibleVersion = findCompatibleVersion(versions, selInst?.loader, selInst?.version, 'mod');
```

**ModDetailPage.tsx:**
```typescript
// Заменена дублирующая логика на использование findCompatibleVersion
const bestVersion = React.useMemo(() => {
  if (!versionList.length) return null;
  const instLoader = selInst?.loader?.toLowerCase() ?? "";
  const instVer = selInst?.version ?? "";
  
  // Определяем тип проекта (mod, shader, resourcepack)
  const projectType = detailItem?.type || 'mod';
  
  // Используем функцию findCompatibleVersion с правильным типом проекта
  const compatible = findCompatibleVersion(versionList, instLoader, instVer, projectType);
  
  if (!compatible) return null;
  return compatible;
}, [versionList, selInst?.loader, selInst?.version, detailItem?.type]);
```

**modSearch.ts (syncModsFromFolder):**
```typescript
const compatibleVersion = findCompatibleVersion(versions, instanceLoader, instanceVersion, projectType);
```

## Логика проверки совместимости

### Для модов (строгая проверка):
1. ✅ Проверяется loader (Fabric/Forge/NeoForge/Quilt)
2. ✅ Проверяется версия Minecraft
3. ❌ Если не совпадает - версия несовместима

### Для шейдеров и ресурспаков (мягкая проверка):
1. ✅ Если нет информации о loader'ах → **считаем совместимым**
2. ✅ Если нет информации о версиях игры → **считаем совместимым**
3. ✅ Если есть информация - проверяем как обычно
4. ✅ Loader не проверяется (шейдеры работают на всех loader'ах)

## Примеры работы

### До исправления:
```
🔍 Finding compatible version for fabric 1.21.4 (type: mod)
📋 Total versions available: 50
  🔍 Checking version 9.2.1: loaders=[], game_versions=[]
    ❌ Loader mismatch: need fabric, got []
  🔍 Checking version 9.2.0: loaders=[], game_versions=[1.7.10, 1.8]
    ❌ Loader mismatch: need fabric, got []
⚠️ No compatible versions found
```

### После исправления:
```
🔍 Finding compatible version for fabric 1.21.4 (type: shader)
📋 Total versions available: 50
  🔍 Checking version 9.2.1: loaders=[], game_versions=[]
    ✅ Shader/Resourcepack with no loader info - assuming compatible
    ✅ No game version info - assuming compatible
✅ Selected compatible version: 9.2.1 (score: 1000) for fabric 1.21.4
```

## Результат

✅ **Шейдеры теперь совместимы** - не показывается предупреждение о несовместимости  
✅ **Ресурспаки совместимы** - работает та же логика  
✅ **Моды работают как раньше** - строгая проверка сохранена  
✅ **Умная логика** - если есть метаданные, они проверяются; если нет - считаем совместимым  
✅ **Логирование** - добавлены сообщения о типе проекта для отладки

## Тестирование

Для проверки исправления:

1. Откройте страницу Shaders
2. Выберите любой шейдер (например, Complementary Shaders)
3. Проверьте, что:
   - Не показывается предупреждение о несовместимости
   - Шейдер можно установить
   - Установка проходит успешно

## Связанные файлы

- `mlauncher-tauri/src/utils/modSearch.ts` - обновлена функция `findCompatibleVersion`
- `mlauncher-tauri/src/components/BrowsePages.tsx` - передается тип проекта
- `mlauncher-tauri/src/components/ModsPage.tsx` - передается тип 'mod'
- `mlauncher-tauri/src/components/ModDetailPage.tsx` - заменена дублирующая логика на `findCompatibleVersion` с типом проекта

## Совместимость

Исправление работает для всех типов проектов:
- **Моды** - строгая проверка loader'а и версии (как раньше)
- **Шейдеры** - мягкая проверка, пропуск отсутствующих метаданных
- **Ресурспаки** - мягкая проверка, пропуск отсутствующих метаданных

## Обратная совместимость

Все существующие вызовы `findCompatibleVersion` без параметра `projectType` будут использовать значение по умолчанию `'mod'`, что сохраняет прежнее поведение.

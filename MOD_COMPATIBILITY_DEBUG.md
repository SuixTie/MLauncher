# Диагностика проблемы совместимости модов

## Проблема
Автоматически устанавливаются несовместимые версии модов:
- **Iris** требует Sodium 0.8.x (отсутствует)
- **Mod Menu 18.0.0-alpha.6** требует Minecraft 1.26+ (установлена 1.21.4)

## Причины

### 1. Проблема с Mod Menu
Mod Menu версии `18.0.0-alpha.6` требует Minecraft **1.26+**, но такой версии еще не существует!
Это означает, что:
- Либо это альфа-версия для будущей версии Minecraft
- Либо ошибка в метаданных мода на Modrinth

**Решение:** Фильтр должен исключать версии модов, которые требуют несуществующие версии Minecraft.

### 2. Проблема с зависимостями
Iris требует Sodium, но лаунчер **не проверяет зависимости** перед установкой.

**Решение:** Добавить проверку зависимостей и предупреждение пользователя.

## Текущая логика фильтрации

Код в `ModDetailPage.tsx` (строки 174-206):

```typescript
const bestVersion = React.useMemo(() => {
  if (!versionList.length) return null;
  const instLoader = selInst?.loader?.toLowerCase() ?? "";
  const instVer = selInst?.version ?? "";
  
  // Фильтруем только совместимые версии
  const compatible = versionList.filter((v) => {
    const loaders: string[] = (v.loaders ?? []).map((l: string) => l.toLowerCase());
    const gameVers: string[] = v.game_versions ?? [];
    
    // Должен совпадать loader
    if (instLoader && !loaders.includes(instLoader)) return false;
    
    // Должна совпадать версия MC (точно или по major.minor)
    if (instVer) {
      const exactMatch = gameVers.includes(instVer);
      const majorMinor = instVer.split(".").slice(0, 2).join(".");
      const partialMatch = gameVers.some((gv: string) => gv.startsWith(majorMinor));
      if (!exactMatch && !partialMatch) return false;
    }
    
    return true;
  });
  
  if (compatible.length === 0) {
    console.warn(`⚠️ No compatible versions found for ${instLoader} ${instVer}`);
    return null;
  }
  
  // Выбираем лучшую версию
  const scored = compatible.map((v) => {
    let score = 0;
    const loaders: string[] = (v.loaders ?? []).map((l: string) => l.toLowerCase());
    const gameVers: string[] = v.game_versions ?? [];
    
    if (instLoader && loaders.includes(instLoader)) score += 2;
    if (instVer && gameVers.includes(instVer)) score += 2;
    else if (instVer && gameVers.some((gv: string) => gv.startsWith(instVer.split(".").slice(0, 2).join(".")))) score += 1;
    
    return { v, score };
  });
  
  scored.sort((a, b) => b.score - a.score || new Date(b.v.date_published).getTime() - new Date(a.v.date_published).getTime());
  
  const best = scored[0]?.v;
  console.log(`✅ Selected version: ${best?.version_number} for ${instLoader} ${instVer}`);
  return best;
}, [versionList, selInst?.loader, selInst?.version]);
```

## Что нужно проверить

### 1. Логирование данных от API
Добавьте в консоль браузера (F12) следующую информацию:

```typescript
console.log('📦 Mod:', detailItem.name);
console.log('🎮 Instance:', selInst?.version, selInst?.loader);
console.log('📋 All versions:', versionList.map(v => ({
  version: v.version_number,
  loaders: v.loaders,
  gameVersions: v.game_versions
})));
console.log('✅ Compatible versions:', compatible.map(v => v.version_number));
console.log('🎯 Selected:', bestVersion?.version_number);
```

### 2. Проверка данных Modrinth API
Откройте в браузере:
- Mod Menu: `https://api.modrinth.com/v2/project/modmenu/version`
- Iris: `https://api.modrinth.com/v2/project/iris/version`
- Sodium: `https://api.modrinth.com/v2/project/sodium/version`

Проверьте поля:
- `game_versions` - список поддерживаемых версий Minecraft
- `loaders` - список поддерживаемых загрузчиков
- `version_number` - версия мода

## Рекомендуемые улучшения

### 1. Добавить валидацию версий Minecraft
```typescript
function isValidMinecraftVersion(version: string): boolean {
  // Проверяем, что версия существует (не больше текущей)
  const parts = version.split('.').map(Number);
  if (parts[0] > 1 || (parts[0] === 1 && parts[1] > 21)) {
    return false; // Версии выше 1.21.x пока не существуют
  }
  return true;
}
```

### 2. Проверка зависимостей
```typescript
async function checkDependencies(modId: string, versionId: string): Promise<string[]> {
  const response = await fetch(`${CDN_API}/version/${versionId}`);
  const data = await response.json();
  const missing: string[] = [];
  
  for (const dep of data.dependencies ?? []) {
    if (dep.dependency_type === 'required') {
      const isInstalled = selInst?.installedMods.some(m => m.id === dep.project_id);
      if (!isInstalled) {
        missing.push(dep.project_id);
      }
    }
  }
  
  return missing;
}
```

### 3. Предупреждение о зависимостях
```typescript
if (missingDeps.length > 0) {
  toast(`⚠️ Missing dependencies: ${missingDeps.join(', ')}`, 'warn');
  // Предложить установить зависимости автоматически
}
```

## Временное решение

Пока не исправлена логика, пользователь может:
1. Открыть вкладку **Versions**
2. Вручную выбрать совместимую версию
3. Установить её

## Следующие шаги

1. ✅ Добавить расширенное логирование
2. ⏳ Проверить данные от Modrinth API
3. ⏳ Добавить валидацию версий Minecraft
4. ⏳ Добавить проверку зависимостей
5. ⏳ Показывать предупреждения о несовместимости

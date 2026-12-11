# Фильтрация версий модов по совместимости

## Проблема

При установке модов через браузер лаунчер автоматически выбирал **несовместимые версии**:

- Сборка: **1.21.4 Fabric**
- Выбирался мод: **Sodium для 1.21.1 NeoForge** ❌

Это приводило к ошибкам при запуске игры.

## Причина

Старая логика выбора версии:

```typescript
const scored = versionList.map((v) => {
  let score = 0;
  if (instLoader && loaders.includes(instLoader)) score += 2;
  if (instVer && gameVers.includes(instVer)) score += 2;
  return { v, score };
});

// Если нет совпадений (score = 0), брали первую версию из списка
return scored[0]?.score > 0 ? scored[0].v : versionList[0];  // ❌ Проблема!
```

**Проблема:** Если не было совпадений по loader/версии, брали **первую версию из списка**, которая могла быть для другого loader или версии MC.

## Решение

Новая логика с **строгой фильтрацией**:

### 1. Сначала фильтруем только совместимые версии

```typescript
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
```

### 2. Если нет совместимых - возвращаем null

```typescript
if (compatible.length === 0) {
  console.warn(`⚠️ No compatible versions found for ${instLoader} ${instVer}`);
  return null; // ✅ Не возвращаем несовместимую версию!
}
```

### 3. Из совместимых выбираем лучшую

```typescript
const scored = compatible.map((v) => {
  let score = 0;
  if (instLoader && loaders.includes(instLoader)) score += 2;
  if (instVer && gameVers.includes(instVer)) score += 2;
  else if (instVer && gameVers.some((gv: string) => gv.startsWith(majorMinor))) score += 1;
  return { v, score };
});

scored.sort((a, b) => 
  b.score - a.score || 
  new Date(b.v.date_published).getTime() - new Date(a.v.date_published).getTime()
);

return scored[0]?.v; // ✅ Всегда совместимая версия
```

## Визуальные улучшения

### Предупреждение о несовместимости

Если нет совместимых версий, показывается предупреждение:

```
⚠️ No compatible versions found for Fabric 1.21.4.
   Check the Versions tab to manually select a compatible version.
```

### Отключенная кнопка Install

Кнопка Install становится неактивной если нет совместимых версий:
- Серый цвет
- `cursor: not-allowed`
- `opacity: 0.5`
- Не реагирует на клики

## Примеры

### Пример 1: Точное совпадение

**Инстанс:** Fabric 1.21.4

**Доступные версии:**
- Sodium 0.6.0 для Fabric 1.21.4 ✅ **score: 4** (loader +2, version +2)
- Sodium 0.5.9 для Fabric 1.21.3 ✅ **score: 3** (loader +2, partial version +1)
- Sodium 0.6.0 для NeoForge 1.21.4 ❌ **отфильтровано** (другой loader)

**Выбрано:** Sodium 0.6.0 для Fabric 1.21.4

### Пример 2: Частичное совпадение

**Инстанс:** Fabric 1.21.4

**Доступные версии:**
- Mod 1.0.0 для Fabric 1.21.1 ✅ **score: 3** (loader +2, partial version +1)
- Mod 1.0.0 для Fabric 1.20.4 ❌ **отфильтровано** (другая major.minor версия)
- Mod 1.0.0 для Forge 1.21.4 ❌ **отфильтровано** (другой loader)

**Выбрано:** Mod 1.0.0 для Fabric 1.21.1

### Пример 3: Нет совместимых

**Инстанс:** Fabric 1.21.4

**Доступные версии:**
- Mod 1.0.0 для Forge 1.21.4 ❌ **отфильтровано** (другой loader)
- Mod 1.0.0 для NeoForge 1.21.4 ❌ **отфильтровано** (другой loader)
- Mod 1.0.0 для Fabric 1.20.4 ❌ **отфильтровано** (другая версия)

**Выбрано:** `null`

**UI:** Показывается предупреждение, кнопка Install отключена

## Логирование

В консоли браузера:

```javascript
// При успешном выборе
✅ Selected version: 0.6.0+mc1.21.4 for fabric 1.21.4

// При отсутствии совместимых
⚠️ No compatible versions found for fabric 1.21.4
```

## Правила совместимости

### Loader

**Строгое совпадение:**
- Fabric → только Fabric
- Forge → только Forge
- NeoForge → только NeoForge
- Quilt → только Quilt

### Версия Minecraft

**Точное совпадение (score +2):**
- Инстанс: 1.21.4
- Мод: 1.21.4 ✅

**Частичное совпадение (score +1):**
- Инстанс: 1.21.4
- Мод: 1.21.1, 1.21.2, 1.21.3 ✅ (совпадает 1.21)

**Нет совпадения (отфильтровано):**
- Инстанс: 1.21.4
- Мод: 1.20.4, 1.19.4 ❌ (не совпадает 1.21)

## Ручной выбор версии

Пользователь всегда может:

1. Перейти на вкладку **Versions**
2. Увидеть все доступные версии
3. Выбрать любую версию вручную
4. Установить её (даже если она несовместима)

Автоматический выбор работает только для кнопки "Install" на главной странице мода.

## Преимущества

✅ **Безопасность** - не устанавливаются несовместимые моды  
✅ **Понятность** - предупреждение объясняет почему нельзя установить  
✅ **Гибкость** - можно выбрать версию вручную  
✅ **Логирование** - видно какая версия выбрана и почему  
✅ **UX** - отключенная кнопка вместо ошибки после установки  

## Тестирование

### Тест 1: Совместимая версия

1. Создайте инстанс Fabric 1.21.4
2. Откройте мод Sodium
3. Должна выбраться версия для Fabric 1.21.4
4. Кнопка Install активна

### Тест 2: Несовместимая версия

1. Создайте инстанс Fabric 1.21.4
2. Откройте мод который есть только для Forge
3. Должно показаться предупреждение
4. Кнопка Install неактивна

### Тест 3: Частичное совпадение

1. Создайте инстанс Fabric 1.21.4
2. Откройте мод который есть для Fabric 1.21.1
3. Должна выбраться версия для 1.21.1
4. Кнопка Install активна

## Будущие улучшения

- [ ] Показывать список совместимых версий в dropdown
- [ ] Автоматически обновлять моды до совместимых версий
- [ ] Предупреждать о несовместимости перед установкой
- [ ] Фильтр "Только совместимые" на вкладке Versions
- [ ] Проверка зависимостей модов на совместимость

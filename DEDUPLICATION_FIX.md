# Исправление дублирования модов

## Проблема
При перезаходе в разделы Mods/Shaders/Resource Packs элементы дублировались.

## Причины
1. Синхронизация срабатывала несколько раз
2. При обновлении `installedMods` не проверялись дубликаты
3. Функция `removeMod` удаляла все элементы с одинаковым ID, независимо от типа

## Решения

### 1. Дедупликация в Store
Добавлена автоматическая дедупликация в `updateInstance`:
```typescript
if (up.installedMods) {
  const seen = new Map<string, any>();
  merged.installedMods = merged.installedMods.filter(mod => {
    const key = `${mod.id}_${mod.type || 'mod'}`;
    if (seen.has(key)) {
      console.log('🔄 Store: removing duplicate', mod.name, mod.type);
      return false;
    }
    seen.set(key, mod);
    return true;
  });
}
```

### 2. Дедупликация в ModsPage
Добавлена дедупликация перед сохранением:
```typescript
const seen = new Map<string, any>();
updatedMods = updatedMods.filter(mod => {
  const key = `${mod.id}_${mod.type || 'mod'}`;
  if (seen.has(key)) {
    console.log('⚠️ Removing duplicate:', mod.name, mod.type);
    return false;
  }
  seen.set(key, mod);
  return true;
});
```

### 3. Исправлена функция removeMod
Теперь учитывает тип элемента:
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
}
```

### 4. Добавлена глобальная очистка
Новая функция `deduplicateAllMods()` в store для очистки всех дубликатов:
```typescript
deduplicateAllMods: () => set((s) => {
  let totalRemoved = 0;
  const updated = s.instances.map(inst => {
    const seen = new Map<string, any>();
    const deduplicated = inst.installedMods.filter(mod => {
      const key = `${mod.id}_${mod.type || 'mod'}`;
      if (seen.has(key)) {
        totalRemoved++;
        return false;
      }
      seen.set(key, mod);
      return true;
    });
    return { ...inst, installedMods: deduplicated };
  });
  return { instances: updated };
})
```

### 5. Утилиты для работы с дубликатами
Создан файл `src/utils/deduplicateMods.ts` с функциями:
- `deduplicateMods(mods)` - удаляет дубликаты из массива
- `deduplicateAllInstances(instances)` - очищает все инстансы
- `hasDuplicates(mods)` - проверяет наличие дубликатов
- `getDuplicatesStats(mods)` - возвращает статистику

## Использование

### Автоматическая очистка
Дубликаты автоматически удаляются при:
- Обновлении инстанса через `updateInstance`
- Синхронизации в ModsPage

### Ручная очистка
Вызовите в консоли браузера:
```javascript
useStore.getState().deduplicateAllMods()
```

## Ключ дедупликации
Элементы считаются дубликатами если совпадают:
- `id` - идентификатор мода
- `type` - тип (mod, shader, resourcepack)

Ключ: `${id}_${type || 'mod'}`

## Результат
✅ Дубликаты автоматически удаляются
✅ Каждый элемент уникален по комбинации id + type
✅ Разные типы с одинаковым ID не конфликтуют
✅ При перезаходе дубликаты не появляются

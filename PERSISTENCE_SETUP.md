# Настройка сохранения данных (Persistence)

## Реализация

Добавлен persist middleware из Zustand для автоматического сохранения состояния приложения в localStorage.

## Изменения в store.ts

### 1. Импорты
```typescript
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
```

### 2. Обертка store в persist
```typescript
export const useStore = create<AppStore>()(
  persist(
    (set, get) => ({
      // ... весь код store
    }),
    {
      name: 'mlauncher-storage',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        // Что сохраняем
      }),
    }
  )
);
```

## Что сохраняется

### ✅ Сохраняется автоматически:
- `instances` - все инстансы с их настройками
- `selectedInstId` - выбранный инстанс
- `backups` - все бэкапы
- `history` - история установок
- `perPage` - настройки пагинации
- `accentColor` - цвет акцента
- `compactMode` - компактный режим
- `ram` - настройка RAM
- `gameDir` - путь к игре

### ❌ НЕ сохраняется (временные данные):
- `currentPage` - текущая страница (всегда начинаем с home)
- `toasts` - уведомления
- `spotlightOpen`, `filterOpen`, `activityOpen` - состояния UI
- `detailItem`, `detailHistory` - детали модов
- `modsCache`, `rpCache`, `shadersCache`, `modpacksCache` - кэш API
- `activities` - активности
- `updateResults` - результаты обновлений

## Как это работает

### Автоматическое сохранение
При любом изменении состояния через `set()`:
1. Zustand обновляет состояние
2. Persist middleware автоматически сохраняет в localStorage
3. Данные сериализуются в JSON

### Автоматическая загрузка
При запуске приложения:
1. Persist middleware проверяет localStorage
2. Если данные есть, восстанавливает состояние
3. Если данных нет, использует начальные значения

### Пример
```typescript
// Пользователь создает инстанс
addInstance(newInstance);

// ✅ Автоматически сохраняется в localStorage
// Ключ: 'mlauncher-storage'
// Значение: { state: { instances: [...], ... }, version: 0 }

// При следующем запуске приложения
// ✅ Инстанс автоматически загружается
```

## Структура в localStorage

```json
{
  "state": {
    "instances": [...],
    "selectedInstId": 1,
    "backups": [...],
    "history": [...],
    "perPage": { "mods": 20, ... },
    "accentColor": "#1bd96a",
    "compactMode": false,
    "ram": 4096,
    "gameDir": null
  },
  "version": 0
}
```

## Преимущества

✅ **Автоматическое сохранение** - не нужно вручную вызывать save()
✅ **Автоматическая загрузка** - данные восстанавливаются при запуске
✅ **Селективное сохранение** - сохраняем только важные данные
✅ **JSON сериализация** - безопасное хранение
✅ **Версионирование** - поддержка миграций в будущем

## Отладка

### Просмотр сохраненных данных
Откройте DevTools (F12) → Console:
```javascript
// Просмотр всех данных
JSON.parse(localStorage.getItem('mlauncher-storage'))

// Очистка данных
localStorage.removeItem('mlauncher-storage')

// Просмотр размера
new Blob([localStorage.getItem('mlauncher-storage')]).size + ' bytes'
```

### Проверка сохранения
```javascript
// Получить текущее состояние
useStore.getState()

// Изменить что-то
useStore.getState().addInstance(...)

// Проверить что сохранилось
JSON.parse(localStorage.getItem('mlauncher-storage')).state.instances
```

## Миграции (будущее)

Если структура данных изменится, можно добавить миграции:

```typescript
persist(
  (set, get) => ({ ... }),
  {
    name: 'mlauncher-storage',
    version: 1, // Увеличиваем версию
    migrate: (persistedState: any, version: number) => {
      if (version === 0) {
        // Миграция с версии 0 на 1
        return {
          ...persistedState,
          newField: 'default value'
        };
      }
      return persistedState;
    },
  }
)
```

## Ограничения localStorage

- **Максимальный размер**: ~5-10 MB (зависит от браузера)
- **Синхронная операция**: может замедлить UI при больших данных
- **Только строки**: автоматическая JSON сериализация

## Альтернативы (если нужно)

Если localStorage недостаточно, можно использовать:
- **IndexedDB** - для больших объемов данных
- **Tauri Store** - для нативного хранения
- **SQLite** - для структурированных данных

## Тестирование

```typescript
// Создать тестовый инстанс
useStore.getState().addInstance({
  id: Date.now(),
  name: 'Test Instance',
  // ...
});

// Перезагрузить страницу (F5)
// ✅ Инстанс должен остаться

// Очистить и перезагрузить
localStorage.removeItem('mlauncher-storage');
// ✅ Инстанс исчезнет
```

## Результат

Теперь все изменения автоматически сохраняются:
- ✅ Создание/удаление инстансов
- ✅ Установка/удаление модов
- ✅ Изменение настроек
- ✅ Создание бэкапов
- ✅ История действий
- ✅ Пользовательские настройки

Данные сохраняются между сессиями и перезагрузками приложения!

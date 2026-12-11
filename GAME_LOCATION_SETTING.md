# Настройка расположения игры

## Функциональность

Добавлена возможность выбора пользовательской директории для Minecraft в главных настройках.

## Изменения

### 1. Store (src/store.ts)
Добавлены новые поля:
```typescript
gameDir: string | null;
setGameDir: (path: string | null) => void;
```

Реализация:
```typescript
gameDir: null,
setGameDir: (path) => set({ gameDir: path }),
```

### 2. Settings Page (src/components/OtherPages.tsx)
Добавлена новая секция "Game Location" с:
- Отображением текущего пути (или "Default (AppData)")
- Кнопкой "Browse" для выбора папки
- Кнопкой "Reset" для сброса на значение по умолчанию

```typescript
async function selectGameDir() {
  try {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const selected = await open({
      directory: true,
      multiple: false,
      title: 'Select Minecraft Directory',
    });
    
    if (selected) {
      setGameDir(selected as string);
      toast('Game directory updated!', 'success');
    }
  } catch (err) {
    console.error('Failed to select directory:', err);
    toast('Failed to select directory', 'warn');
  }
}
```

## Использование

### Установка пользовательской директории
1. Откройте Settings (⚙️ в боковой панели)
2. В секции "Game Location" нажмите "Browse"
3. Выберите папку для Minecraft
4. Путь сохранится автоматически

### Сброс на значение по умолчанию
1. Откройте Settings
2. В секции "Game Location" нажмите "Reset"
3. Будет использоваться стандартная папка AppData

## Структура UI

```
┌─────────────────────────────────────────┐
│ 📁 Game Location                        │
├─────────────────────────────────────────┤
│ Minecraft Directory                     │
│ C:\Games\Minecraft (или Default)        │
│                          [Browse] [Reset]│
└─────────────────────────────────────────┘
```

## Интеграция

Значение `gameDir` из store можно использовать в других компонентах:

```typescript
const { gameDir } = useStore();

// Если gameDir установлен, используем его, иначе AppData
const minecraftPath = gameDir || getDefaultAppDataPath();
```

## Примеры путей

### Windows
- По умолчанию: `%APPDATA%\.minecraft`
- Пользовательский: `C:\Games\Minecraft`

### macOS
- По умолчанию: `~/Library/Application Support/minecraft`
- Пользовательский: `/Users/username/Games/Minecraft`

### Linux
- По умолчанию: `~/.minecraft`
- Пользовательский: `/home/username/games/minecraft`

## Особенности

✅ Путь отображается в моноширинном шрифте
✅ Длинные пути переносятся на новую строку
✅ Кнопка Reset появляется только если путь установлен
✅ Уведомления при изменении настроек
✅ Использует нативный диалог выбора папки через Tauri

## Будущие улучшения

- Автоматическое определение существующей установки Minecraft
- Валидация выбранной папки
- Миграция данных при смене директории
- Поддержка нескольких профилей с разными путями

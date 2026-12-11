# Настройка расположения кнопок в Titlebar

## Функциональность

Добавлена возможность изменения расположения кнопок управления окном (minimize, maximize, close) в titlebar.

## Варианты расположения

### Left (по умолчанию)
```
[●●●] MLauncher _____________ [Activity] [Online] [Java] [RAM]
```
- Кнопки управления окном слева
- Логотип после кнопок
- Контент справа

### Right
```
MLauncher [Activity] [Online] [Java] [RAM] _____________ [●●●]
```
- Логотип слева
- Контент в центре
- Кнопки управления окном справа

## Изменения

### 1. Store (src/store.ts)
Добавлены новые поля:
```typescript
titlebarLayout: 'left' | 'right';
setTitlebarLayout: (layout: 'left' | 'right') => void;
```

Реализация:
```typescript
titlebarLayout: 'left',
setTitlebarLayout: (layout) => set({ titlebarLayout: layout }),
```

Добавлено в persist:
```typescript
partialize: (state) => ({
  // ...
  titlebarLayout: state.titlebarLayout,
})
```

### 2. Settings Page (src/components/OtherPages.tsx)
Добавлена настройка в секцию "Appearance":
```typescript
<div className="s-row">
  <div className="s-label">
    <div className="s-label-t">Window Controls Position</div>
    <div className="s-label-s">Position of minimize/maximize/close buttons</div>
  </div>
  <div style={{ display: 'flex', gap: 6 }}>
    <button 
      className={`btn ${titlebarLayout === 'left' ? 'btn-primary' : 'btn-ghost'}`}
      onClick={() => { setTitlebarLayout('left'); toast('Window controls moved to left', 'success'); }}
    >
      Left
    </button>
    <button 
      className={`btn ${titlebarLayout === 'right' ? 'btn-primary' : 'btn-ghost'}`}
      onClick={() => { setTitlebarLayout('right'); toast('Window controls moved to right', 'success'); }}
    >
      Right
    </button>
  </div>
</div>
```

### 3. Titlebar Component (src/components/Titlebar.tsx)
Добавлена условная отрисовка:
```typescript
const { titlebarLayout } = useStore();

return (
  <div className="titlebar" data-tauri-drag-region>
    {titlebarLayout === 'left' ? (
      <>
        {/* Left layout */}
        <div className="titlebar-dots">...</div>
        <div className="titlebar-logo">...</div>
        <div className="titlebar-spacer" />
        <div className="titlebar-actions">...</div>
      </>
    ) : (
      <>
        {/* Right layout */}
        <div className="titlebar-logo">...</div>
        <div className="titlebar-actions">...</div>
        <div className="titlebar-spacer" />
        <div className="titlebar-dots">...</div>
      </>
    )}
  </div>
);
```

## Использование

### Изменение расположения
1. Откройте Settings (⚙️ в боковой панели)
2. В секции "Appearance" найдите "Window Controls Position"
3. Нажмите "Left" или "Right"
4. Изменения применяются мгновенно

### Визуальная обратная связь
- Активная кнопка подсвечивается (btn-primary)
- Показывается toast уведомление
- Изменения сохраняются автоматически

## Структура UI в Settings

```
┌─────────────────────────────────────────┐
│ 🎨 Appearance                           │
├─────────────────────────────────────────┤
│ Accent Colour                           │
│ [цветовые образцы]                      │
├─────────────────────────────────────────┤
│ Compact Sidebar                         │
│ Hide sidebar labels              [toggle]│
├─────────────────────────────────────────┤
│ Window Controls Position                │
│ Position of minimize/maximize/close     │
│                          [Left] [Right] │
└─────────────────────────────────────────┘
```

## Технические детали

### Порядок элементов

**Left layout:**
1. titlebar-dots (кнопки управления)
2. titlebar-logo (логотип)
3. titlebar-spacer (растягивающийся пробел)
4. titlebar-actions (контент)

**Right layout:**
1. titlebar-logo (логотип)
2. titlebar-actions (контент)
3. titlebar-spacer (растягивающийся пробел)
4. titlebar-dots (кнопки управления)

### Drag region
Атрибут `data-tauri-drag-region` сохраняется на:
- Основном контейнере titlebar
- titlebar-logo
- titlebar-spacer

Это позволяет перетаскивать окно за эти области.

## Совместимость

### Платформы
- ✅ Windows - работает
- ✅ macOS - работает (но macOS обычно использует свои нативные кнопки)
- ✅ Linux - работает

### Сохранение
- ✅ Настройка сохраняется в localStorage
- ✅ Восстанавливается при перезапуске
- ✅ Синхронизируется между сессиями

## Примеры использования

### Программное изменение
```typescript
// Установить left
useStore.getState().setTitlebarLayout('left');

// Установить right
useStore.getState().setTitlebarLayout('right');

// Получить текущее значение
const layout = useStore.getState().titlebarLayout;
```

### В компоненте
```typescript
const { titlebarLayout, setTitlebarLayout } = useStore();

// Переключение
const toggleLayout = () => {
  setTitlebarLayout(titlebarLayout === 'left' ? 'right' : 'left');
};
```

## Будущие улучшения

- Добавить вариант "Center" (кнопки по центру)
- Поддержка кастомных цветов кнопок
- Анимация при переключении
- Предпросмотр в настройках
- Поддержка тем (macOS-style, Windows-style)

## Результат

Теперь пользователи могут выбрать удобное расположение кнопок управления окном:
- ✅ Left - кнопки слева (как в macOS)
- ✅ Right - кнопки справа (как в Windows)
- ✅ Мгновенное применение
- ✅ Автоматическое сохранение

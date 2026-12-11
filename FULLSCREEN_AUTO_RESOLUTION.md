# Автоматическая установка разрешения при полноэкранном режиме

## Функциональность

При включении полноэкранного режима автоматически устанавливается максимальное разрешение монитора.

## Изменения

### 1. Обновлен переключатель Fullscreen
Теперь при включении fullscreen:
- Автоматически определяется разрешение экрана через `window.screen.width` и `window.screen.height`
- Устанавливаются значения `resW` и `resH`
- Показывается уведомление с установленным разрешением

```typescript
onClick={() => {
  const newFullscreen = !(form as any).fullscreen;
  if (newFullscreen) {
    // При включении fullscreen устанавливаем максимальное разрешение экрана
    const screenWidth = window.screen.width;
    const screenHeight = window.screen.height;
    setForm((f) => ({ 
      ...f, 
      fullscreen: true,
      resW: screenWidth,
      resH: screenHeight
    }));
    toast(`Resolution set to ${screenWidth}x${screenHeight}`, "info");
  } else {
    setForm((f) => ({ ...f, fullscreen: false }));
  }
}}
```

### 2. Добавлена кнопка "Max Resolution"
Новая кнопка рядом с предустановленными разрешениями:
- Показывает текущее максимальное разрешение монитора
- При клике устанавливает это разрешение
- Выделена акцентным цветом для заметности

```typescript
<button
  onClick={() => {
    const screenWidth = window.screen.width;
    const screenHeight = window.screen.height;
    setForm((f) => ({ ...f, resW: screenWidth, resH: screenHeight }));
    toast(`Resolution set to ${screenWidth}x${screenHeight}`, "info");
  }}
  style={{
    fontSize: 10, fontWeight: 700, padding: "3px 8px", borderRadius: 5,
    border: "1px solid var(--accent)",
    background: "color-mix(in srgb,var(--accent) 10%,transparent)",
    color: "var(--accent)",
    cursor: "pointer", fontFamily: "'JetBrains Mono',monospace",
    transition: "all .15s",
  }}
>
  Max ({window.screen.width}×{window.screen.height})
</button>
```

### 3. Добавлено поле fullscreen в интерфейс Instance
```typescript
export interface Instance {
  // ... другие поля
  fullscreen?: boolean;
}
```

## Использование

### Автоматическая установка
1. Откройте настройки инстанса
2. Перейдите на вкладку "Java"
3. Включите переключатель "Fullscreen"
4. Разрешение автоматически установится на максимальное

### Ручная установка
1. Откройте настройки инстанса
2. Перейдите на вкладку "Java"
3. Нажмите кнопку "Max (ваше_разрешение)"
4. Разрешение установится на максимальное

## Примеры

### Монитор Full HD (1920x1080)
- При включении fullscreen: `resW = 1920, resH = 1080`
- Уведомление: "Resolution set to 1920x1080"

### Монитор 4K (3840x2160)
- При включении fullscreen: `resW = 3840, resH = 2160`
- Уведомление: "Resolution set to 3840x2160"

### Монитор 1440p (2560x1440)
- При включении fullscreen: `resW = 2560, resH = 1440`
- Уведомление: "Resolution set to 2560x1440"

## Преимущества

✅ Автоматическое определение разрешения монитора
✅ Не нужно вручную вводить значения
✅ Всегда максимальное качество в fullscreen
✅ Удобная кнопка для быстрой установки
✅ Визуальная обратная связь через toast уведомления

## Технические детали

### API
Используется стандартный Web API:
- `window.screen.width` - ширина экрана в пикселях
- `window.screen.height` - высота экрана в пикселях

### Совместимость
Работает во всех современных браузерах и Tauri приложениях.

### Примечания
- Разрешение определяется для основного монитора
- При использовании нескольких мониторов берется разрешение того, на котором открыто приложение
- Значения сохраняются в настройках инстанса

# Action Bar Progress Feature

## Описание

Добавлена визуализация прогресса запуска в action bar инстанса. Теперь прогресс отображается в двух местах одновременно для лучшего UX.

## Что добавлено

### 1. Полоска прогресса внизу Action Bar

**Визуальные характеристики:**
- Высота: 3px
- Позиция: абсолютная, внизу бара
- Цвет: градиент от `--accent` до `--accent-teal`
- Эффекты: 
  - Свечение (`box-shadow: 0 0 10px var(--accent)`)
  - Пульсация (анимация opacity от 1 до 0.7)
  - Плавное заполнение (transition 0.3s)

**Код:**
```tsx
{isLaunching && launchProgress && (
  <div 
    className="instance-action-progress"
    style={{ width: `${launchProgress.progress * 100}%` }}
  />
)}
```

### 2. Текст прогресса в Meta

Вместо информации о версии/модах показывается текущий этап:

**До:**
```
1.21.4 · Fabric · 15 mods
```

**Во время загрузки:**
```
Downloading libraries (50/100)...  [зеленым цветом]
```

**Код:**
```tsx
<div className="instance-action-meta">
  {isLaunching && launchProgress ? (
    <span style={{ color: "var(--accent)", fontWeight: 600 }}>
      {launchProgress.message}
    </span>
  ) : (
    <>{selectedInstance.version} · {selectedInstance.loader} · {selectedInstance.installedMods.length} mods</>
  )}
</div>
```

### 3. Процент в кнопке Launch

Вместо длинного текста показывается компактный процент:

**До:**
```
Launch
```

**Во время загрузки:**
```
45%
```

**Код:**
```tsx
<span>
  {isLaunching && launchProgress 
    ? `${Math.round(launchProgress.progress * 100)}%` 
    : "Launch"}
</span>
```

## CSS Стили

```css
/* Action Bar - добавлены position и overflow */
.instance-action-bar {
  position: relative;
  overflow: hidden;
}

/* Полоска прогресса */
.instance-action-progress {
  position: absolute;
  bottom: 0;
  left: 0;
  height: 3px;
  background: linear-gradient(90deg, var(--accent), var(--accent-teal));
  transition: width .3s ease;
  z-index: 10;
  box-shadow: 0 0 10px var(--accent);
  animation: progressPulse 1.5s ease-in-out infinite;
}

/* Анимация пульсации */
@keyframes progressPulse {
  0%, 100% { opacity: 1; }
  50% { opacity: .7; }
}
```

## Визуальный пример

```
┌─────────────────────────────────────────────────────────────┐
│  [Icon]  Instance Name ▼                    [45%] [📁] [⚙️] │
│          Downloading libraries (50/100)...                   │
├─────────────────────────────────────────────────────────────┤
│▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░│ ← Светящаяся полоска
└─────────────────────────────────────────────────────────────┘
```

## Преимущества

### UX улучшения:
- ✅ **Двойная индикация** - и визуальная (полоска), и текстовая (описание)
- ✅ **Компактность** - процент вместо длинного текста в кнопке
- ✅ **Информативность** - детальное описание этапа в meta
- ✅ **Красота** - градиент, свечение, пульсация

### Технические преимущества:
- ✅ **Переиспользование данных** - один источник прогресса для всех элементов
- ✅ **Плавные анимации** - CSS transitions для всех изменений
- ✅ **Минимальный код** - простая условная отрисовка
- ✅ **Производительность** - CSS анимации вместо JS

## Этапы прогресса

| Этап | Прогресс | Сообщение |
|------|----------|-----------|
| Manifest | 5% | "Fetching version manifest..." |
| Version | 10% | "Downloading version metadata..." |
| Client | 20% | "Downloading client (XX MB)..." |
| Libraries | 30-60% | "Downloading libraries (X/Y)..." |
| Assets | 65-95% | "Downloading assets (X/Y)..." |
| Complete | 100% | "Ready to launch!" |

## Интеграция

Все изменения автоматически синхронизируются через события `launch-progress`:

```typescript
// Подписка на события (один раз при монтировании)
useEffect(() => {
  const unlisten = listen<LaunchProgress>("launch-progress", (event) => {
    setLaunchProgress(event.payload);
  });
  return () => { unlisten.then((fn) => fn()); };
}, []);

// Использование в разных местах
{isLaunching && launchProgress && (
  // Полоска
  <div className="instance-action-progress" 
       style={{ width: `${launchProgress.progress * 100}%` }} />
  
  // Текст
  <span>{launchProgress.message}</span>
  
  // Процент
  <span>{Math.round(launchProgress.progress * 100)}%</span>
)}
```

## Результат

Теперь пользователь видит прогресс запуска в трех местах одновременно:
1. **Полоска внизу action bar** - общий визуальный прогресс
2. **Текст в meta** - детальное описание текущего этапа
3. **Процент в кнопке** - точное числовое значение

Это создает полное понимание процесса загрузки и устраняет любые сомнения о том, что происходит.

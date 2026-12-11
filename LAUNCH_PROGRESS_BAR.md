# Launch Progress Bar Feature

## Описание

Добавлен прогресс-бар для отслеживания процесса запуска Minecraft. Теперь пользователь видит детальную информацию о каждом этапе загрузки в двух местах:

1. **В кнопке Launch** - внутренний прогресс-бар и процент (например "45%")
2. **В action bar инстанса** - тонкая светящаяся полоска внизу и текстовое описание этапа

## Визуализация

### Action Bar Progress
- Тонкая полоска (3px) внизу action bar
- Градиент от accent до accent-teal цвета
- Плавная анимация заполнения
- Пульсирующее свечение
- Текст прогресса заменяет информацию о версии/модах

### Button Progress
- Полупрозрачный фон внутри кнопки
- Процент вместо текста "Launch"
- Кнопка заблокирована во время загрузки

## Реализация

### Backend (Rust)

В `src-tauri/src/lib.rs`:

1. **Структура прогресса**:
```rust
#[derive(Clone, Serialize)]
struct LaunchProgress {
    stage: String,      // Текущий этап (manifest, version, client, libraries, assets, complete)
    progress: f32,      // Прогресс от 0.0 до 1.0
    message: String,    // Сообщение для пользователя
}
```

2. **События прогресса**:
- `manifest` (5%) - Загрузка манифеста версий
- `version` (10%) - Загрузка метаданных версии
- `client` (20%) - Загрузка client.jar
- `libraries` (30-60%) - Загрузка библиотек (обновляется каждые 10 библиотек)
- `assets` (65-95%) - Загрузка ассетов (обновляется по мере загрузки)
- `complete` (100%) - Готово к запуску

3. **Отправка событий**:
```rust
app.emit("launch-progress", LaunchProgress {
    stage: "libraries".to_string(),
    progress: 0.45,
    message: format!("Downloading libraries (50/100)..."),
}).ok();
```

### Frontend (React)

В `src/components/InstanceActionBar.tsx`:

1. **Состояние**:
```typescript
const [isLaunching, setIsLaunching] = useState(false);
const [launchProgress, setLaunchProgress] = useState<LaunchProgress | null>(null);
```

2. **Подписка на события**:
```typescript
useEffect(() => {
  const unlisten = listen<LaunchProgress>("launch-progress", (event) => {
    setLaunchProgress(event.payload);
  });
  return () => { unlisten.then((fn) => fn()); };
}, []);
```

3. **Визуализация**:

**Action Bar Progress:**
```tsx
{isLaunching && launchProgress && (
  <div 
    className="instance-action-progress"
    style={{ width: `${launchProgress.progress * 100}%` }}
  />
)}
```

**Meta Text:**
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

**Button Progress:**
```tsx
<button disabled={isLaunching}>
  {/* Внутренний прогресс-бар */}
  {isLaunching && launchProgress && (
    <div style={{
      position: "absolute",
      left: 0, top: 0, bottom: 0,
      background: "rgba(255,255,255,0.15)",
      width: `${launchProgress.progress * 100}%`,
      transition: "width 0.3s ease",
    }} />
  )}
  
  {/* Текст с процентом */}
  <span>
    {isLaunching && launchProgress 
      ? `${Math.round(launchProgress.progress * 100)}%` 
      : "Launch"}
  </span>
</button>
```

## Стили

В `src/styles/globals.css`:

```css
/* Action Bar с прогрессом */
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

@keyframes progressPulse {
  0%, 100% { opacity: 1; }
  50% { opacity: .7; }
}

/* Disabled кнопка */
.btn-action-primary:disabled {
  opacity: 0.7;
  cursor: not-allowed;
  transform: none;
  filter: none;
  box-shadow: none;
}
```

## Использование

При нажатии на кнопку "Launch":

1. **Action Bar показывает:**
   - Светящуюся полоску прогресса внизу (с пульсацией)
   - Текстовое описание текущего этапа вместо версии/модов
   
2. **Кнопка Launch показывает:**
   - Внутренний прогресс-бар (полупрозрачный белый)
   - Процент выполнения вместо текста "Launch"
   - Заблокирована для повторного нажатия

3. **По мере загрузки:**
   - Полоска плавно заполняется слева направо
   - Процент обновляется (5% → 10% → 20% → ... → 100%)
   - Текст меняется: "Fetching version manifest..." → "Downloading client..." → и т.д.

4. **После завершения:**
   - Полоска исчезает
   - Кнопка разблокируется
   - Возвращается обычный текст и информация об инстансе

## Преимущества

- ✅ **Двойная визуализация** - и в баре, и в кнопке
- ✅ **Понятный прогресс** - процент и текстовое описание
- ✅ **Красивая анимация** - градиент, свечение, пульсация
- ✅ **Нет ощущения зависания** - всегда видно что происходит
- ✅ **Детальная информация** - количество файлов, этапы загрузки
- ✅ **Плавные переходы** - все анимации с transition

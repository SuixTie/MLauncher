# Инструкция по сборке MLauncher

## Требования

Перед сборкой убедитесь, что установлены:

1. **Node.js** (v18 или выше) - https://nodejs.org/
2. **Rust** - https://rustup.rs/
3. **Visual Studio Build Tools** (для Windows) - https://visualstudio.microsoft.com/downloads/

## Варианты сборки

### 1. Полная сборка (EXE + Установщики)

Создаёт:
- Портативный `mlauncher.exe`
- NSIS установщик `MLauncher_1.0.0_x64-setup.exe`
- MSI установщик `MLauncher_1.0.0_x64_en-US.msi`

**Запуск:**
```bash
BUILD_RELEASE.bat
```

**Результат:**
- `src-tauri/target/release/mlauncher.exe` - портативная версия
- `src-tauri/target/release/bundle/nsis/MLauncher_1.0.0_x64-setup.exe` - NSIS установщик
- `src-tauri/target/release/bundle/msi/MLauncher_1.0.0_x64_en-US.msi` - MSI установщик

### 2. Быстрая сборка (только EXE)

Создаёт только портативный exe файл без установщиков (быстрее).

**Запуск:**
```bash
BUILD_EXE_ONLY.bat
```

**Результат:**
- `src-tauri/target/release/mlauncher.exe`

### 3. Ручная сборка

```bash
# Установка зависимостей
npm install

# Сборка frontend
npm run build

# Сборка Tauri (полная с установщиками)
npm run tauri build

# Или только exe
cd src-tauri
cargo build --release
```

## Настройка установщика

Конфигурация находится в `src-tauri/tauri.conf.json`:

```json
"bundle": {
  "windows": {
    "nsis": {
      "languages": ["Russian"],
      "installerIcon": "icons/icon.ico",
      "installMode": "perUser"
    }
  }
}
```

### Параметры NSIS:
- `languages` - языки установщика
- `installerIcon` - иконка установщика
- `installMode` - режим установки (`perUser` или `perMachine`)
- `license` - путь к файлу лицензии
- `headerImage` - изображение в шапке (164x314 px)
- `sidebarImage` - боковое изображение (164x314 px)

## Подписание приложения (опционально)

Для подписания exe и установщика:

1. Получите сертификат подписи кода
2. Добавьте в `tauri.conf.json`:

```json
"windows": {
  "certificateThumbprint": "YOUR_CERT_THUMBPRINT",
  "digestAlgorithm": "sha256",
  "timestampUrl": "http://timestamp.digicert.com"
}
```

## Размер сборки

Оптимизация размера настроена в `Cargo.toml`:

```toml
[profile.release]
opt-level = 2        # Уровень оптимизации
lto = "thin"         # Link Time Optimization
codegen-units = 1    # Меньше единиц = меньше размер
strip = false        # Не удалять отладочные символы
```

Для минимального размера измените на:
```toml
opt-level = "z"      # Оптимизация размера
strip = true         # Удалить символы
```

## Устранение проблем

### Ошибка: "cargo not found"
Установите Rust: https://rustup.rs/

### Ошибка: "link.exe not found"
Установите Visual Studio Build Tools

### Ошибка при сборке NSIS
Убедитесь, что установлен NSIS (Tauri установит автоматически при первой сборке)

### Большой размер exe
- Включите `strip = true` в Cargo.toml
- Используйте `opt-level = "z"`
- Проверьте зависимости в Cargo.toml

## Тестирование сборки

После сборки протестируйте:

1. **Портативный exe:**
   - Запустите `mlauncher.exe` напрямую
   - Проверьте работу без установки

2. **NSIS установщик:**
   - Запустите установщик
   - Проверьте создание ярлыков
   - Проверьте удаление через "Программы и компоненты"

3. **MSI установщик:**
   - Установите через MSI
   - Проверьте корректную деинсталляцию

## Автоматическое обновление

Для добавления автоматических обновлений:

1. Добавьте плагин updater в `Cargo.toml`
2. Настройте сервер обновлений
3. Добавьте конфигурацию в `tauri.conf.json`

Подробнее: https://tauri.app/v1/guides/distribution/updater

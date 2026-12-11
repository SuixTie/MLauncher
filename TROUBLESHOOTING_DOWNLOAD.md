# Устранение проблем со скачиванием модов

## Шаг 1: Пересоберите приложение

После всех изменений нужно пересобрать:

```bash
cd mlauncher-tauri
npm run tauri dev
```

**Важно:** Дождитесь полной компиляции Rust кода!

## Шаг 2: Проверьте API Modrinth

Откройте файл `test-mod-api.html` в браузере и нажмите кнопку "Load Sodium Versions".

Вы должны увидеть:
- ✅ Список версий
- ✅ Информацию о файлах (filename, url, size)

Если файлы не отображаются - проблема в API или сети.

## Шаг 3: Откройте DevTools в приложении

1. Запустите приложение (`npm run tauri dev`)
2. Нажмите `F12` или `Ctrl+Shift+I`
3. Перейдите на вкладку Console

## Шаг 4: Попробуйте установить мод

1. Выберите любой инстанс
2. Перейдите в Mods → Browse
3. Откройте детали любого мода (например, Sodium)
4. Нажмите кнопку "Install"

## Шаг 5: Проверьте логи в DevTools

Вы должны увидеть последовательность:

```
📋 Loaded versions: [...]
📄 First version files: [...]
📦 Starting mod installation...
🔍 Active version: {...}
🔍 Detail item: {...}
📄 Primary file: {...}
🔗 Download URL: https://cdn.modrinth.com/...
📝 Filename: sodium-fabric-1.21.jar
🚀 Invoking download_mod...
✅ File downloaded to: C:\Users\...\AppData\Roaming\mlauncher\instances\123\mods\sodium-fabric-1.21.jar
```

## Шаг 6: Проверьте логи в терминале

В терминале где запущен `npm run tauri dev` должны быть:

```
🔽 Starting download_mod
  URL: https://cdn.modrinth.com/...
  Instance ID: 123
  Mod Type: mod
  Filename: sodium-fabric-1.21.jar
  App data dir: "C:\\Users\\...\\AppData\\Roaming\\mlauncher"
  Target dir: "C:\\Users\\...\\AppData\\Roaming\\mlauncher\\instances\\123\\mods"
  Directory created/verified
  Downloading file...
  Response received, reading bytes...
  Downloaded 654321 bytes
  Saving to: "..."
✅ Download complete: ...
```

## Шаг 7: Проверьте файловую систему

Откройте проводник Windows и перейдите в:

```
%APPDATA%\mlauncher\instances\
```

Найдите папку вашего инстанса (по ID, например `1`, `2`, `3`).

Внутри должна быть папка `mods\` с .jar файлом.

## Возможные проблемы и решения

### ❌ "Download URL not found"

**Причина:** `activeVersion` не содержит информации о файлах

**Решение:**
1. Проверьте логи: `📋 Loaded versions:` и `📄 First version files:`
2. Если `files` пустой или undefined - проблема в API
3. Убедитесь, что вы открыли детали мода, а не устанавливаете из списка

### ❌ "Failed to invoke download_mod"

**Причина:** Rust команда не зарегистрирована или не скомпилирована

**Решение:**
1. Убедитесь, что приложение полностью пересобрано
2. Проверьте `src-tauri/src/lib.rs` - команда должна быть в `invoke_handler`
3. Перезапустите `npm run tauri dev`

### ❌ "Failed to create directory"

**Причина:** Нет прав на создание папок

**Решение:**
1. Проверьте `src-tauri/capabilities/default.json`
2. Должны быть разрешения:
   - `fs:allow-write-file`
   - `fs:allow-mkdir`
   - `fs:allow-remove`

### ❌ Файл не появляется, но ошибок нет

**Причина:** Файл сохраняется в неожиданное место

**Решение:**
1. Посмотрите в логах путь: `Target dir:` и `Saving to:`
2. Откройте эту папку в проводнике
3. Возможно, ID инстанса не совпадает с ожидаемым

### ❌ "Failed to download"

**Причина:** Проблемы с сетью или неверный URL

**Решение:**
1. Проверьте интернет-соединение
2. Скопируйте URL из логов и попробуйте открыть в браузере
3. Проверьте, не блокирует ли антивирус/файрвол

## Дополнительная информация

### Где хранятся файлы?

```
%APPDATA%\mlauncher\
└── instances\
    └── {instance_id}\
        ├── mods\           ← .jar файлы модов
        ├── resourcepacks\  ← .zip ресурспаки
        └── shaderpacks\    ← .zip шейдеры
```

### Какие файлы создаются?

При установке мода создается:
1. Папка инстанса (если не существует)
2. Подпапка `mods/` (или `resourcepacks/`, `shaderpacks/`)
3. .jar файл с именем из API Modrinth

### Как проверить, что файл скачался?

```bash
# В PowerShell
dir "$env:APPDATA\mlauncher\instances\*\mods\*.jar"
```

Должны отобразиться все скачанные моды.

## Если ничего не помогло

1. Соберите все логи из DevTools (Console)
2. Соберите все логи из терминала
3. Сделайте скриншот папки `%APPDATA%\mlauncher\instances\`
4. Опишите точную последовательность действий

Это поможет найти проблему!

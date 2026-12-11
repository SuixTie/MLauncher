# Отладка скачивания модов

## Что нужно проверить

### 1. Пересобрать приложение
После изменений в Rust коде нужно пересобрать:
```bash
cd mlauncher-tauri
npm run tauri dev
```

### 2. Открыть консоль разработчика
В запущенном приложении нажмите `F12` или `Ctrl+Shift+I`

### 3. Попробовать установить мод
1. Выберите инстанс
2. Перейдите в раздел Mods
3. Откройте детали любого мода
4. Нажмите "Install"

### 4. Проверить логи

#### В консоли браузера (DevTools) должны появиться:
```
📦 Starting mod installation...
🔍 Active version: {...}
🔍 Detail item: {...}
📄 Primary file: {...}
🔗 Download URL: https://...
📝 Filename: mod-name-1.0.0.jar
🚀 Invoking download_mod...
✅ File downloaded to: C:\Users\...\AppData\Roaming\...
```

#### В консоли терминала (где запущен `npm run tauri dev`) должны появиться:
```
🔽 Starting download_mod
  URL: https://...
  Instance ID: 123
  Mod Type: mod
  Filename: mod-name-1.0.0.jar
  App data dir: "C:\\Users\\...\\AppData\\Roaming\\mlauncher"
  Target dir: "C:\\Users\\...\\AppData\\Roaming\\mlauncher\\instances\\123\\mods"
  Directory created/verified
  Downloading file...
  Response received, reading bytes...
  Downloaded 123456 bytes
  Saving to: "C:\\Users\\...\\AppData\\Roaming\\mlauncher\\instances\\123\\mods\\mod-name-1.0.0.jar"
✅ Download complete: C:\Users\...\AppData\Roaming\mlauncher\instances\123\mods\mod-name-1.0.0.jar
```

### 5. Проверить файловую систему
Откройте папку:
```
%APPDATA%\mlauncher\instances\{instance_id}\mods\
```

Там должен появиться .jar файл мода.

## Возможные проблемы

### Проблема 1: "Download URL not found"
**Причина:** activeVersion не содержит информации о файлах
**Решение:** Убедитесь, что вы открыли детали мода (ModDetailPage), а не устанавливаете из списка (ModsPage)

### Проблема 2: "Failed to get app data dir"
**Причина:** Tauri не может получить путь к AppData
**Решение:** Проверьте права доступа приложения

### Проблема 3: "Failed to create directory"
**Причина:** Нет прав на создание папок
**Решение:** Проверьте capabilities в `src-tauri/capabilities/default.json`

### Проблема 4: "Failed to download"
**Причина:** Проблемы с сетью или неверный URL
**Решение:** Проверьте интернет-соединение и URL в логах

### Проблема 5: "Failed to write file"
**Причина:** Нет прав на запись файлов
**Решение:** Добавлено разрешение `fs:allow-write-file` в capabilities

## Текущие изменения

1. ✅ Добавлены Rust команды `download_mod` и `delete_mod`
2. ✅ Добавлены разрешения в capabilities:
   - `fs:allow-write-file`
   - `fs:allow-remove`
3. ✅ Добавлено подробное логирование
4. ✅ Обновлены функции установки в ModDetailPage

## Следующие шаги

1. Запустите `npm run tauri dev`
2. Откройте DevTools (F12)
3. Попробуйте установить мод
4. Проверьте логи в обеих консолях
5. Проверьте файловую систему

Если файл не появляется, отправьте логи из обеих консолей для дальнейшей диагностики.

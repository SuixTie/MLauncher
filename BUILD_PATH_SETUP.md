# Build Path Feature Setup

## Что добавлено

Добавлена настройка папки сборки (Build Path) для каждого инстанса. При указании пути будут автоматически создаваться папки:
- `<buildPath>/<instanceName>/mods/` - для модов
- `<buildPath>/<instanceName>/shaderpacks/` - для шейдеров  
- `<buildPath>/<instanceName>/resourcepacks/` - для ресурспаков

## Изменения в коде

### 1. Store (src/store.ts)
- Добавлено поле `buildPath?: string` в интерфейс `Instance`

### 2. InstanceEditPage (src/components/InstanceEditPage.tsx)
- Добавлена секция "Build Location" в табе Java
- Кнопка "Browse" для выбора папки через диалог
- Автоматическое создание структуры папок при сохранении

### 3. Rust Backend (src-tauri/src/lib.rs)
- Инициализированы плагины `tauri_plugin_fs` и `tauri_plugin_dialog`

### 4. Разрешения (src-tauri/capabilities/default.json)
Добавлены разрешения:
```json
"dialog:allow-open",
"fs:allow-read-file",
"fs:allow-exists",
"fs:allow-mkdir",
{
  "identifier": "fs:scope",
  "allow": [
    { "path": "$HOME/**" },
    { "path": "$DOWNLOAD/**" },
    { "path": "$DESKTOP/**" },
    { "path": "$APPDATA/**" },
    { "path": "**" }
  ]
}
```

## Как использовать

1. Откройте настройки инстанса (Instance Edit)
2. Перейдите на вкладку "Java"
3. В разделе "Build Location" нажмите "Browse"
4. Выберите папку где будут храниться файлы сборки
5. Нажмите "Save"

При сохранении автоматически создастся структура папок для модов, шейдеров и ресурспаков.

## Перезапуск приложения

После внесения изменений в `lib.rs` необходимо перезапустить dev-сервер:
```bash
# Остановите текущий процесс (Ctrl+C)
# Затем запустите заново
npm run tauri dev
```

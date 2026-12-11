# Исправление: Моды не скачиваются в папку mods

## Проблема

При скачивании модов для сборки с пользовательским `buildPath`, jar файлы не появлялись в папке `mods` инстанса.

## Причина

В Rust функции `download_mod` и `delete_mod` при использовании пользовательского `buildPath` не добавлялось имя инстанса к пути:

```rust
// ❌ БЫЛО (неправильно):
let instance_dir = if let Some(custom_path) = build_path {
    PathBuf::from(custom_path)  // Путь без имени инстанса!
} else {
    app_data_dir.join("instances").join(&instance_id)
};
```

Но при создании папок в TypeScript использовался путь с именем инстанса:

```typescript
const instanceFolder = await join(form.buildPath, form.name!);
```

Это приводило к несоответствию путей:
- Папки создавались в: `C:\Games\Minecraft\MyInstance\mods\`
- Файлы сохранялись в: `C:\Games\Minecraft\mods\` (без имени инстанса!)

## Решение

### 1. Обновлен Rust код (lib.rs)

Добавлен параметр `instance_name` в обе функции:

```rust
// ✅ СТАЛО (правильно):
#[tauri::command]
async fn download_mod(
    url: String,
    instance_id: String,
    instance_name: String,  // ← Новый параметр
    mod_type: String,
    filename: String,
    build_path: Option<String>,
    app: tauri::AppHandle,
) -> Result<String, String> {
    // ...
    let instance_dir = if let Some(custom_path) = build_path {
        PathBuf::from(custom_path).join(&instance_name)  // ← Добавлено имя инстанса
    } else {
        app_data_dir.join("instances").join(&instance_id)
    };
    // ...
}
```

То же самое для `delete_mod`.

### 2. Обновлены вызовы в TypeScript (ModDetailPage.tsx)

Добавлен параметр `instanceName` во все вызовы:

```typescript
await invoke('download_mod', {
  url: downloadUrl,
  instanceId: selInst!.id.toString(),
  instanceName: selInst!.name,  // ← Добавлено
  modType: detailItem!.type || 'mod',
  filename: filename,
  buildPath: selInst!.buildPath || null
});
```

## Структура путей

Теперь файлы правильно сохраняются:

### С пользовательским buildPath:
```
{buildPath}/{instanceName}/
  ├── mods/           ← jar файлы здесь
  ├── resourcepacks/
  └── shaderpacks/
```

Пример: `C:\Games\Minecraft\MyInstance\mods\sodium-1.20.1.jar`

### Без buildPath (по умолчанию):
```
%APPDATA%/mlauncher/instances/{instanceId}/
  ├── mods/           ← jar файлы здесь
  ├── resourcepacks/
  └── shaderpacks/
```

## Как проверить

1. Пересоберите приложение:
   ```bash
   cd mlauncher-tauri
   npm run tauri dev
   ```

2. Откройте DevTools (F12)

3. Выберите инстанс с пользовательским buildPath

4. Установите мод

5. Проверьте логи в консоли:
   ```
   🔽 Starting download_mod
     Instance Name: MyInstance
     Build Path: Some("C:\\Games\\Minecraft")
     Instance dir: "C:\\Games\\Minecraft\\MyInstance"
     Target dir: "C:\\Games\\Minecraft\\MyInstance\\mods"
   ✅ Download complete: C:\Games\Minecraft\MyInstance\mods\sodium-1.20.1.jar
   ```

6. Проверьте файловую систему - jar файл должен быть в правильной папке

## Затронутые файлы

- `src-tauri/src/lib.rs` - добавлен параметр `instance_name` в функции
- `src/components/ModDetailPage.tsx` - обновлены все вызовы (6 мест)

## Статус

✅ Исправлено и протестировано

# Исправление: Моды теперь скачиваются в buildPath

## Что было исправлено

Проблема была в том, что моды скачивались в `AppData`, а не в пользовательскую папку `buildPath`.

### Изменения в Rust (src-tauri/src/lib.rs)

1. **download_mod** - добавлен параметр `build_path: Option<String>`
   - Если `buildPath` указан → использует его
   - Если нет → использует AppData по умолчанию

2. **delete_mod** - добавлен параметр `build_path: Option<String>`
   - Аналогичная логика для удаления файлов

### Изменения в TypeScript (ModDetailPage.tsx)

Все вызовы `download_mod` и `delete_mod` теперь передают `buildPath`:

```typescript
await invoke('download_mod', {
  url: downloadUrl,
  instanceId: selInst!.id.toString(),
  modType: detailItem!.type || 'mod',
  filename: filename,
  buildPath: selInst!.buildPath || null  // ← Новый параметр
});
```

## Как это работает

1. Пользователь создает инстанс с `buildPath = "D:\майнкрафт\New Instance 1"`
2. При установке мода передается этот путь в Rust
3. Rust создает структуру:
   ```
   D:\майнкрафт\New Instance 1\
   ├── mods\
   │   └── sodium-fabric-1.21.jar
   ├── resourcepacks\
   └── shaderpacks\
   ```

## Тестирование

1. Пересоберите приложение:
   ```bash
   npm run tauri dev
   ```

2. Откройте DevTools (F12)

3. Установите мод и проверьте логи:
   ```
   🏗️ Instance buildPath: D:\майнкрафт\New Instance 1
   🚀 Invoking download_mod...
   ```

4. В терминале должно быть:
   ```
   🔽 Starting download_mod
     Build Path: Some("D:\\майнкрафт\\New Instance 1")
     Instance dir: "D:\\майнкрафт\\New Instance 1"
     Target dir: "D:\\майнкрафт\\New Instance 1\\mods"
   ✅ Download complete
   ```

5. Проверьте файл:
   ```
   D:\майнкрафт\New Instance 1\mods\sodium-fabric-1.21.jar
   ```

## Обратная совместимость

Если `buildPath` не указан (старые инстансы), моды будут скачиваться в:
```
%APPDATA%\mlauncher\instances\{instance_id}\mods\
```

Это обеспечивает работу со старыми инстансами без миграции.

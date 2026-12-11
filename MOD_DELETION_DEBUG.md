# Отладка удаления файлов модов

## Проблема
При удалении модов через лаунчер файлы модов не удаляются из папки, хотя моды исчезают из списка установленных.

## Возможные причины

### 1. Отсутствие сохраненного имени файла
Если мод был добавлен в список без скачивания (например, найден в папке при синхронизации), у него может не быть сохраненного `filename`.

### 2. Неправильный путь к файлу
Проблемы с определением правильного пути к папке модов (buildPath vs стандартный путь).

### 3. Ошибки в Rust функции delete_mod
Проблемы с правами доступа или неправильным путем к файлу.

## Добавленная отладка

### В TypeScript компонентах:
```typescript
// ModsPage.tsx и ModDetailPage.tsx
console.log('🗑️ Attempting to remove mod:', {
  modId: item.id,
  modName: item.name,
  modToRemove: modToRemove,
  hasFilename: !!modToRemove?.filename
});

// Список всех модов с информацией о файлах
console.log('📋 Current installed mods:', selInst.installedMods.map(m => ({
  id: m.id,
  name: m.name,
  filename: m.filename,
  hasFilename: !!m.filename,
  type: m.type || 'mod'
})));
```

### В Rust функции delete_mod:
```rust
println!("🗑️ delete_mod called with:");
println!("   instance_id: {}", instance_id);
println!("   instance_name: {}", instance_name);
println!("   mod_type: {}", mod_type);
println!("   filename: {}", filename);
println!("   build_path: {:?}", build_path);
println!("   file_path: {:?}", file_path);
println!("   file_exists: {}", file_path.exists());
```

## Как диагностировать проблему

1. **Откройте консоль разработчика** (F12)
2. **Попробуйте удалить мод**
3. **Проверьте логи**:

### Если видите "⚠️ No filename found for mod":
- Мод был добавлен без скачивания
- Нужно проверить синхронизацию с папкой модов

### Если видите "❌ Failed to delete mod file":
- Проблема с правами доступа или путем к файлу
- Проверьте логи Rust в терминале

### Если видите "⚠️ File not found" в Rust логах:
- Файл уже был удален или перемещен
- Неправильный путь к папке модов

## Временное решение

Если файлы не удаляются автоматически:
1. Удалите мод через лаунчер (он исчезнет из списка)
2. Вручную удалите файл из папки `mods` инстанса
3. Перезапустите лаунчер для синхронизации

## Файлы с отладкой
- `src/components/ModsPage.tsx` - функция `handleInstall`
- `src/components/ModDetailPage.tsx` - функции `toggleInstall` и `removeVersion`
- `src-tauri/src/lib.rs` - функция `delete_mod`

## Следующие шаги
После получения отладочной информации можно будет точно определить причину проблемы и исправить её.
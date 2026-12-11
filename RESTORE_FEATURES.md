# Инструкция по восстановлению функциональности

## Текущее состояние (РАБОТАЕТ ✅)
- Shell плагин (только open)
- Окно 1280x800 без decorations
- backgroundColor: #0d0f14
- Оптимизации: lto="thin", opt-level=2, strip=false

## Шаг 1: Добавить FS плагин (для работы с файлами)

### В `src-tauri/src/lib.rs`:
```rust
.plugin(tauri_plugin_fs::init())
```

### В `src-tauri/tauri.conf.json`:
```json
"plugins": {
  "shell": {
    "open": true
  },
  "fs": {
    "scope": ["$APPDATA/*", "$HOME/.mlauncher/*", "$DOWNLOAD/*"]
  }
}
```

Пересобрать и проверить.

## Шаг 2: Добавить Dialog плагин (для диалоговых окон)

### В `src-tauri/src/lib.rs`:
```rust
.plugin(tauri_plugin_dialog::init())
```

Пересобрать и проверить.

## Шаг 3: Если нужно уменьшить размер exe

### В `src-tauri/Cargo.toml`:
```toml
[profile.release]
panic = "abort"
codegen-units = 1
lto = "thin"
opt-level = 2
strip = true  # Изменить на true
```

## Проблема была в:
Агрессивные оптимизации (lto=true, opt-level="s", strip=true) вызывали stack buffer overrun.
Решение: использовать умеренные оптимизации.

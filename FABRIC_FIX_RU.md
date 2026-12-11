# Исправление ошибки таймаута Fabric

## 🔧 Что исправлено?

1. **Увеличен таймаут** с 10 до 30 секунд
2. **Добавлена поддержка HTTPS** через rustls-tls
3. **Добавлен fallback** - если API недоступен, используется Fabric 0.16.9

## 🚀 Как применить исправление?

### Способ 1: Быстрый (рекомендуется)
Запустите файл `REBUILD_FABRIC_FIX.bat` в папке mlauncher-tauri

### Способ 2: Вручную
```bash
cd mlauncher-tauri/src-tauri
cargo clean
cargo build --release
```

⚠️ **После пересборки перезапустите лаунчер!**

## 📊 Что произойдет после исправления?

### Если API доступен:
```
✅ Successfully fetched 50+ Fabric versions
Using Fabric Loader 0.16.9 (или новее)
```

### Если API недоступен (fallback):
```
⚠️ API unavailable, using fallback Fabric Loader version
💡 Tip: Check your internet connection or firewall settings
Using Fabric Loader 0.16.9
```

В обоих случаях Minecraft запустится!

## 🔍 Проверка проблемы

Откройте в браузере: https://meta.fabricmc.net/v2/versions/loader

- **Открывается JSON?** → Проблема в лаунчере, нужна пересборка
- **Не открывается?** → Проблема в сети, fallback поможет

## 💡 Если проблема сохраняется

1. **Проверьте антивирус** - может блокировать соединения
2. **Попробуйте VPN** - возможна региональная блокировка
3. **Проверьте файрвол** - разрешите mlauncher.exe
4. **Смените DNS** на 8.8.8.8 (Google DNS)

## ℹ️ Техническая информация

- **Fallback версия**: Fabric Loader 0.16.9
- **Таймаут**: 30 секунд (было 10)
- **Попытки**: 3 с паузой 2 секунды
- **TLS**: rustls (встроенный, не зависит от системы)

Подробная документация: `FABRIC_TIMEOUT_FIX.md`

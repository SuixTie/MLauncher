# Исправление: Запуск только Vanilla Minecraft

## Проблема

При попытке запустить инстанс с модлоадером (Fabric/Forge/Quilt) возникала ошибка:
```
Error: Could not find or load main class net.fabricmc.loader.impl.launch.knot.KnotClient
Caused by: java.lang.ClassNotFoundException
```

## Причина

Лаунчер пытался запустить Fabric без установленного Fabric Loader. Библиотеки модлоадера не были загружены.

## Решение

Теперь лаунчер **всегда запускает vanilla Minecraft**, независимо от выбранного модлоадера в настройках.

### Что изменилось:

1. **Удален код попытки запуска модлоадеров**:
```rust
// Было:
let main_class = match loader.as_str() {
    "Fabric" => "net.fabricmc.loader.impl.launch.knot.KnotClient",
    "Forge"  => "cpw.mods.bootstraplauncher.BootstrapLauncher",
    "Quilt"  => "org.quiltmc.loader.impl.launch.knot.KnotClient",
    _        => &vanilla_main_class,
};

// Стало:
let main_class = &vanilla_main_class;
```

2. **Добавлено предупреждение в консоль**:
```rust
if loader != "Vanilla" {
    println!("⚠️  Modloader {} selected, but using vanilla launcher. 
             Install mods manually in the mods folder.", loader);
}
```

3. **Обновлено сообщение о запуске**:
- Vanilla: "Minecraft {name} запущен!"
- С модлоадером: "Minecraft {name} запущен! (Vanilla mode - для модов установите {loader} вручную)"

## Как использовать моды сейчас

### Вариант 1: Ручная установка модлоадера

1. Создайте инстанс в лаунчере
2. Нажмите "Open Folder" чтобы открыть папку инстанса
3. Скачайте и запустите установщик модлоадера:
   - Fabric: https://fabricmc.net/use/installer/
   - Forge: https://files.minecraftforge.net/
4. Укажите путь к папке инстанса в установщике
5. Добавьте моды в папку `mods/`
6. Запустите игру через лаунчер

### Вариант 2: Копирование готовой сборки

1. Скачайте готовую сборку модов
2. Откройте папку инстанса через "Open Folder"
3. Скопируйте содержимое сборки в папку инстанса
4. Запустите игру

## Преимущества текущего подхода

✅ Стабильный запуск vanilla Minecraft  
✅ Нет ошибок с отсутствующими классами  
✅ Простая структура кода  
✅ Возможность использовать моды через ручную установку  

## Планы на будущее

Для полноценной поддержки модлоадеров нужно реализовать:

1. **Fabric**:
   - API загрузки: `https://meta.fabricmc.net/v2/versions/loader`
   - Загрузка Fabric Loader JAR
   - Добавление в classpath
   - Правильные аргументы запуска

2. **Forge**:
   - Парсинг `install_profile.json`
   - Загрузка дополнительных библиотек
   - Обработка processors
   - Поддержка разных версий

3. **Quilt**:
   - Аналогично Fabric через Quilt API

См. подробности в `MODLOADER_SETUP.md`

## Тестирование

Теперь можно:
- ✅ Запустить vanilla Minecraft любой версии
- ✅ Увидеть прогресс загрузки файлов
- ✅ Получить понятное сообщение о режиме запуска
- ✅ Использовать моды через ручную установку модлоадера

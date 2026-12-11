# Исправление: Быстрая установка теперь скачивает файлы

## Проблема

При быстрой установке модов/ресурспаков/шейдеров из списка (без открытия страницы деталей), файлы не скачивались - только добавлялась запись в список установленных.

## Решение

Добавлено реальное скачивание файлов при быстрой установке:

### 1. ModsPage.tsx

Функция `handleInstall` теперь:
- Получает информацию о последней версии мода через API Modrinth
- Скачивает jar файл через команду `download_mod`
- Сохраняет информацию о файле (filename, downloadUrl) в store
- При удалении вызывает `delete_mod` для удаления файла

### 2. BrowsePages.tsx

Функция `useInstall` (используется для ресурспаков, шейдеров и модпаков) теперь:
- Получает информацию о последней версии
- Скачивает файл в соответствующую папку (resourcepacks/shaderpacks)
- Сохраняет информацию о файле
- При удалении удаляет файл из папки

## Как это работает

### Установка:

1. Пользователь нажимает кнопку установки на карточке мода
2. Система запрашивает список версий через API: `GET /v2/project/{id}/version`
3. Выбирается последняя версия (первая в списке)
4. Из версии берется primary файл (или первый доступный)
5. Вызывается Rust команда `download_mod` с параметрами:
   - url: URL файла
   - instanceId: ID инстанса
   - instanceName: Имя инстанса
   - modType: Тип (mod/resourcepack/shader)
   - filename: Имя файла
   - buildPath: Пользовательский путь (если есть)
6. Файл скачивается в правильную папку
7. Информация сохраняется в store

### Удаление:

1. Пользователь нажимает кнопку удаления
2. Система находит информацию о файле в store
3. Вызывается Rust команда `delete_mod`
4. Файл удаляется из папки
5. Запись удаляется из store

## Структура папок

Файлы сохраняются в:

### С buildPath:
```
{buildPath}/{instanceName}/
  ├── mods/           ← jar файлы модов
  ├── resourcepacks/  ← zip файлы ресурспаков
  └── shaderpacks/    ← zip файлы шейдеров
```

### Без buildPath (по умолчанию):
```
%APPDATA%/mlauncher/instances/{instanceId}/
  ├── mods/
  ├── resourcepacks/
  └── shaderpacks/
```

## Логирование

При быстрой установке в консоли появляются логи:

```
🔍 Fetching version info for quick install: AANobbMI
📋 Available versions: 139
📥 Downloading: sodium-fabric-0.6.13+mc1.21.4.jar
✅ Quick install complete
```

В терминале (Rust):
```
🔽 Starting download_mod
  URL: https://cdn.modrinth.com/...
  Instance Name: MyInstance
  Build Path: Some("D:\\Games\\Minecraft")
  Instance dir: "D:\\Games\\Minecraft\\MyInstance"
  Target dir: "D:\\Games\\Minecraft\\MyInstance\\mods"
  Downloaded 123456 bytes
✅ Download complete: D:\Games\Minecraft\MyInstance\mods\sodium-fabric-0.6.13+mc1.21.4.jar
```

## Затронутые файлы

- `src/components/ModsPage.tsx` - обновлена функция `handleInstall`
- `src/components/BrowsePages.tsx` - обновлена функция `useInstall`

## Преимущества

1. Файлы реально скачиваются при любом способе установки
2. Файлы удаляются при удалении мода
3. Пользователь может использовать быструю установку без потери функциональности
4. Все файлы сохраняются в правильные папки

## Примечания

- Быстрая установка всегда устанавливает последнюю версию
- Для выбора конкретной версии нужно открыть страницу деталей мода
- При ошибке скачивания показывается уведомление с описанием проблемы

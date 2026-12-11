# Устранение проблем с Fabric

## Ошибка: "Failed to parse Fabric versions"

### Причина
API Fabric Meta вернул ответ в неожиданном формате, или произошла ошибка сети.

### Диагностика

При запуске игры проверьте логи в консоли:

```
🧵 Installing Fabric Loader for Minecraft 1.21.4
  Fetching Fabric versions from API...
  API response status: 200
  Response length: XXXX bytes
  First 200 chars: [{"separator":...}]
```

### Возможные проблемы:

#### 1. Нет интернета
**Симптомы:**
```
Failed to fetch Fabric versions: connection timeout
```

**Решение:**
- Проверьте подключение к интернету
- Попробуйте открыть https://meta.fabricmc.net/v2/versions/loader в браузере
- Проверьте firewall/антивирус

#### 2. API вернул HTML вместо JSON
**Симптомы:**
```
First 200 chars: <!DOCTYPE html>...
Failed to parse Fabric versions: expected value at line 1 column 1
```

**Решение:**
- API Fabric может быть недоступен
- Попробуйте позже
- Проверьте статус: https://status.fabricmc.net/

#### 3. Неправильная структура JSON
**Симптомы:**
```
Failed to parse Fabric versions: missing field `version`
```

**Решение:**
- API изменил формат ответа
- Обновите лаунчер до последней версии
- Сообщите об ошибке разработчикам

#### 4. Прокси/VPN блокирует запрос
**Симптомы:**
```
Failed to fetch Fabric versions: SSL error
```

**Решение:**
- Отключите VPN/прокси
- Добавьте meta.fabricmc.net в исключения
- Используйте другую сеть

## Ошибка: "Failed to fetch Fabric profile"

### Причина
Профиль для конкретной версии MC + Fabric Loader не найден.

### Решение:

1. **Проверьте версию Minecraft:**
   - Fabric поддерживает версии 1.14+
   - Для старых версий используйте vanilla

2. **Попробуйте другую версию MC:**
   - Некоторые snapshot версии могут не поддерживаться
   - Используйте release версии

3. **Проверьте URL профиля:**
   ```
   https://meta.fabricmc.net/v2/versions/loader/{mc_version}/{loader_version}/profile/json
   ```
   Откройте в браузере и проверьте ответ

## Ошибка: "Failed to download library"

### Причина
Одна из библиотек Fabric не скачалась.

### Симптомы:
```
⚠️  Failed to download net.fabricmc:fabric-loader:0.15.0: Connection timeout
```

### Решение:

1. **Повторите запуск:**
   - Лаунчер попробует скачать снова
   - Уже скачанные файлы не перекачиваются

2. **Проверьте место на диске:**
   - Убедитесь что есть свободное место
   - Библиотеки хранятся в `AppData/Roaming/com.mlauncher.dev/minecraft_files/libraries/`

3. **Очистите кэш:**
   - Удалите папку `minecraft_files/libraries/net/fabricmc/`
   - Запустите игру снова

4. **Проверьте Maven репозиторий:**
   - Откройте https://maven.fabricmc.net/ в браузере
   - Убедитесь что репозиторий доступен

## Ошибка: "ClassNotFoundException" при запуске

### Причина
Fabric Loader установлен, но главный класс не найден.

### Симптомы:
```
Error: Could not find or load main class net.fabricmc.loader.impl.launch.knot.KnotClient
```

### Решение:

1. **Проверьте classpath:**
   - В логах найдите строку с `-cp`
   - Убедитесь что fabric-loader.jar присутствует

2. **Переустановите Fabric:**
   - Удалите `minecraft_files/libraries/net/fabricmc/`
   - Запустите игру снова

3. **Проверьте версию Fabric:**
   - Возможно скачалась поврежденная версия
   - Попробуйте удалить и скачать заново

## Ошибка: Моды не загружаются

### Причина
Fabric установлен, но моды не видны в игре.

### Диагностика:

1. **Проверьте что Fabric запустился:**
   ```
   ✅ Fabric Loader installed
   Main class: net.fabricmc.loader.impl.launch.knot.KnotClient
   ```

2. **Проверьте папку модов:**
   - Откройте папку инстанса через "Open Folder"
   - Убедитесь что моды в папке `mods/`
   - Файлы должны быть `.jar`

3. **Проверьте совместимость модов:**
   - Моды должны быть для вашей версии MC
   - Многие моды требуют Fabric API

### Решение:

1. **Установите Fabric API:**
   - Скачайте с https://modrinth.com/mod/fabric-api
   - Положите в папку `mods/`

2. **Проверьте версии модов:**
   - Убедитесь что моды для вашей версии MC
   - Проверьте описание мода на совместимость

3. **Проверьте логи игры:**
   - Откройте `logs/latest.log` в папке инстанса
   - Найдите ошибки загрузки модов

## Общие советы по отладке

### 1. Включите подробные логи

В консоли лаунчера вы увидите:
```
🧵 Installing Fabric Loader for Minecraft 1.21.4
  Fetching Fabric versions from API...
  API response status: 200
  Using Fabric Loader 0.16.9
  Main class: net.fabricmc.loader.impl.launch.knot.KnotClient
  Libraries: 12
✅ Fabric Loader installed
```

### 2. Проверьте файлы

Структура должна быть:
```
minecraft_files/
└── libraries/
    └── net/
        └── fabricmc/
            ├── fabric-loader/
            │   └── 0.16.9/
            │       └── fabric-loader-0.16.9.jar
            ├── tiny-mappings-parser/
            └── ...
```

### 3. Тестовый запуск

Создайте чистый инстанс:
1. Новый инстанс с Fabric
2. Без модов
3. Запустите и проверьте что Fabric загрузился
4. Добавляйте моды по одному

### 4. Сравните с официальным лаунчером

Если проблема сохраняется:
1. Установите Fabric через официальный установщик
2. Запустите через официальный лаунчер
3. Сравните что работает по-разному

## Сообщение об ошибках

При сообщении об ошибке укажите:

1. **Версию Minecraft:** 1.21.4
2. **Версию Fabric Loader:** (из логов)
3. **Полный текст ошибки:** (скопируйте из консоли)
4. **Логи:** 
   - Консоль лаунчера
   - `logs/latest.log` из папки инстанса
5. **Список модов:** (если проблема с модами)

## Полезные ссылки

- **Fabric Wiki**: https://fabricmc.net/wiki/
- **Fabric Discord**: https://discord.gg/v6v4pMv
- **Fabric GitHub**: https://github.com/FabricMC/fabric
- **Status Page**: https://status.fabricmc.net/

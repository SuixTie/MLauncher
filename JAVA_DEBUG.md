# Отладка автоматической загрузки Java

## Проблема: Failed to parse Java releases

Эта ошибка возникает когда Adoptium API возвращает неожиданный формат данных.

## Что делает лаунчер

1. **Определяет версию Java** по версии Minecraft
2. **Проверяет** наличие Java в `minecraft_files/java/java-XX/`
3. **Запрашивает** Adoptium API для загрузки
4. **Парсит** JSON ответ
5. **Загружает** и распаковывает архив

## Логирование

После пересборки в консоли будет:

```
☕ Java 21 not found, attempting to download...
  Fetching Java from Adoptium API: https://api.adoptium.net/v3/...
  API Response (first 500 chars): [{"binaries":[...
```

Это поможет понять структуру ответа API.

## Fallback механизм

Если автоматическая загрузка не работает:

1. **Лаунчер выведет ошибку** с инструкциями
2. **Попытается использовать системную Java** (`java` команда)
3. **Если системная Java подходит** - игра запустится
4. **Если нет** - покажет ошибку с ссылкой на загрузку

## Ручная установка Java

### Вариант 1: Установка в систему

1. Скачайте Java 21:
   https://adoptium.net/temurin/releases/?version=21

2. Установите с опцией "Add to PATH"

3. Проверьте:
   ```bash
   java -version
   ```

4. Перезапустите лаунчер

### Вариант 2: Указать путь в лаунчере

1. Скачайте и установите Java 21

2. Найдите путь к java.exe:
   ```
   C:\Program Files\Eclipse Adoptium\jdk-21.x.x-hotspot\bin\java.exe
   ```

3. В лаунчере откройте настройки инстанса

4. Укажите полный путь в поле "Java Path"

### Вариант 3: Ручная установка в папку лаунчера

1. Скачайте ZIP архив Java 21 с Adoptium

2. Распакуйте в:
   ```
   C:\Users\<User>\AppData\Roaming\com.mlauncher.dev\minecraft_files\java\java-21\
   ```

3. Структура должна быть:
   ```
   java-21\
     ├── bin\
     │   └── java.exe
     ├── lib\
     └── ...
   ```

4. Перезапустите лаунчер

## Проверка API вручную

Откройте в браузере:
```
https://api.adoptium.net/v3/assets/latest/21/hotspot?architecture=x64&image_type=jdk&os=windows&vendor=eclipse
```

Должен вернуться JSON с информацией о релизе.

## Структура ответа API

Ожидаемая структура:

```json
[
  {
    "binaries": [
      {
        "image_type": "jdk",
        "os": "windows",
        "architecture": "x64",
        "package": {
          "name": "OpenJDK21U-jdk_x64_windows_hotspot_21.0.x_x.zip",
          "link": "https://github.com/adoptium/temurin21-binaries/releases/download/...",
          "size": 199123456
        }
      }
    ],
    "release_name": "jdk-21.0.x+x",
    "version_data": { ... }
  }
]
```

## Возможные проблемы

### 1. API недоступен

**Симптомы**: `Failed to fetch Java releases: error sending request`

**Решение**:
- Проверьте интернет
- Проверьте файрвол
- Попробуйте VPN
- Установите Java вручную

### 2. Неверный формат ответа

**Симптомы**: `Failed to parse Java releases: error decoding response body`

**Решение**:
- Проверьте логи - там будет первые 500 символов ответа
- Сравните с ожидаемой структурой выше
- Сообщите об ошибке разработчикам

### 3. Нет подходящего бинарника

**Симптомы**: `No JDK binary found`

**Решение**:
- Возможно ваша платформа не поддерживается
- Установите Java вручную
- Укажите путь в настройках

### 4. Ошибка распаковки

**Симптомы**: `Failed to extract file`

**Решение**:
- Проверьте свободное место на диске (~200 MB)
- Проверьте права доступа к папке AppData
- Удалите папку `minecraft_files/java/temp/` и попробуйте снова

### 5. Java установлена, но не работает

**Симптомы**: Игра не запускается после установки Java

**Решение**:
- Проверьте что java.exe существует:
  ```
  C:\Users\<User>\AppData\Roaming\com.mlauncher.dev\minecraft_files\java\java-21\bin\java.exe
  ```
- Попробуйте запустить вручную:
  ```bash
  "C:\Users\<User>\AppData\Roaming\com.mlauncher.dev\minecraft_files\java\java-21\bin\java.exe" -version
  ```
- Если не работает - удалите папку и загрузите заново

## Отключение автоматической загрузки

Если хотите всегда использовать системную Java:

1. Откройте настройки каждого инстанса
2. В поле "Java Path" введите: `java`
3. Лаунчер будет использовать системную Java

Или укажите полный путь к конкретной версии Java.

## Сбор логов для отчета об ошибке

Если проблема сохраняется:

1. Запустите лаунчер
2. Попробуйте запустить Minecraft
3. Скопируйте все логи из консоли
4. Особенно важны строки:
   - `Fetching Java from Adoptium API: ...`
   - `API Response (first 500 chars): ...`
   - Любые ошибки с `Failed to ...`

5. Приложите к отчету об ошибке

## Временное решение

Пока автоматическая загрузка не работает:

1. Установите Java 21 вручную: https://adoptium.net/
2. Добавьте в PATH или укажите путь в настройках
3. Игра будет работать с системной Java

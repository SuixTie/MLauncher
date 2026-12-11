# Forge Loader Support

## Обзор

Реализована полноценная поддержка Forge модлоадера в лаунчере. Теперь пользователи могут запускать Minecraft с Forge так же легко, как с Fabric или Vanilla.

## Что реализовано

### 1. Структуры данных для Forge API
- `ForgeVersionManifest` - манифест доступных версий Forge
- `ForgeVersion` - информация о конкретной версии Forge
- `ForgeInstallerProfile` - профиль установщика Forge
- `ForgeVersionInfo` - информация о версии с библиотеками и main class
- `ForgeLibrary` - описание библиотеки Forge
- `ForgeLibraryDownloads` - информация о загрузке библиотеки
- `ForgeArtifact` - артефакт для загрузки

### 2. Функция `install_forge_loader`
Полноценная установка Forge с извлечением данных из installer JAR:

**Основные этапы:**
1. Получение списка версий Forge для указанной версии Minecraft из `maven-metadata.json`
2. Выбор последней доступной версии Forge (первый элемент массива)
3. Скачивание `forge-{version}-installer.jar` с `maven.minecraftforge.net`
4. Извлечение `version.json` и `data/win_args.txt` из installer JAR (это ZIP-архив)
5. Парсинг библиотек, main class и game arguments из `version.json`
6. Парсинг JVM флагов (`--add-opens` и т.д.) из `win_args.txt`
7. Загрузка необходимых библиотек с Forge Maven и Maven Central
8. Дедупликация classpath (удаление дубликатов библиотек)
9. Возврат `(classpath, main_class, jvm_args, game_args)`

**Особенности:**
- Retry механизм (3 попытки) для надежности загрузки
- Кеширование `version.json` и `win_args.txt` для ускорения повторных запусков
- Поддержка нескольких источников библиотек (Forge Maven, Maven Central)
- Автоматическая дедупликация библиотек для избежания конфликтов
- Поддержка Maven classifiers (например `artifact-version-natives-windows.jar`)
- Fallback на хардкод JVM флагов если `win_args.txt` не найден

### 3. Парсинг JVM аргументов из win_args.txt
Forge 1.17+ требует специфичные `--add-opens` флаги для доступа к внутренним модулям Java:

**Функция `parse_forge_win_args`:**
- Парсит `win_args.txt` построчно, убирая `\` продолжения
- Извлекает JVM флаги: `--add-opens`, `--add-exports`, `-D*`, `-XX:*`
- Обрабатывает двухтокенный формат: `--add-opens java.base/java.lang.invoke=ALL-UNNAMED`
- Останавливается на program arguments (main class, `--launchTarget`)

**Функция `forge_required_jvm_args`:**
- Хардкод минимального набора `--add-opens` флагов как fallback
- 12 критичных флагов для `java.base/*` и `sun.*` пакетов

### 4. Извлечение game arguments
Forge использует `BootstrapLauncher` как main class, который требует специфичные program arguments:
- `--launchTarget fmlclient` - указывает что запускается клиент
- `--fml.forgeVersion X.X.X` - версия Forge
- `--fml.mcVersion X.X.X` - версия Minecraft
- `--fml.mcpVersion` - версия MCP mappings
- и другие

Эти аргументы извлекаются из `version.json` поля `arguments.game` и вставляются **перед** vanilla game args.

### 5. Интеграция в `launch_game`
Обновлен match для выбора модлоадера:
```rust
let (classpath, main_class) = match loader.as_str() {
    "Fabric" => install_fabric_loader(...).await?,
    "Forge" => {
        let (cp, mc, jvm_args, game_args) = install_forge_loader(...).await?;
        forge_jvm_args = jvm_args;
        forge_game_args = game_args;
        (cp, mc)
    },
    _ => (vanilla_classpath, vanilla_main_class),
};
```

JVM флаги вставляются после базовых `-Xmx/-Xms` но **перед** `-cp`.
Game arguments вставляются после main class но **перед** vanilla args.

### 4. Обновлены сообщения о запуске
Теперь корректно отображается:
- "Minecraft {name} запущен с Forge!" - для Forge
- "Minecraft {name} запущен с Fabric!" - для Fabric
- "Minecraft {name} запущен!" - для Vanilla

### 5. Поддержка Java версий для Forge
Функция `resolve_required_java_version` теперь учитывает требования Forge модов к версии Java.

## Технические детали

### API Endpoints
- **Forge Maven Metadata**: `https://files.minecraftforge.net/net/minecraftforge/forge/maven-metadata.json`
- **Forge Profile**: `https://files.minecraftforge.net/maven/net/minecraftforge/forge/{version}/forge-{version}.json`
- **Библиотеки**: Загружаются из Forge Maven или Maven Central

### Структура директорий
```
minecraft_files/
├── forge/
│   └── {forge_version}/
│       └── version.json (кешированный профиль)
├── libraries/
│   └── {group}/{artifact}/{version}/
│       └── {artifact}-{version}.jar
└── ...
```

### Classpath Management
Forge classpath формируется следующим образом:
1. Библиотеки Forge
2. Библиотеки Vanilla Minecraft
3. Дедупликация (удаление старых версий библиотек)
4. Сортировка (client.jar в конце)

## Использование

Пользователь просто выбирает "Forge" в качестве модлоадера при создании или редактировании инстанса. Лаунчер автоматически:
1. Определит последнюю версию Forge для выбранной версии Minecraft
2. Загрузит необходимые файлы
3. Настроит classpath
4. Запустит игру с Forge

## Ограничения и будущие улучшения

### Текущие ограничения:
- Используется упрощенная загрузка профиля (без полного installer)
- Не поддерживается выбор конкретной версии Forge (используется последняя)
- Нет UI для отображения прогресса загрузки Forge библиотек

### Планы на будущее:
1. Добавить UI для выбора конкретной версии Forge
2. Реализовать полную поддержку Forge installer
3. Добавить поддержку NeoForge (форк Forge)
4. Улучшить обработку ошибок и fallback механизмы
5. Добавить детальный прогресс загрузки библиотек

## Тестирование

Для тестирования:
1. Создайте новый инстанс с Forge модлоадером
2. Выберите версию Minecraft (например, 1.20.1)
3. Запустите инстанс
4. Проверьте логи на наличие сообщения "🔨 Installing Forge Loader..."
5. Убедитесь что игра запускается с Forge

## Совместимость

Поддерживаются все версии Minecraft, для которых доступен Forge:
- 1.7.10 и новее
- Автоматическое определение требуемой версии Java
- Совместимость с существующими Fabric и Vanilla инстансами

## Логирование

Forge установка логирует следующие этапы:
- `🔨 Installing Forge Loader for Minecraft {version}`
- `Fetching Forge versions from API...`
- `Using Forge version: {version}`
- `Fetching Forge profile from: {url}`
- `Main class: {class}`
- `Libraries: {count}`
- `Deduplicating classpath...`
- `✅ Forge Loader installed`

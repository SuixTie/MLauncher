# Fabric Loader Support

## Описание

Добавлена полноценная поддержка Fabric Loader! Теперь лаунчер автоматически устанавливает Fabric и запускает игру с модами.

## Как это работает

### 1. Определение версии Fabric Loader

```rust
// Запрос к Fabric Meta API
let fabric_meta: FabricMeta = client
    .get("https://meta.fabricmc.net/v2/versions/loader")
    .send().await?
    .json().await?;

let loader_version = fabric_meta.loader.first()?.version.clone();
```

Используется последняя стабильная версия Fabric Loader.

### 2. Загрузка профиля Fabric

```rust
let profile_url = format!(
    "https://meta.fabricmc.net/v2/versions/loader/{}/{}/profile/json",
    mc_version, loader_version
);

let profile: FabricProfile = client.get(&profile_url).send().await?.json().await?;
```

Профиль содержит:
- `mainClass` - главный класс для запуска (например `net.fabricmc.loader.impl.launch.knot.KnotClient`)
- `libraries` - список библиотек Fabric с URL для загрузки

### 3. Загрузка библиотек Fabric

Для каждой библиотеки из профиля:

```rust
// Парсим Maven координаты: "net.fabricmc:fabric-loader:0.15.0"
let parts: Vec<&str> = lib.name.split(':').collect();
let group = parts[0].replace('.', "/");  // net/fabricmc
let artifact = parts[1];                  // fabric-loader
let version = parts[2];                   // 0.15.0

// Формируем путь: libraries/net/fabricmc/fabric-loader/0.15.0/fabric-loader-0.15.0.jar
let jar_name = format!("{}-{}.jar", artifact, version);
let lib_path = libraries_dir.join(&group).join(artifact).join(version).join(&jar_name);

// Скачиваем
let lib_url = format!("{}/{}/{}/{}/{}", 
    lib.url.trim_end_matches('/'),
    group, artifact, version, jar_name
);
download_file(&client, &lib_url, &lib_path).await?;
```

### 4. Формирование Classpath

```rust
// Fabric библиотеки + vanilla библиотеки + client.jar
let mut all_classpath_parts = fabric_classpath_parts;
all_classpath_parts.extend(
    vanilla_classpath.split(classpath_sep()).map(|s| s.to_string())
);
let final_classpath = all_classpath_parts.join(classpath_sep());
```

Порядок важен: сначала Fabric, потом vanilla.

### 5. Запуск с правильным главным классом

```rust
let (classpath, main_class) = match loader.as_str() {
    "Fabric" => {
        install_fabric_loader(&mc_dir, &version, &vanilla_classpath, &app).await?
    }
    _ => (vanilla_classpath, vanilla_main_class)
};

// Запуск Java
Command::new("java")
    .arg("-cp")
    .arg(classpath)
    .arg(main_class)  // net.fabricmc.loader.impl.launch.knot.KnotClient
    .args(game_args)
    .spawn()?;
```

## Структура данных

### FabricMeta
```rust
#[derive(Debug, Deserialize)]
struct FabricMeta {
    loader: Vec<FabricLoaderVersion>,
}

#[derive(Debug, Deserialize)]
struct FabricLoaderVersion {
    version: String,  // "0.15.0"
}
```

### FabricProfile
```rust
#[derive(Debug, Deserialize)]
struct FabricProfile {
    #[serde(rename = "mainClass")]
    main_class: String,  // "net.fabricmc.loader.impl.launch.knot.KnotClient"
    libraries: Vec<FabricLibrary>,
}

#[derive(Debug, Deserialize)]
struct FabricLibrary {
    name: String,  // "net.fabricmc:fabric-loader:0.15.0"
    url: String,   // "https://maven.fabricmc.net/"
}
```

## Прогресс установки

Fabric установка добавляет дополнительный этап в прогресс-бар:

| Этап | Прогресс | Сообщение |
|------|----------|-----------|
| ... | ... | ... |
| Assets | 95% | "Downloading assets..." |
| **Fabric** | **96-98%** | **"Installing Fabric Loader..."** |
| Complete | 100% | "Ready to launch!" |

```rust
app.emit("launch-progress", LaunchProgress {
    stage: "fabric".to_string(),
    progress: 0.96,
    message: "Installing Fabric Loader...".to_string(),
}).ok();
```

## Использование

### Для пользователя:

1. Создайте инстанс
2. В настройках выберите **Loader: Fabric**
3. Нажмите **Launch**
4. Лаунчер автоматически:
   - Скачает Minecraft
   - Скачает Fabric Loader
   - Скачает библиотеки Fabric
   - Запустит игру с Fabric

5. Добавьте моды в папку `mods/` (через браузер модов или вручную)
6. Запустите игру - моды загрузятся автоматически!

### Для разработчика:

```rust
// В launch_game:
let (classpath, main_class) = match loader.as_str() {
    "Fabric" => {
        let (cp, mc) = install_fabric_loader(
            &mc_dir, 
            &version, 
            &vanilla_classpath, 
            &app
        ).await?;
        (cp, mc)
    }
    _ => (vanilla_classpath, vanilla_main_class)
};
```

## Кэширование

Все файлы кэшируются:
- Fabric библиотеки: `minecraft_files/libraries/net/fabricmc/...`
- При повторном запуске скачивание не требуется
- Разные версии Fabric хранятся отдельно

## Совместимость

✅ **Работает с:**
- Любой версией Minecraft (1.14+)
- Последней версией Fabric Loader
- Всеми Fabric модами

⚠️ **Не поддерживается:**
- Forge (планируется)
- Quilt (планируется)
- Старые версии Fabric (<0.14)

## API Endpoints

### Fabric Meta API

**Список версий Loader:**
```
GET https://meta.fabricmc.net/v2/versions/loader
```

**Профиль для конкретной версии MC:**
```
GET https://meta.fabricmc.net/v2/versions/loader/{mc_version}/{loader_version}/profile/json
```

**Maven репозиторий:**
```
https://maven.fabricmc.net/{group}/{artifact}/{version}/{artifact}-{version}.jar
```

## Отладка

Логи в консоли:
```
🧵 Installing Fabric Loader for Minecraft 1.21.4
  Using Fabric Loader 0.15.0
  Main class: net.fabricmc.loader.impl.launch.knot.KnotClient
  Libraries: 12
✅ Fabric Loader installed
```

При ошибках:
```
⚠️  Failed to download net.fabricmc:fabric-loader:0.15.0: Connection timeout
```

## Преимущества

✅ **Автоматическая установка** - не нужен отдельный установщик  
✅ **Кэширование** - быстрый повторный запуск  
✅ **Актуальная версия** - всегда последний Fabric Loader  
✅ **Прогресс-бар** - видно что происходит  
✅ **Совместимость** - работает со всеми Fabric модами  
✅ **Простота** - просто выбери Fabric и запусти

## Следующие шаги

Для добавления поддержки других модлоадеров:

### Forge
- API: `https://files.minecraftforge.net/net/minecraftforge/forge/maven-metadata.json`
- Сложнее: нужен парсинг `install_profile.json`
- Требует обработки processors

### Quilt
- API: `https://meta.quiltmc.org/v3/versions/loader`
- Похож на Fabric, но другой API
- Главный класс: `org.quiltmc.loader.impl.launch.knot.KnotClient`

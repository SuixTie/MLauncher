# Исправление ошибки парсинга Fabric API

## Проблема

```
Failed to launch game: Failed to parse Fabric versions: error decoding response body
```

## Причина

Fabric Meta API возвращает **массив напрямую**, а не объект с полем `loader`:

### Неправильно (было):
```rust
#[derive(Debug, Deserialize)]
struct FabricMeta {
    loader: Vec<FabricLoaderVersion>,  // ❌ Ожидали объект
}

let fabric_meta: FabricMeta = client
    .get("https://meta.fabricmc.net/v2/versions/loader")
    .send().await?
    .json().await?;
```

### Правильно (стало):
```rust
let fabric_versions: Vec<FabricLoaderVersion> = client
    .get("https://meta.fabricmc.net/v2/versions/loader")
    .send().await?
    .json().await?;  // ✅ Парсим массив напрямую
```

## Реальный формат ответа API

```json
[
  {
    "separator": ".",
    "build": 9,
    "maven": "net.fabricmc:fabric-loader:0.16.9",
    "version": "0.16.9",
    "stable": true
  },
  {
    "separator": ".",
    "build": 8,
    "maven": "net.fabricmc:fabric-loader:0.16.8",
    "version": "0.16.8",
    "stable": true
  },
  ...
]
```

API возвращает массив объектов, где каждый объект - это версия Fabric Loader.

## Исправление

### 1. Удалена структура `FabricMeta`

```rust
// Удалено:
#[derive(Debug, Deserialize)]
struct FabricMeta {
    loader: Vec<FabricLoaderVersion>,
}
```

### 2. Обновлена структура `FabricLoaderVersion`

```rust
#[derive(Debug, Deserialize)]
struct FabricLoaderVersion {
    version: String,  // Парсим только поле version
}
```

Мы игнорируем остальные поля (`separator`, `build`, `maven`, `stable`), так как нам нужна только версия.

### 3. Обновлен код загрузки

```rust
// Было:
let fabric_meta: FabricMeta = client
    .get("https://meta.fabricmc.net/v2/versions/loader")
    .send().await?
    .json().await?;
let loader_version = fabric_meta.loader.first()?.version.clone();

// Стало:
let fabric_versions: Vec<FabricLoaderVersion> = client
    .get("https://meta.fabricmc.net/v2/versions/loader")
    .send().await?
    .json().await?;
let loader_version = fabric_versions.first()?.version.clone();
```

### 4. Добавлено детальное логирование

Для отладки добавлены логи:

```rust
println!("  Fetching Fabric versions from API...");
let response = client.get("https://meta.fabricmc.net/v2/versions/loader").send().await?;

let status = response.status();
println!("  API response status: {}", status);

let response_text = response.text().await?;
println!("  Response length: {} bytes", response_text.len());
println!("  First 200 chars: {}", &response_text.chars().take(200).collect::<String>());

let fabric_versions: Vec<FabricLoaderVersion> = serde_json::from_str(&response_text)
    .map_err(|e| format!("Failed to parse: {} | Response: {}", e, &response_text.chars().take(500).collect::<String>()))?;
```

Теперь при ошибке вы увидите:
- HTTP статус ответа
- Размер ответа
- Первые 200 символов ответа
- Детальное сообщение об ошибке парсинга

## Проверка исправления

### 1. Компиляция

```bash
cd mlauncher-tauri/src-tauri
cargo build
```

Должно скомпилироваться без ошибок.

### 2. Запуск

Создайте инстанс с Fabric и запустите. В консоли должны появиться логи:

```
🧵 Installing Fabric Loader for Minecraft 1.21.4
  Fetching Fabric versions from API...
  API response status: 200 OK
  Response length: 15234 bytes
  First 200 chars: [{"separator":".","build":9,"maven":"net.fabricmc:fabric-loader:0.16.9","version":"0.16.9","stable":true},{"separator":".","build":8,"maven":"net.fabricmc:fabric-loader:0.16.8"...
  Using Fabric Loader 0.16.9
  Main class: net.fabricmc.loader.impl.launch.knot.KnotClient
  Libraries: 12
✅ Fabric Loader installed
```

### 3. Проверка в игре

После запуска:
1. В главном меню должна появиться кнопка **Mods**
2. Нажмите на неё - увидите список модов (пока пустой)
3. Это подтверждает что Fabric загрузился

## Дополнительные улучшения

### Обработка ошибок

Теперь при ошибке парсинга вы увидите не только сообщение об ошибке, но и часть ответа API:

```
Failed to parse Fabric versions: missing field `version` at line 1 column 123 | Response: [{"separator":".","build":9,...}]
```

Это помогает быстро понять что именно вернул API.

### Fallback на старые версии

Если API изменится в будущем, можно добавить fallback:

```rust
let fabric_versions: Vec<FabricLoaderVersion> = serde_json::from_str(&response_text)
    .or_else(|_| {
        // Попробовать старый формат
        let meta: FabricMeta = serde_json::from_str(&response_text)?;
        Ok(meta.loader)
    })?;
```

## Тестирование API вручную

Создан файл `test-fabric-api.html` для ручного тестирования:

1. Откройте файл в браузере
2. Нажмите "Test Loader API"
3. Увидите реальный ответ от API
4. Проверьте структуру JSON

## Связанные файлы

- `src-tauri/src/lib.rs` - основной код
- `FABRIC_SUPPORT.md` - документация по Fabric
- `FABRIC_TROUBLESHOOTING.md` - устранение проблем
- `test-fabric-api.html` - тестирование API

## Итог

✅ Исправлена структура данных для парсинга Fabric API  
✅ Добавлено детальное логирование для отладки  
✅ Улучшены сообщения об ошибках  
✅ Создана документация по устранению проблем  

Теперь Fabric должен устанавливаться без ошибок!

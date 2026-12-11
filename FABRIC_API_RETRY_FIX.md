# Исправление ошибки подключения к Fabric API

## Проблема

При запуске игры с Fabric loader'ом возникала ошибка:
```
Failed to launch game: Failed to fetch Fabric versions: error sending request for url (https://meta.fabricmc.net/v2/versions/loader)
```

## Причина

HTTP запрос к Fabric API (`meta.fabricmc.net`) мог завершаться ошибкой из-за:
1. **Временных проблем с сетью** - нестабильное соединение
2. **Таймаутов** - запрос занимал слишком много времени
3. **Блокировки антивирусом/файрволом** - первый запрос блокируется
4. **DNS проблем** - временная недоступность DNS

Код делал только **одну попытку** подключения без таймаута и retry логики.

## Решение

Добавлена **retry логика с таймаутами** для запросов к Fabric API:

### Изменения в `lib.rs`:

1. **Добавлен таймаут 10 секунд:**
   ```rust
   .timeout(std::time::Duration::from_secs(10))
   ```

2. **Добавлено 3 попытки подключения:**
   ```rust
   for attempt in 1..=3 {
       println!("  Attempt {} of 3...", attempt);
       // ... попытка запроса
   }
   ```

3. **Детальное логирование ошибок:**
   ```rust
   if e.is_timeout() {
       println!("  ⏱️ Request timed out");
   } else if e.is_connect() {
       println!("  🔌 Connection error");
   } else if e.is_request() {
       println!("  📤 Request error");
   }
   ```

4. **Задержка между попытками:**
   ```rust
   if attempt < 3 {
       println!("  ⏳ Waiting 2 seconds before retry...");
       std::thread::sleep(std::time::Duration::from_secs(2));
   }
   ```

5. **Сохранение последней ошибки:**
   ```rust
   let mut last_error = String::new();
   // ... при каждой ошибке обновляем last_error
   
   let fabric_versions = fabric_versions
       .ok_or_else(|| format!("Failed to fetch Fabric versions after 3 attempts: {}", last_error))?;
   ```

### Полный код:

```rust
// Пробуем несколько раз с таймаутом
let mut last_error = String::new();
let mut fabric_versions: Option<Vec<FabricLoaderVersion>> = None;

for attempt in 1..=3 {
    println!("  Attempt {} of 3...", attempt);
    
    match client
        .get("https://meta.fabricmc.net/v2/versions/loader")
        .timeout(std::time::Duration::from_secs(10))
        .send().await
    {
        Ok(response) => {
            // Обработка успешного ответа
            // ...
            fabric_versions = Some(versions);
            break;
        }
        Err(e) => {
            last_error = format!("Failed to send request: {}", e);
            println!("  ❌ {}", last_error);
            
            // Детальная диагностика
            if e.is_timeout() {
                println!("  ⏱️ Request timed out");
            } else if e.is_connect() {
                println!("  🔌 Connection error");
            } else if e.is_request() {
                println!("  📤 Request error");
            }
        }
    }
    
    if attempt < 3 {
        println!("  ⏳ Waiting 2 seconds before retry...");
        std::thread::sleep(std::time::Duration::from_secs(2));
    }
}

let fabric_versions = fabric_versions
    .ok_or_else(|| format!("Failed to fetch Fabric versions after 3 attempts: {}", last_error))?;
```

## Логика работы

1. **Попытка 1** - немедленный запрос с таймаутом 10 секунд
2. **Если ошибка** - ждем 2 секунды
3. **Попытка 2** - повторный запрос
4. **Если ошибка** - ждем 2 секунды
5. **Попытка 3** - последняя попытка
6. **Если все 3 попытки неудачны** - возвращаем ошибку с деталями

## Преимущества

✅ **Устойчивость к временным сбоям** - 3 попытки вместо 1  
✅ **Таймауты** - запрос не зависает бесконечно  
✅ **Детальное логирование** - понятно, что именно пошло не так  
✅ **Задержка между попытками** - дает время сети восстановиться  
✅ **Информативные ошибки** - показывает тип ошибки (timeout/connect/request)

## Логирование

### Успешный запрос:
```
🧵 Installing Fabric Loader for Minecraft 1.21.4
  Fetching Fabric versions from API...
  Attempt 1 of 3...
  API response status: 200 OK
  Response length: 12345 bytes
  ✅ Successfully fetched 42 Fabric versions
  Using Fabric Loader 0.16.14
```

### Запрос с retry:
```
🧵 Installing Fabric Loader for Minecraft 1.21.4
  Fetching Fabric versions from API...
  Attempt 1 of 3...
  ❌ Failed to send request: connection error
  🔌 Connection error
  ⏳ Waiting 2 seconds before retry...
  Attempt 2 of 3...
  API response status: 200 OK
  ✅ Successfully fetched 42 Fabric versions
  Using Fabric Loader 0.16.14
```

### Полный провал:
```
🧵 Installing Fabric Loader for Minecraft 1.21.4
  Fetching Fabric versions from API...
  Attempt 1 of 3...
  ❌ Failed to send request: connection error
  🔌 Connection error
  ⏳ Waiting 2 seconds before retry...
  Attempt 2 of 3...
  ❌ Failed to send request: timeout
  ⏱️ Request timed out
  ⏳ Waiting 2 seconds before retry...
  Attempt 3 of 3...
  ❌ Failed to send request: connection error
  🔌 Connection error
❌ Failed to fetch Fabric versions after 3 attempts: Failed to send request: connection error
```

## Тестирование

Для проверки исправления:

1. Запустите игру с Fabric loader'ом
2. Проверьте логи в консоли
3. Если первая попытка неудачна, должны быть видны retry попытки
4. Игра должна запуститься успешно после 1-3 попыток

## Дополнительные улучшения

Также добавлен таймаут для запроса профиля Fabric:
```rust
let profile: FabricProfile = client
    .get(&profile_url)
    .timeout(std::time::Duration::from_secs(10))  // ← добавлен таймаут
    .send().await
    // ...
```

## Связанные файлы

- `mlauncher-tauri/src-tauri/src/lib.rs` - функция `install_fabric_loader`

## Совместимость

Исправление работает для всех версий Minecraft с Fabric loader'ом.

## Возможные проблемы

Если после 3 попыток все еще возникает ошибка, возможные причины:
1. **Нет интернет-соединения** - проверьте подключение
2. **Файрвол/антивирус блокирует** - добавьте MLauncher в исключения
3. **Прокси-сервер** - настройте прокси в системе
4. **DNS проблемы** - попробуйте изменить DNS на 8.8.8.8 (Google DNS)
5. **Сайт meta.fabricmc.net недоступен** - проверьте доступность в браузере

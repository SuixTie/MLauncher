# Дедупликация Classpath для Fabric

## Проблема

```
Exception in thread "main" java.lang.ExceptionInInitializerError
Caused by: java.lang.IllegalStateException: duplicate ASM classes found on classpath:
  jar:file:/.../asm/9.9/asm-9.9.jar!/org/objectweb/asm/ClassReader.class
  jar:file:/.../asm/9.6/asm-9.6.jar!/org/objectweb/asm/ClassReader.class
```

## Причина

Fabric и vanilla Minecraft используют разные версии одних и тех же библиотек (например ASM). Когда мы объединяем classpath, получаются дубликаты:

```
Fabric libraries:
  org/ow2/asm/asm/9.9/asm-9.9.jar

Vanilla libraries:
  org/ow2/asm/asm/9.6/asm-9.6.jar

Combined classpath:
  asm-9.9.jar;asm-9.6.jar  ❌ Конфликт!
```

Java загружает обе версии, что приводит к ошибке.

## Решение

Реализована дедупликация classpath - удаление старых версий библиотек, оставляя только самую новую.

### Алгоритм

1. **Парсинг путей библиотек**
   ```rust
   // Из пути извлекаем: group, artifact, version
   .../org/ow2/asm/asm/9.9/asm-9.9.jar
   → group: org.ow2.asm
   → artifact: asm
   → version: 9.9
   → lib_name: org.ow2.asm:asm
   ```

2. **Сравнение версий**
   ```rust
   compare_versions("9.9", "9.6") → 1  // 9.9 > 9.6
   compare_versions("9.6", "9.9") → -1 // 9.6 < 9.9
   compare_versions("9.9", "9.9") → 0  // равны
   ```

3. **Выбор версии**
   ```rust
   HashMap<lib_name, (version, path)>
   
   Встречаем org.ow2.asm:asm v9.9 → добавляем
   Встречаем org.ow2.asm:asm v9.6 → сравниваем
     9.6 < 9.9 → оставляем 9.9, пропускаем 9.6
   ```

4. **Результат**
   ```
   Deduplicated classpath:
     asm-9.9.jar  ✅ Только новая версия
   ```

## Реализация

### Функция `deduplicate_classpath`

```rust
fn deduplicate_classpath(classpath_parts: &[String], separator: &str) -> String {
    let mut lib_map: HashMap<String, (String, String)> = HashMap::new();
    
    for path in classpath_parts {
        if let Some((lib_name, version)) = extract_library_info(path) {
            if let Some((existing_version, _)) = lib_map.get(&lib_name) {
                // Есть дубликат - сравниваем версии
                if compare_versions(&version, existing_version) > 0 {
                    // Новая версия больше - заменяем
                    lib_map.insert(lib_name, (version, path.clone()));
                }
            } else {
                // Первая встреча - добавляем
                lib_map.insert(lib_name, (version, path.clone()));
            }
        } else {
            // Не библиотека (client.jar) - добавляем как есть
            lib_map.insert(path.clone(), (String::new(), path.clone()));
        }
    }
    
    // Собираем результат
    lib_map.values().map(|(_, path)| path.clone()).collect()
}
```

### Функция `extract_library_info`

Извлекает информацию о библиотеке из пути:

```rust
fn extract_library_info(path: &str) -> Option<(String, String)> {
    // Паттерн: .../group/artifact/version/artifact-version.jar
    let parts: Vec<&str> = path.split('/').collect();
    
    if parts.len() >= 4 {
        let filename = parts.last()?;
        let version = parts[parts.len() - 2];
        let artifact = parts[parts.len() - 3];
        
        // Проверяем формат filename
        if filename == &format!("{}-{}.jar", artifact, version) {
            // Собираем group из предыдущих частей
            let group = parts[..parts.len() - 3].join(".");
            return Some((format!("{}:{}", group, artifact), version.to_string()));
        }
    }
    
    None
}
```

### Функция `compare_versions`

Сравнивает версии по числам:

```rust
fn compare_versions(v1: &str, v2: &str) -> i32 {
    let parts1: Vec<u32> = v1.split('.').filter_map(|s| s.parse().ok()).collect();
    let parts2: Vec<u32> = v2.split('.').filter_map(|s| s.parse().ok()).collect();
    
    for i in 0..parts1.len().max(parts2.len()) {
        let p1 = parts1.get(i).copied().unwrap_or(0);
        let p2 = parts2.get(i).copied().unwrap_or(0);
        
        if p1 > p2 { return 1; }
        if p1 < p2 { return -1; }
    }
    
    0
}
```

## Примеры

### Пример 1: ASM конфликт

**До дедупликации:**
```
org/ow2/asm/asm/9.9/asm-9.9.jar
org/ow2/asm/asm/9.6/asm-9.6.jar
```

**Логи:**
```
Deduplicating classpath (150 entries)...
  Replacing org.ow2.asm:asm v9.6 with v9.9
After deduplication: 149 entries
Resolved 1 duplicate libraries
```

**После дедупликации:**
```
org/ow2/asm/asm/9.9/asm-9.9.jar  ✅
```

### Пример 2: Множественные конфликты

**До:**
```
asm-9.9.jar
asm-9.6.jar
guava-32.0.jar
guava-31.1.jar
slf4j-2.0.jar
slf4j-1.8.jar
```

**Логи:**
```
Deduplicating classpath (200 entries)...
  Replacing org.ow2.asm:asm v9.6 with v9.9
  Replacing com.google.guava:guava v31.1 with v32.0
  Replacing org.slf4j:slf4j-api v1.8 with v2.0
After deduplication: 197 entries
Resolved 3 duplicate libraries
```

**После:**
```
asm-9.9.jar      ✅
guava-32.0.jar   ✅
slf4j-2.0.jar    ✅
```

## Логирование

При запуске игры вы увидите:

```
🧵 Installing Fabric Loader for Minecraft 1.21.4
  ...
  Deduplicating classpath (150 entries)...
    Replacing org.ow2.asm:asm v9.6 with v9.9
    Keeping com.google.guava:guava v32.0 (skipping v31.1)
    Duplicate org.slf4j:slf4j-api v2.0 (same version)
  After deduplication: 147 entries
  Resolved 3 duplicate libraries
✅ Fabric Loader installed
```

## Особые случаи

### client.jar

`client.jar` не является Maven библиотекой, поэтому:
- Не парсится как библиотека
- Добавляется в конец classpath
- Не дедуплицируется

### Одинаковые версии

Если встречаются две библиотеки с одинаковой версией:
```
Duplicate org.slf4j:slf4j-api v2.0 (same version)
```
Оставляется первая встреченная.

### Неправильный формат пути

Если путь не соответствует Maven паттерну:
```
some-library.jar  (не в формате group/artifact/version/)
```
Добавляется как есть, без дедупликации.

## Преимущества

✅ **Автоматическое разрешение конфликтов** - не нужно вручную удалять дубликаты  
✅ **Выбор новейшей версии** - всегда используется самая свежая библиотека  
✅ **Детальное логирование** - видно какие конфликты были разрешены  
✅ **Стабильность** - client.jar всегда в конце classpath  
✅ **Производительность** - HashMap для O(1) поиска дубликатов  

## Тестирование

### Проверка работы

1. Запустите инстанс с Fabric
2. Проверьте логи:
   ```
   Deduplicating classpath...
   Resolved X duplicate libraries
   ```
3. Игра должна запуститься без ошибок ASM

### Отладка

Если игра не запускается:

1. **Проверьте логи дедупликации:**
   - Сколько дубликатов найдено?
   - Какие версии выбраны?

2. **Проверьте classpath:**
   - В логах найдите `-cp` аргумент
   - Убедитесь что нет дубликатов

3. **Проверьте версии:**
   - Возможно выбрана неправильная версия
   - Попробуйте изменить логику сравнения

## Ограничения

- Работает только с Maven-style путями
- Сравнение версий простое (по числам)
- Не учитывает snapshot/beta версии
- Не проверяет совместимость версий

## Будущие улучшения

- [ ] Поддержка snapshot версий (1.0-SNAPSHOT)
- [ ] Поддержка qualifier версий (1.0-alpha, 1.0-beta)
- [ ] Кэширование результатов дедупликации
- [ ] Проверка совместимости версий
- [ ] Опциональное логирование (verbose mode)

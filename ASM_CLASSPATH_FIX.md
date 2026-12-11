# Исправление NoClassDefFoundError и Module not found для ASM

## Проблемы

### Проблема 1: NoClassDefFoundError: org/objectweb/asm/ClassVisitor
При запуске Forge возникала ошибка:
```
java.lang.NoClassDefFoundError: org/objectweb/asm/ClassVisitor
Caused by: java.lang.ClassNotFoundException: org.objectweb.asm.ClassVisitor
```

**Причина:** ASM библиотеки не попадали в boot classpath (`-cp`), который требуется для `BootstrapLauncher` и `securejarhandler`.

### Проблема 2: Module org.objectweb.asm not found
После исправления проблемы 1 возникла новая ошибка:
```
Module org.objectweb.asm not found, required by org.spongepowered.mixin
```

**Причина:** BootstrapLauncher использует Java Module System (JPMS) и требует системные свойства `-DignoreList` и `-DmergeModules`, которые указывают какие jar'ы оставить в unnamed module. Без этих флагов он пытается загрузить все jar'ы как named modules, что вызывает конфликты.

## Корневые причины

### 1. Неправильная фильтрация путей на Windows
Старый фильтр искал ASM по паттернам:
```rust
lower.contains("/ow2/asm/") || lower.contains("\\ow2\\asm\\")
```

Но реальные пути на Windows могут содержать смешанные слэши:
```
C:\...\libraries\org\ow2\asm\asm\9.9\asm-9.9.jar
```

### 2. Пропуск ASM при скачивании
Forge installer указывает пустой URL для ASM (`downloads.artifact.url = ""`), из-за чего библиотека пропускалась как "embedded":
```rust
if url.is_empty() {
    println!("  ⏭️  Skipping embedded lib: {}", lib_name);
    continue;  // ❌ ASM не скачивался!
}
```

### 3. Отсутствие обязательных JPMS флагов
BootstrapLauncher требует:
- `-DignoreList=bootstraplauncher,securejarhandler,asm,...` — список jar'ов для unnamed module
- `-DmergeModules=jna-5.13.0.jar,...` — список модулей для объединения
- `-DlegacyClassPath.separator=;` (на Windows) — разделитель для legacyClassPath

Эти флаги должны парситься из `win_args.txt`, но если файл отсутствует или не содержит их — Forge падает.

### 4. Отсутствие диагностики
Не было предупреждений когда ASM не находился в classpath или когда отсутствовали обязательные -D флаги.

## Исправления

### ✅ Исправление 1: Нормализация путей перед фильтрацией
```rust
let is_asm = |p: &str| {
    let norm = p.replace('\\', "/").to_lowercase();
    norm.contains("/ow2/asm") || norm.contains("/asm-")
};
```

Теперь все пути нормализуются к Unix-стилю перед проверкой.

### ✅ Исправление 2: Расширенный паттерн для ASM
Добавлен паттерн `/asm-` для поиска всех ASM модулей:
- `asm-9.9.jar`
- `asm-commons-9.9.jar`
- `asm-tree-9.9.jar`
- `asm-analysis-9.9.jar`
- `asm-util-9.9.jar`

### ✅ Исправление 3: Принудительное скачивание ASM
```rust
if url.is_empty() {
    // Для ASM — принудительно скачиваем с Maven Central
    if lib_name.contains("ow2.asm") || lib_name.starts_with("org.ow2.asm") {
        println!("  🔧 ASM library {} has empty URL, will try Maven Central", lib_name);
        format!("https://repo1.maven.org/maven2/{}/{}/{}/{}", 
            group, artifact, version, jar_name
        )
    } else {
        println!("  ⏭️  Skipping embedded lib: {}", lib_name);
        continue;
    }
}
```

Теперь ASM скачивается с Maven Central даже если Forge installer не указал URL.

### ✅ Исправление 4: Обязательные JPMS флаги для BootstrapLauncher
```rust
// Проверяем что -DignoreList уже добавлен из win_args.txt
let has_ignore_list = args.iter().any(|a| a.starts_with("-DignoreList="));
if !has_ignore_list {
    println!("  ⚠️  -DignoreList not found in win_args.txt, adding default");
    args.push(
        "-DignoreList=bootstraplauncher,securejarhandler,asm,asm-commons,asm-tree,asm-util,asm-analysis,forgeAutoRenamingTool,installertools,binarypatcher,binpatch"
        .to_string()
    );
}

let has_merge_modules = args.iter().any(|a| a.starts_with("-DmergeModules="));
if !has_merge_modules {
    println!("  ⚠️  -DmergeModules not found in win_args.txt, adding default");
    args.push("-DmergeModules=jna-5.13.0.jar,jna-platform-5.13.0.jar".to_string());
}

// На Windows нужен явный разделитель для legacyClassPath
args.push(format!("-DlegacyClassPath.separator={}", cp_sep));
```

Теперь если `win_args.txt` отсутствует или не содержит эти флаги — они добавляются автоматически.

### ✅ Исправление 5: Диагностика
```rust
// Диагностика ASM в boot CP
if boot_jars.len() <= 2 {
    println!("  ⚠️  WARNING: ASM jars not found in boot CP! Forge will crash.");
    println!("  All classpath entries containing 'asm': {:?}",
        all_jars.iter().filter(|p| p.to_lowercase().contains("asm")).collect::<Vec<_>>());
}

// Диагностика -D флагов из win_args.txt
println!("  Parsed JVM args with -D flags: {:?}", 
    forge_jvm_args.iter()
        .filter(|a| a.starts_with("-DignoreList") || a.starts_with("-DmergeModules"))
        .collect::<Vec<_>>()
);
```

Теперь лаунчер предупредит если ASM не найден или если отсутствуют обязательные -D флаги.

## Результат

После исправлений boot classpath и JVM аргументы будут содержать:
```
Parsed JVM args with -D flags: ["-DignoreList=...", "-DmergeModules=..."]

Bootstrap CP (7+ jars):
  - bootstraplauncher-1.1.2.jar
  - securejarhandler-2.1.6.jar
  - asm-9.9.jar
  - asm-commons-9.9.jar
  - asm-tree-9.9.jar
  - asm-analysis-9.9.jar
  - asm-util-9.9.jar

JVM args:
  -DignoreList=bootstraplauncher,securejarhandler,asm,asm-commons,...
  -DmergeModules=jna-5.13.0.jar,jna-platform-5.13.0.jar
  -DlegacyClassPath.separator=;
  -DlegacyClassPath=<все остальные jar'ы>
  -cp <boot_jars>
```

И Forge запустится без ошибок `NoClassDefFoundError` и `Module not found`.

## Тестирование

1. Удалите старые ASM библиотеки и кэш:
   ```bash
   rm -rf ~/.minecraft/libraries/org/ow2/asm
   rm -rf ~/.minecraft/libraries/cpw/mods/bootstraplauncher
   ```

2. Пересоздайте Forge инстанс или переустановите Forge loader

3. Запустите игру — ASM должен скачаться и попасть в boot CP с правильными -D флагами

4. Проверьте логи на наличие:
   ```
   🔍 Found 5 ASM jars:
      - asm-9.9.jar
      - asm-commons-9.9.jar
      ...
   Parsed JVM args with -D flags: ["-DignoreList=...", "-DmergeModules=..."]
   Bootstrap CP (7 jars): [...]
   ```

## Связанные файлы

- `src-tauri/src/lib.rs`:
  - Функция `launch_game` (строки ~1970-2080) — добавление -D флагов и boot CP
  - Функция `install_forge_loader` (строки ~1460-1490) — скачивание ASM
  - Функция `parse_forge_win_args` (строки ~1548-1620) — парсинг win_args.txt

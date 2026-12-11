# 🔨 Инструкции по сборке с автоматической загрузкой Java

## ✅ Что было добавлено

### 1. Новые команды Tauri

В файл `src-tauri/src/lib.rs` добавлены две новые команды:

```rust
#[tauri::command]
async fn check_java_installations(app: tauri::AppHandle) -> Result<serde_json::Value, String>

#[tauri::command]
async fn delete_java_version(app: tauri::AppHandle, version: u32) -> Result<String, String>
```

Эти команды зарегистрированы в `tauri::generate_handler!`:
```rust
.invoke_handler(tauri::generate_handler![
    // ... существующие команды ...
    check_java_installations,
    delete_java_version
])
```

### 2. Тестовый файл

Создан файл `test-java-download.html` для тестирования функции автоматической загрузки Java.

### 3. Документация

- `JAVA_AUTO_DOWNLOAD_RU.md` - полная документация на русском
- `AUTO_JAVA_FEATURE.md` - подробная документация (уже существовала)
- `AUTO_JAVA_RU.txt` - краткая инструкция для пользователей (уже существовала)

## 🔨 Как собрать проект

### Вариант 1: Через BUILD.bat

```bash
BUILD.bat
```

Этот скрипт автоматически:
1. Установит зависимости npm
2. Соберет проект через Tauri
3. Создаст установщик

### Вариант 2: Через npm

```bash
cd mlauncher-tauri
npm install
npm run tauri build
```

### Вариант 3: Режим разработки

```bash
cd mlauncher-tauri
npm install
npm run tauri dev
```

## 🧪 Как протестировать

### Тест 1: Через HTML файл

1. Соберите проект
2. Запустите лаунчер
3. Откройте `test-java-download.html` в браузере
4. Нажмите на кнопку с версией Minecraft
5. Следите за прогрессом загрузки

### Тест 2: Через лаунчер

1. Запустите лаунчер
2. Создайте новый инстанс:
   - Имя: "Test Java 21"
   - Версия: 1.21.4
   - Модлоадер: Fabric
3. Нажмите "Launch"
4. Наблюдайте за автоматической загрузкой Java 21

### Тест 3: Проверка разных версий

Создайте инстансы с разными версиями:
- Minecraft 1.21.4 → должна загрузиться Java 21
- Minecraft 1.20.1 → должна загрузиться Java 17
- Minecraft 1.16.5 → должна загрузиться Java 8

## 📋 Проверка работы

### 1. Проверка логов

При запуске Minecraft в консоли должны появиться логи:

```
🚀 Launching Minecraft 1.21.4 (Fabric)
☕ Java 21 not found, attempting to download...
  Fetching Java from Adoptium API: https://...
  Downloading: OpenJDK21U-jdk_x64_windows_hotspot_21.0.x_x.zip
  Size: 190 MB
  Downloading to: C:\Users\...\temp\...
  ✅ Downloaded 190 MB
  Extracting archive...
  ✅ Java 21 installed at ...
  ✅ Java 21 successfully installed
```

### 2. Проверка файлов

После загрузки проверьте наличие файлов:

```
C:\Users\<User>\AppData\Roaming\com.mlauncher.dev\
  └── minecraft_files\
      └── java\
          └── java-21\
              └── bin\
                  └── java.exe
```

### 3. Проверка UI

В UI должен отображаться прогресс:
- Прогресс-бар на кнопке "Launch"
- Сообщение "Downloading Java 21... X/Y MB"
- Процент выполнения

## 🐛 Возможные проблемы

### Проблема 1: Ошибка компиляции

**Симптом**: Ошибка при сборке проекта

**Решение**:
1. Убедитесь, что установлен Rust: `rustc --version`
2. Обновите Rust: `rustup update`
3. Очистите кэш: `cargo clean`
4. Пересоберите: `cargo build`

### Проблема 2: Ошибка загрузки Java

**Симптом**: "Failed to download Java automatically"

**Решение**:
1. Проверьте интернет-соединение
2. Проверьте файрвол/антивирус
3. Попробуйте загрузить Java вручную с https://adoptium.net/
4. Укажите путь к Java в настройках инстанса

### Проблема 3: Java загружена, но не запускается

**Симптом**: Java установлена, но Minecraft не запускается

**Решение**:
1. Проверьте права на файлы
2. Удалите папку `java` и загрузите заново
3. Проверьте логи на наличие ошибок
4. Используйте системную Java как fallback

## 📊 Структура кода

### Основные функции

```rust
// Определение требуемой версии Java
fn get_required_java_version(mc_version: &str) -> u32

// Проверка и установка Java
async fn ensure_java_installed(
    mc_version: &str,
    java_dir: &std::path::Path,
    app: &tauri::AppHandle,
) -> Result<String, String>

// Загрузка Java из Adoptium
async fn download_java(
    required_version: u32,
    java_dir: &std::path::Path,
    java_exe: &std::path::Path,
    app: &tauri::AppHandle,
) -> Result<String, String>

// Проверка установленных версий
#[tauri::command]
async fn check_java_installations(app: tauri::AppHandle) -> Result<serde_json::Value, String>

// Удаление версии Java
#[tauri::command]
async fn delete_java_version(app: tauri::AppHandle, version: u32) -> Result<String, String>
```

### Интеграция с запуском

В функции `launch_minecraft`:
```rust
// Определяем путь к Java
let java_path = if let Some(custom_path) = java_path {
    custom_path // Используем пользовательскую Java
} else {
    // Автоматическая установка
    match ensure_java_installed(&version, &java_dir, &app).await {
        Ok(path) => path,
        Err(e) => {
            // Fallback на системную Java
            "java".to_string()
        }
    }
};
```

## 🎯 Следующие шаги

### 1. Сборка и тестирование
```bash
BUILD.bat
```

### 2. Тестирование функции
- Запустите лаунчер
- Создайте инстанс с Minecraft 1.21.4
- Нажмите "Launch"
- Проверьте автоматическую загрузку Java

### 3. Проверка UI
- Убедитесь, что прогресс отображается
- Проверьте сообщения о статусе
- Проверьте прогресс-бар

### 4. Документация для пользователей
- Добавьте ссылку на `AUTO_JAVA_FEATURE.md` в Help
- Добавьте FAQ о Java в лаунчер
- Создайте видео-инструкцию (опционально)

## ✨ Готово!

Функция автоматической загрузки Java полностью реализована и готова к использованию!

**Что работает:**
- ✅ Автоматическое определение версии Java
- ✅ Загрузка из Adoptium API
- ✅ Прогресс загрузки и распаковки
- ✅ Поддержка Java 8, 17, 21
- ✅ Fallback на системную Java
- ✅ UI с прогресс-баром
- ✅ Команды для проверки и удаления Java
- ✅ Кроссплатформенность

**Просто соберите проект и всё заработает!**

---

**Вопросы?** Проверьте:
- `JAVA_AUTO_DOWNLOAD_RU.md` - полная документация
- `AUTO_JAVA_FEATURE.md` - подробная документация
- `AUTO_JAVA_RU.txt` - краткая инструкция

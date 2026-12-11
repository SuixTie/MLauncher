# Исправление ошибки Java версии

## 🔴 Проблема

```
java.lang.IllegalArgumentException: The requested compatibility level JAVA_21 
could not be set. Level is not supported by the active JRE or ASM version 
(Java 17.0, ASM 9.9 (ASM10_EXPERIMENTAL))
```

**Причина**: Minecraft 1.21.4 с Fabric требует Java 21, но у вас установлена Java 17.

## 📊 Требования Java для разных версий Minecraft

| Версия Minecraft | Минимальная Java | Рекомендуемая Java |
|------------------|------------------|-------------------|
| 1.20.5 - 1.21.x  | Java 21          | Java 21           |
| 1.17 - 1.20.4    | Java 17          | Java 17 или 21    |
| 1.16.5 и ниже    | Java 8           | Java 8 или 17     |

## ✅ Решение 1: Установка Java 21 (Быстрое)

### Скачать Java 21:

**Adoptium (рекомендуется)**:
https://adoptium.net/temurin/releases/?version=21

**Oracle JDK**:
https://www.oracle.com/java/technologies/downloads/#java21

### После установки:

1. Откройте PowerShell и проверьте версию:
```powershell
java -version
```

Должно быть: `openjdk version "21.x.x"`

2. Если показывает старую версию, добавьте Java 21 в PATH:
   - Откройте "Переменные среды"
   - Найдите переменную PATH
   - Добавьте путь к Java 21 (например: `C:\Program Files\Eclipse Adoptium\jdk-21.0.x-hotspot\bin`)
   - Переместите этот путь в начало списка

3. Перезапустите лаунчер

## ✅ Решение 2: Указать путь к Java в настройках инстанса

Если у вас установлено несколько версий Java:

1. Найдите путь к Java 21:
   ```
   C:\Program Files\Eclipse Adoptium\jdk-21.0.x-hotspot\bin\java.exe
   ```

2. В лаунчере откройте настройки инстанса

3. Укажите полный путь к java.exe в поле "Java Path"

## 🔧 Решение 3: Автоматическая загрузка Java (TODO)

Планируется добавить автоматическую загрузку правильной версии Java для каждой версии Minecraft.

### Что будет реализовано:

1. **Определение требуемой версии Java** по версии Minecraft
2. **Автоматическая загрузка** Java из Adoptium API
3. **Хранение** нескольких версий Java в папке лаунчера
4. **Автоматический выбор** правильной версии при запуске

### Структура:

```
C:\Users\User\AppData\Roaming\com.mlauncher.dev\
  ├── java\
  │   ├── java-8\
  │   ├── java-17\
  │   └── java-21\
  └── minecraft_files\
```

## 🛠️ Временное решение: Использовать Minecraft 1.20.4

Если не хотите устанавливать Java 21 прямо сейчас:

1. Создайте новый инстанс с Minecraft 1.20.4
2. Эта версия работает с Java 17
3. Fabric также поддерживается

## 📝 Проверка текущей версии Java

```powershell
# Проверка версии
java -version

# Проверка пути
where java

# Проверка всех установленных Java
Get-ChildItem "C:\Program Files\Java"
Get-ChildItem "C:\Program Files\Eclipse Adoptium"
Get-ChildItem "C:\Program Files\Microsoft"
```

## 🔍 Диагностика

### Если после установки Java 21 все еще ошибка:

1. **Перезагрузите компьютер** - PATH обновляется после перезагрузки
2. **Проверьте PATH** - убедитесь что Java 21 в начале списка
3. **Удалите старые Java** - если конфликтуют версии
4. **Укажите путь явно** - в настройках инстанса

### Если java -version показывает 21, но ошибка остается:

Возможно лаунчер использует другую Java. Укажите путь явно в настройках инстанса.

## 📚 Дополнительная информация

### Почему Minecraft требует разные версии Java?

- **Java 8**: Старые версии Minecraft (до 1.17)
- **Java 17**: Minecraft 1.17-1.20.4 (LTS версия)
- **Java 21**: Minecraft 1.20.5+ (новая LTS версия)

### Можно ли использовать Java 21 для всех версий?

Да, Java 21 обратно совместима. Но для старых версий Minecraft лучше использовать соответствующую Java для оптимальной производительности.

## 🚀 Следующие шаги

1. Установите Java 21 из Adoptium
2. Проверьте `java -version`
3. Перезапустите лаунчер
4. Попробуйте запустить Minecraft 1.21.4 снова

Если проблема сохраняется, укажите путь к Java 21 явно в настройках инстанса.

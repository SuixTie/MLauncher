# 🔧 Исправление проблемы с "unknown" модами

## Проблема
Моды Sodium и Iris показываются как "unknown" и "Manually added file" вместо правильного определения через API Modrinth.

## Выявленные причины

### 1. Неточная логика поиска известных модов
- Функция `searchModByFilename` использовала простой `includes()` для поиска
- Это приводило к ложным срабатываниям и пропускам
- Например, "iris-fabric-1.8.8+mc1.21.4.jar" не находил "iris"

### 2. Проблемы с извлечением имени мода
- Регулярные выражения не учитывали все варианты именования
- Не обрабатывались файлы с loader в середине имени
- Например: "sodium-fabric-0.6.13+mc1.21.4.jar" → "sodium-fabric-0.6.13"

### 3. Неправильное определение loader
- Всегда использовался первый элемент из `matchedItem.loaders`
- Если API не возвращал loader или возвращал пустой массив, ставился "unknown"
- Не использовалась информация из имени файла

## Реализованные исправления

### 1. Улучшена логика поиска известных модов

**Было:**
```typescript
if (filenameLower.includes(key)) {
  // Простая проверка вхождения
}
```

**Стало:**
```typescript
const patterns = [
  new RegExp(`^${key}[-_]`, 'i'), // Начинается с имени мода
  new RegExp(`[-_]${key}[-_]`, 'i'), // Содержит имя мода между разделителями
  new RegExp(`^${key}\\d`, 'i'), // Начинается с имени мода + цифра
  new RegExp(`${key}[-_]fabric`, 'i'), // Имя мода + fabric
  new RegExp(`${key}[-_]forge`, 'i'), // Имя мода + forge
];

const matches = patterns.some(pattern => pattern.test(filenameLower));
```

### 2. Улучшено извлечение имени мода

**Добавлены новые паттерны:**
```typescript
.replace(/[-_]fabric[-_]?\d+\.\d+.*$/i, '') // Убираем fabric + версия minecraft
.replace(/[-_]forge[-_]?\d+\.\d+.*$/i, '') // Убираем forge + версия minecraft
.replace(/[-_]neoforge[-_]?\d+\.\d+.*$/i, '') // Убираем neoforge + версия minecraft
.replace(/[-_]quilt[-_]?\d+\.\d+.*$/i, '') // Убираем quilt + версия minecraft
```

### 3. Умное определение loader

**Новая логика:**
```typescript
// Определяем loader более умно
let detectedLoader = 'unknown';

// Сначала пробуем из API данных
if (matchedItem.loaders && matchedItem.loaders.length > 0) {
  detectedLoader = matchedItem.loaders[0];
}

// Если loader все еще unknown, пытаемся определить из имени файла
if (detectedLoader === 'unknown') {
  const filenameLower = filename.toLowerCase();
  if (filenameLower.includes('fabric')) {
    detectedLoader = 'fabric';
  } else if (filenameLower.includes('forge')) {
    detectedLoader = 'forge';
  } else if (filenameLower.includes('neoforge')) {
    detectedLoader = 'neoforge';
  } else if (filenameLower.includes('quilt')) {
    detectedLoader = 'quilt';
  } else if (selInst?.loader) {
    // Используем loader инстанса как fallback
    detectedLoader = selInst.loader;
  }
}
```

### 4. Создан тестовый инструмент
- `test-mod-search.html` - для тестирования поиска модов
- Проверка известных модов по паттернам
- Массовое тестирование популярных модов

## Тестирование исправлений

### Шаг 1: Откройте тестовую страницу
1. Запустите лаунчер: `npm run tauri dev`
2. Откройте `test-mod-search.html`
3. Нажмите "Тест известных модов"

### Шаг 2: Проверьте конкретные файлы
Протестируйте эти файлы:
- `sodium-fabric-0.6.13+mc1.21.4.jar` → должен найти "Sodium"
- `iris-fabric-1.8.8+mc1.21.4.jar` → должен найти "Iris Shaders"
- `lithium-fabric-mc1.21.4-0.13.1.jar` → должен найти "Lithium"

### Шаг 3: Проверьте в лаунчере
1. Очистите кеш синхронизации:
   ```javascript
   // В консоли браузера
   sessionStorage.removeItem('lastModsSync');
   ```
2. Перезапустите лаунчер
3. Проверьте, что моды теперь показываются правильно

## Ожидаемые результаты

### ✅ До исправления:
```
SO  sodium fabric 0.6.13+mc1.21.4
    Manually added file
    unknown
```

### ✅ После исправления:
```
SO  Sodium
    A modern rendering engine for Minecraft
    fabric
```

### ✅ Для Iris:
```
IR  Iris Shaders
    A modern shaders mod for Minecraft
    fabric
```

## Дополнительные улучшения

### 1. Расширен список известных модов
Добавлены популярные моды:
- sodium, lithium, phosphor, starlight
- iris, indium, modmenu
- fabric-api, cloth-config, architectury
- jei, rei, emi, jade

### 2. Улучшено логирование
- Подробные логи процесса поиска
- Информация о найденных паттернах
- Детали определения loader

### 3. Fallback механизмы
- Если API не работает, используется имя файла
- Если loader не определен, используется loader инстанса
- Graceful degradation для неизвестных модов

## Устранение неполадок

### Если моды все еще показываются как "unknown":

1. **Очистите кеш:**
   ```javascript
   sessionStorage.removeItem('lastModsSync');
   localStorage.clear();
   ```

2. **Проверьте интернет-соединение:**
   - API Modrinth должен быть доступен
   - Проверьте в тестовой странице

3. **Проверьте имена файлов:**
   - Файлы должны содержать имя мода
   - Используйте стандартные форматы именования

4. **Перезапустите лаунчер:**
   - Синхронизация выполнится заново
   - Новая логика будет применена

## Заключение

Исправления решают основные проблемы с определением модов:

1. **Точный поиск** - улучшенные паттерны для известных модов
2. **Умное извлечение имен** - лучшая обработка имен файлов
3. **Правильный loader** - определение из файла и API
4. **Надежные fallback** - graceful degradation

Теперь популярные моды как Sodium и Iris должны правильно определяться и показываться с корректной информацией вместо "unknown".
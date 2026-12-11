# Шаги для отладки проблемы со скачиванием модов

## Шаг 1: Пересоберите приложение

```bash
cd mlauncher-tauri
npm run tauri dev
```

Дождитесь полной пересборки Rust кода.

## Шаг 2: Откройте DevTools

В запущенном приложении нажмите `F12` или `Ctrl+Shift+I`

## Шаг 3: Проверьте сохранение buildPath

1. Откройте инстанс для редактирования
2. Установите buildPath (например: `C:\Games\Minecraft`)
3. Нажмите Save
4. В консоли должны появиться логи:
   ```
   Creating build folders for: [имя инстанса] at: C:\Games\Minecraft
   Instance folder path: C:\Games\Minecraft\[имя инстанса]
   Instance folder exists: false
   Instance folder created
   ✅ Build folders created: {...}
   Saving instance with form: {...}
   ```

5. Проверьте, что в логе `form` содержит правильный `buildPath`

## Шаг 4: Тест скачивания через тестовую страницу

1. Откройте в приложении файл `test-download-mod.html`
2. Заполните поля:
   - URL: `https://cdn.modrinth.com/data/AANobbMI/versions/mc1.20.1-0.5.3/sodium-fabric-mc1.20.1-0.5.3.jar`
   - Instance ID: `1` (или ID вашего инстанса)
   - Instance Name: имя вашего инстанса (ВАЖНО!)
   - Mod Type: `mod`
   - Filename: `sodium-fabric-mc1.20.1-0.5.3.jar`
   - Build Path: ваш путь (например `C:\Games\Minecraft`)

3. Нажмите "Test Download"
4. Проверьте логи в окне и в терминале

## Шаг 5: Проверьте логи в терминале

В терминале где запущен `npm run tauri dev` должны появиться:

```
🔽 Starting download_mod
  URL: https://...
  Instance ID: 1
  Instance Name: TestInstance
  Mod Type: mod
  Filename: sodium-fabric-mc1.20.1-0.5.3.jar
  Build Path: Some("C:\\Games\\Minecraft")
  Instance dir: "C:\\Games\\Minecraft\\TestInstance"
  Target dir: "C:\\Games\\Minecraft\\TestInstance\\mods"
  Directory created/verified
  Downloading file...
  Response received, reading bytes...
  Downloaded 123456 bytes
  Saving to: "C:\\Games\\Minecraft\\TestInstance\\mods\\sodium-fabric-mc1.20.1-0.5.3.jar"
✅ Download complete: C:\Games\Minecraft\TestInstance\mods\sodium-fabric-mc1.20.1-0.5.3.jar
```

## Шаг 6: Проверьте файловую систему

Откройте папку, указанную в логе "Saving to:" и проверьте, есть ли там jar файл.

## Шаг 7: Попробуйте скачать мод через UI

1. Выберите инстанс с buildPath
2. Перейдите в Mods
3. Откройте детали мода
4. Нажмите Install
5. Проверьте логи в консоли браузера:
   ```
   📦 Starting mod installation...
   🏗️ Instance ID: 1
   🏗️ Instance Name: TestInstance
   🏗️ Instance buildPath: C:\Games\Minecraft
   🔍 Active version: {...}
   📄 Primary file: {...}
   🔗 Download URL: https://...
   📝 Filename: sodium-1.20.1.jar
   🚀 Invoking download_mod with params: {...}
   ✅ File downloaded to: C:\Games\Minecraft\TestInstance\mods\sodium-1.20.1.jar
   ```

## Возможные проблемы

### Проблема: "Instance Name" пустое или undefined

**Причина:** Инстанс не имеет имени или имя не сохранилось
**Решение:** Проверьте, что у инстанса есть имя в настройках

### Проблема: buildPath = null в логах

**Причина:** buildPath не сохранился в store
**Решение:** 
1. Откройте DevTools
2. В консоли выполните: `localStorage.getItem('mlauncher-storage')`
3. Найдите ваш инстанс и проверьте, есть ли у него поле `buildPath`
4. Если нет - пересохраните инстанс с buildPath

### Проблема: "Failed to create directory" или "Failed to write file"

**Причина:** Нет прав на запись
**Решение:** 
1. Проверьте права доступа к папке
2. Попробуйте запустить приложение от имени администратора
3. Проверьте, что путь существует и доступен

### Проблема: Файл скачивается, но в неправильную папку

**Причина:** Несоответствие имени инстанса
**Решение:** Убедитесь, что имя инстанса в store совпадает с именем папки

## Что отправить для диагностики

Если проблема не решается, отправьте:

1. Логи из консоли браузера (DevTools)
2. Логи из терминала (где запущен npm run tauri dev)
3. Содержимое localStorage: `localStorage.getItem('mlauncher-storage')`
4. Скриншот настроек инстанса (где указан buildPath)
5. Список файлов в папке buildPath

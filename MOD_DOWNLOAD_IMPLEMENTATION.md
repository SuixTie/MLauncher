# Реализация скачивания модов

## Что было сделано

### 1. Backend (Rust)
Добавлены две новые команды в `src-tauri/src/lib.rs`:

- `download_mod` - скачивает файл мода и сохраняет в соответствующую папку инстанса
  - Параметры: url, instance_id, mod_type, filename
  - Создает папки: `mods/`, `resourcepacks/`, `shaderpacks/`
  - Возвращает путь к сохраненному файлу

- `delete_mod` - удаляет файл мода из папки инстанса
  - Параметры: instance_id, mod_type, filename

### 2. Frontend (TypeScript)

#### Store (`src/store.ts`)
Обновлен интерфейс `Mod`:
```typescript
export interface Mod {
  id: string; 
  name: string; 
  type?: string; 
  loader?: string;
  iconUrl?: string; 
  desc?: string; 
  ver?: string; 
  dl?: string; 
  r?: string;
  filename?: string;      // Новое поле
  downloadUrl?: string;   // Новое поле
}
```

#### ModDetailPage (`src/components/ModDetailPage.tsx`)
Обновлены функции установки:

1. `toggleInstall()` - основная кнопка установки
   - Получает URL и имя файла из активной версии
   - Вызывает Tauri команду `download_mod`
   - Сохраняет информацию о файле в store
   - При удалении вызывает `delete_mod`

2. `installVersion()` - установка из раздела Changelog
   - Аналогичная логика с реальным скачиванием

3. `installVer()` - установка из раздела Versions
   - Аналогичная логика с реальным скачиванием

## Структура папок

Файлы сохраняются в:
```
{app_data_dir}/instances/{instance_id}/
  ├── mods/           - моды (.jar)
  ├── resourcepacks/  - ресурспаки (.zip)
  └── shaderpacks/    - шейдеры (.zip)
```

## Как это работает

1. Пользователь нажимает "Install" на странице мода
2. Система получает информацию о файле из API Modrinth
3. Вызывается Rust команда `download_mod` с URL и параметрами
4. Файл скачивается и сохраняется в нужную папку
5. Информация о моде (включая filename) сохраняется в store
6. При удалении мода файл удаляется из папки

## Сборка

Для применения изменений нужно пересобрать приложение:

```bash
cd mlauncher-tauri
npm run tauri build
# или для разработки
npm run tauri dev
```

## Примечания

- ModsPage (быстрая установка) пока не скачивает файлы, только добавляет в список
- Реальное скачивание происходит только через ModDetailPage где есть полная информация о версиях
- Файлы скачиваются с официального CDN Modrinth
- При переключении версий старый файл удаляется, новый скачивается

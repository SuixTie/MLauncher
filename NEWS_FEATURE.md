# Minecraft News Feature

## Что добавлено

Создана функция для получения новостей Minecraft с официального сайта minecraft.net.

## Файлы

### Backend (Rust)
- `src-tauri/Cargo.toml` - добавлены зависимости: `reqwest`, `scraper`, `chrono`
- `src-tauri/src/lib.rs` - добавлена команда `fetch_minecraft_news`

### Frontend (TypeScript/React)
- `src/types/news.ts` - TypeScript типы и функция для вызова команды
- `src/components/NewsPanel.tsx` - React компонент для отображения новостей
- `src/styles/globals.css` - стили для панели новостей

### Тестирование
- `test-news-command.html` - HTML страница для тестирования команды

## Как использовать

### 1. Установить зависимости

```bash
cd mlauncher-tauri/src-tauri
cargo build
```

### 2. Тестирование

Запустите приложение и откройте `test-news-command.html` в окне Tauri:

```bash
npm run dev
```

Или используйте в React компонентах:

```tsx
import NewsPanel from './components/NewsPanel';

function App() {
  return (
    <div>
      <NewsPanel />
    </div>
  );
}
```

### 3. Использование в коде

```typescript
import { fetchMinecraftNews } from './types/news';

async function loadNews() {
  try {
    const articles = await fetchMinecraftNews();
    console.log('Fetched articles:', articles);
  } catch (error) {
    console.error('Error:', error);
  }
}
```

## Структура данных

```typescript
interface MinecraftArticle {
  title: string;           // Заголовок статьи
  url: string;             // Ссылка на статью
  image_url?: string;      // URL изображения (опционально)
  description?: string;    // Описание (опционально)
  date?: string;           // Дата публикации (опционально)
}
```

## Примечания

- Функция парсит HTML страницу https://www.minecraft.net/en-us/articles
- Работает без API ключей
- Обходит CORS ограничения благодаря Rust backend
- Кэширование можно добавить позже для оптимизации

## Возможные улучшения

1. Добавить кэширование результатов
2. Добавить фильтрацию по категориям
3. Добавить пагинацию
4. Сохранять прочитанные статьи
5. Добавить уведомления о новых статьях

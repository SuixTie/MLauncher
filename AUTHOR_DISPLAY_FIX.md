# Исправление отображения авторов и организаций

## Что было исправлено

### 1. Карточки модов (ModCard в UI.tsx)
**Проблема:** В карточках модов всегда отображался `author`, даже если у мода есть организация

**Решение:** 
- Теперь если есть `organization`, показывается она вместо `author`
- Если нет `author`, но есть `organization`, показывается `organization`
- Приоритет: `organization` > `author`

```tsx
// Было:
by {item.author}

// Стало:
by {item.organization || item.author}
```

### 2. Страница деталей мода (ModDetailPage.tsx)

**Проблема 1:** Авторы не отображались вообще, хотя данные загружались в `projectMembers`

**Решение:**
- Используем данные из `projectMembers.authors` для отображения создателей
- Если авторов несколько, показываем "Creators" вместо "Creator"
- Все авторы отображаются через запятую

**Проблема 2:** Если у мода есть организация, должны отображаться и авторы, и организация

**Решение:**
- Теперь показываются оба поля:
  - **Creator(s):** список авторов
  - **Organization:** название организации
- Приоритет данных: `projectMembers` (из API) > `detailItem` (из кэша)

### 3. Улучшения отображения

**Увеличена ширина для поля Creator:**
- Было: `maxWidth: 130px`
- Стало: `maxWidth: 180px` для Creator(s)
- Позволяет отображать несколько имен

**Добавлен перенос строк:**
- `whiteSpace: "normal"` для Creator(s)
- Несколько авторов могут переноситься на новую строку

**Добавлен title атрибут:**
- При наведении показывается полный список авторов
- Полезно если имена длинные и обрезаются

## Порядок приоритета данных

### В карточках модов:
1. `item.organization` (если есть)
2. `item.author` (если нет организации)

### На странице деталей:

**Для авторов:**
1. `projectMembers.authors` (данные из API /members)
2. `detailItem.author` (fallback из кэша)

**Для организации:**
1. `projectMembers.organization` (данные из API /members)
2. `detailItem.organization` (fallback из кэша)

## Примеры

### Мод с организацией
**Карточка:**
```
by Modrinth
```

**Страница деталей:**
```
Creators:     username1, username2
Organization: Modrinth
```

### Мод без организации
**Карточка:**
```
by jellysquid3
```

**Страница деталей:**
```
Creator: jellysquid3
```

### Мод с несколькими авторами
**Страница деталей:**
```
Creators: author1, author2, author3
```

## Техническая информация

### Загрузка данных об авторах

В `ModDetailPage.tsx` данные загружаются из API при открытии страницы:

```typescript
const membersResp = await fetch(`${CDN_API}/project/${detailItem.id}/members`);
const members = await membersResp.json();

// Извлекаем авторов
const authors: string[] = [];
for (const m of members) {
  if (m.user?.username) {
    authors.push(m.user.username);
  }
}

// Ищем организацию
let orgName: string | null = null;
if (data.organization && m.role === 'Organization') {
  orgName = m.user?.username;
}
```

### Fallback для организаций

Если организация не найдена в `/members`, используется дополнительный запрос к API поиска:

```typescript
const searchResp = await fetch(
  `${CDN_API}/search?limit=1&facets=...&project_id=${detailItem.id}`
);
const hit = searchData.hits?.[0];
if (hit?.organization) {
  orgName = hit.organization;
}
```

## Тестирование

Проверьте следующие сценарии:

1. **Моды с организацией** (например, Sodium от CaffeineMC):
   - В карточке должна показываться организация
   - На странице деталей - и авторы, и организация

2. **Моды без организации** (например, JEI):
   - В карточке должен показываться автор
   - На странице деталей - только автор

3. **Моды с несколькими авторами**:
   - Все авторы должны отображаться через запятую
   - Label должен быть "Creators" во множественном числе

4. **Длинные имена авторов**:
   - Должен работать перенос строк
   - При наведении показывается полный текст в tooltip

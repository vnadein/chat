# MCP Configuration для Jimmix Messenger

## Что такое MCP?

**MCP (Model Context Protocol)** — стандартный протокол для подключения внешних инструментов и ресурсов к AI-агентам. Плагины MCP работают как отдельные процессы и предоставляют:

- **Tools** — функции для вызова (чтение БД, автоматизация браузера, Git)
- **Resources** — источники данных (файлы, базы данных)
- **Prompts** — шаблоны промптов для типовых задач

## Установленные плагины

### 1. SQLite MCP (`egoist-sqlite-mcp`)

**Назначение:** Прямой доступ к SQLite базе данных мессенджера

**Конфигурация:**
```json
{
  "command": "npx",
  "args": ["-y", "@egoist/sqlite-mcp"],
  "env": {
    "DATABASE_URL": "file:./data/peers.db"
  }
}
```

**Возможности:**
- ✅ SQL запросы к таблице peers, contacts, groups
- ✅ Просмотр схемы базы данных
- ✅ Управление контактами и группами напрямую
- ✅ Отладка и анализ данных

**Примеры использования:**
```sql
-- Посмотреть всех зарегистрированных пользователей
SELECT * FROM peers;

-- Проверить контактные запросы
SELECT * FROM contact_requests WHERE status = 'pending';

-- Посмотреть группы
SELECT * FROM groups;
```

---

### 2. Playwright MCP (`microsoft-playwright-mcp`)

**Назначение:** Автоматизация браузера для тестирования UI мессенджера

**Конфигурация:**
```json
{
  "command": "npx",
  "args": ["-y", "@microsoft/playwright-mcp@latest"]
}
```

**Возможности:**
- ✅ Автоматическое тестирование UI компонентов
- ✅ Проверка flow добавления контактов
- ✅ Тестирование WebRTC соединений
- ✅ Скриншоты для отладки
- ✅ Генерация тестового кода

**Примеры использования:**
```
- "Протестируй flow добавления контакта по username"
- "Проверь что sidebar отображает контакты корректно"
- "Сделай скриншот chat-window и покажи состояние"
```

---

## Как использовать

### Для AI-агентов

После конфигурации `mcp.json` AI-агент (Claude Code, Cursor, Qwen Code) автоматически получает доступ к инструментам:

1. **SQLite MCP:**
   - Задавай вопросы о данных в БД
   - Анализируй состояние контактов
   - Отлаживай проблемы с синхронизацией

2. **Playwright MCP:**
   - Запускай UI тесты
   - Проверяй работу новых функций
   - Отлаживай проблемы с рендерингом

### Ручной запуск

Можно запустить MCP серверы отдельно:

```bash
# SQLite MCP
DATABASE_URL="file:./data/peers.db" npx -y @egoist/sqlite-mcp

# Playwright MCP
npx -y @microsoft/playwright-mcp@latest
```

---

## Безопасность

⚠️ **Важно:**

- MCP серверы имеют доступ к локальной файловой системе
- SQLite MCP может читать/изменять базу данных мессенджера
- Playwright MCP контролирует браузер
- Настрой `autoApprove` для ограничения опасных операций

---

## Добавление новых плагинов

Для поиска и установки новых плагинов:

```bash
# Поиск
npx -y @lobehub/market-cli mcp search --q "ключевое слово"

# Просмотр деталей
npx -y @lobehub/market-cli mcp view <plugin-id>

# Добавь в mcp.json после выбора
```

---

## Агенты

Для регистрации собственного агента в Marketplace:

```bash
npx -y @lobehub/market-cli register \
  --name "Agent Name" \
  --description "Description" \
  --source "platform"
```

---

## Ресурсы

- [LobeHub MCP Marketplace](https://lobehub.com/mcp/)
- [MCP Specification](https://modelcontextprotocol.io/)
- [SQLite MCP Docs](https://github.com/egoist/sqlite-mcp)
- [Playwright MCP Docs](https://github.com/microsoft/playwright-mcp)

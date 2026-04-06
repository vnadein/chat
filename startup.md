# Jimmix — Encrypted Messenger

## Архитектура

```
Browser A                     server.ts (Node.js)            Browser B
─────────────────────         ──────────────────────         ─────────────────────
WebSocket (ws://.../ws) ────► WebSocket signaling hub ◄──── WebSocket
  join / offer / ICE          (in-memory peer registry)      join / answer / ICE
                                     │
                    WebRTC offer/answer/ICE exchanged once
                                     │
Browser A ◄═══════════════ DataChannel (P2P) ═══════════════► Browser B
           AES-256-GCM encrypted messages / file chunks
```

**Стек:**
- **Сигналинг**: постоянный WebSocket `/ws` — один процесс `server.ts` рядом с Next.js
- **P2P транспорт**: WebRTC DataChannel с STUN серверами Google (+ опциональный TURN)
- **Шифрование**: ECDH P-256 для обмена ключами + AES-256-GCM для каждого сообщения
- **Хранение истории**: IndexedDB в браузере (локально, не на сервере)
- **Файлы**: До 50 МБ, chunked transfer 16 KB, зашифрованы побайтово

---

## Быстрый старт (локально)

### Требования
- Node.js 18+
- pnpm (рекомендуется) или npm

### Установка и запуск

```bash
# 1. Установить зависимости
pnpm install

# 2. Запустить (server.ts запускает Next.js + WebSocket на одном порту)
pnpm dev

# 3. Открыть в браузере
open http://localhost:3000
```

В консоли вы увидите:
```
[server] Ready on http://localhost:3000 (dev)
[signal] WebSocket signaling active at ws://...:3000/ws
```

### Тестирование чата между двумя пользователями

1. Откройте `http://localhost:3000` в **двух разных браузерах** (Chrome + Firefox)
2. В каждом введите имя пользователя и нажмите **"Start Messaging"**
3. Оба пользователя появятся в боковой панели автоматически (через WebSocket)
4. Нажмите на имя собеседника → кнопка **"Connect"**
5. Как только статус покажет **"Connected · Encrypted"** — можно писать

> Сигналинг (offer/answer/ICE) проходит через сервер однократно.
> Все сообщения идут **напрямую P2P** через зашифрованный DataChannel.
> Сервер не видит содержимое переписки.

---

## Тестирование в локальной сети (разные устройства)

```bash
# Узнать IP машины
ip addr show        # Linux / macOS
ipconfig            # Windows

# Сервер слушает 0.0.0.0 по умолчанию — дополнительных флагов не нужно
pnpm dev

# На втором устройстве открыть:
http://192.168.X.X:3000
```

---

## Глобальный деплой — Railway (рекомендуется)

Railway — единственный хостинг с поддержкой постоянных WebSocket-процессов на бесплатном/дешёвом тарифе.

```
1. railway.app → New Project → Deploy from GitHub
2. Подключить репозиторий
3. Settings → Deploy:
     Build Command:  pnpm install && pnpm build
     Start Command:  pnpm start
4. Получить URL: https://jimmix-xxx.up.railway.app
```

WebSocket автоматически будет работать по `wss://jimmix-xxx.up.railway.app/ws`.
Переменные окружения можно задать в Railway Dashboard → Variables.

---

## Глобальный деплой — Render

```
1. render.com → New Web Service → Connect GitHub repo
2. Build Command:  pnpm install && pnpm build
3. Start Command:  pnpm start
4. Получить URL: https://jimmix-xxx.onrender.com
```

> На бесплатном тарифе сервис "засыпает" после 15 мин простоя (первый запрос медленный).
> Платный тариф $7/мес — без ограничений.

---

## Глобальный деплой — VPS (DigitalOcean / Hetzner / Timeweb)

```bash
# На сервере (Ubuntu 22+)
git clone <your-repo-url> /opt/jimmix
cd /opt/jimmix
pnpm install
pnpm build

# Запустить через PM2 (автозапуск при перезагрузке)
npm i -g pm2
pm2 start "pnpm start" --name jimmix
pm2 save && pm2 startup

# Nginx reverse proxy с WebSocket поддержкой
# /etc/nginx/sites-available/jimmix
server {
    listen 80;
    server_name your-domain.com;

    location / {
        proxy_pass         http://localhost:3000;
        proxy_http_version 1.1;
        # Обязательно для WebSocket upgrade:
        proxy_set_header   Upgrade    $http_upgrade;
        proxy_set_header   Connection "upgrade";
        proxy_set_header   Host       $host;
        proxy_set_header   X-Real-IP  $remote_addr;
        proxy_read_timeout 86400s;
    }
}

# Включить HTTPS (Let's Encrypt)
sudo certbot --nginx -d your-domain.com
```

---

## Почему не Vercel?

Vercel использует serverless Edge Functions — процесс завершается после каждого HTTP-запроса.
WebSocket требует **постоянного процесса**, что несовместимо с serverless-моделью Vercel.
Используйте Railway, Render, Fly.io или любой VPS.

---

## Переменные окружения

| Переменная | Описание | По умолчанию |
|---|---|---|
| `PORT` | Порт сервера | `3000` |
| `HOSTNAME` | Адрес прослушивания | `0.0.0.0` |
| `NODE_ENV` | `production` или `development` | `development` |
| `NEXT_PUBLIC_SIGNAL_URL` | URL WebSocket сервера | авто (`ws(s)://window.location.host/ws`) |
| `NEXT_PUBLIC_TURN_URL` | TURN-сервер (для строгого NAT) | — |
| `NEXT_PUBLIC_TURN_USER` | TURN логин | — |
| `NEXT_PUBLIC_TURN_PASS` | TURN пароль | — |

`NEXT_PUBLIC_SIGNAL_URL` нужен только если WebSocket-сервер отдельно от фронтенда.

---

## Настройка TURN-сервера

STUN (Google) работает для 80% соединений. Для мобильных сетей и корпоративных файрволов нужен TURN.

### Бесплатно через Metered.ca (500 GB/мес)

```
1. Зарегистрироваться: metered.ca/turn-server
2. Создать TURN приложение → скопировать credentials
3. Добавить переменные окружения:
   NEXT_PUBLIC_TURN_URL=turn:openrelay.metered.ca:80
   NEXT_PUBLIC_TURN_USER=<username>
   NEXT_PUBLIC_TURN_PASS=<credential>
```

### Свой COTURN (Ubuntu)

```bash
sudo apt install coturn
sudo nano /etc/turnserver.conf
```
```ini
listening-port=3478
fingerprint
lt-cred-mech
user=jimmix:StrongPassword123
realm=your-domain.com
total-quota=100
```
```bash
sudo systemctl enable coturn && sudo systemctl start coturn
```

---

## Структура проекта

```
server.ts                     — кастомный HTTP + WebSocket сервер (точка входа)
app/
  page.tsx                    — точка входа React, MessengerProvider
components/
  messenger/
    onboarding.tsx            — экран входа (выбор имени)
    sidebar.tsx               — список пиров, поиск, статус
    chat-window.tsx           — окно чата, отправка файлов
    message-bubble.tsx        — пузырьки сообщений
    messenger-layout.tsx      — responsive layout
    empty-state.tsx           — заглушка когда чат не выбран
lib/
  crypto.ts                   — ECDH P-256 + AES-256-GCM (Web Crypto API)
  history.ts                  — IndexedDB хранилище сообщений
  peer.ts                     — WebRTC + WebSocket signaling менеджер
  messenger-store.tsx         — React Context + state
```

---

## Безопасность

| Что защищено | Как |
|---|---|
| Содержимое сообщений | AES-256-GCM, ключ никогда не покидает браузер |
| Обмен ключами | ECDH P-256, новый ключ на каждую сессию |
| Файлы | Шифруются целиком до отправки первого байта |
| История | IndexedDB в браузере пользователя |
| Что видит сервер | peerId, alias, время онлайн, SDP-handshake |

---

## Устранение неполадок

| Проблема | Причина | Решение |
|---|---|---|
| Пиры не появляются | WebSocket не подключился | DevTools → Network → WS → проверить `/ws` соединение |
| "Connect" зависает | STUN не работает (строгий NAT) | Добавить TURN через env vars |
| WebSocket 404 | Сервер запущен через `next dev` напрямую | Запускать только через `pnpm dev` (использует `server.ts`) |
| Файл не передаётся | DataChannel закрыт | Переподключиться к собеседнику |
| Соединение рвётся | Нет heartbeat / процесс упал | Проверить PM2 / Railway логи |
| wss:// не работает | Nginx не пробрасывает Upgrade | Добавить `proxy_set_header Upgrade $http_upgrade` |

---

## Протокол сообщений (для разработчиков)

### WebSocket signaling (client ↔ server)
```json
{ "type": "join",   "peerId": "peer-abc123", "alias": "Alice", "publicKey": "..." }
{ "type": "ping",   "peerId": "peer-abc123" }
{ "type": "leave",  "peerId": "peer-abc123" }
{ "type": "offer",  "to": "peer-xyz", "from": "peer-abc123", "sdp": "..." }
{ "type": "answer", "to": "peer-xyz", "from": "peer-abc123", "sdp": "..." }
{ "type": "ice",    "to": "peer-xyz", "from": "peer-abc123", "candidate": {...} }

{ "type": "peers",    "peers": [{ "peerId": "...", "alias": "...", "publicKey": "..." }] }
{ "type": "announce", "peerId": "...", "alias": "...", "publicKey": "..." }
{ "type": "leave",    "peerId": "..." }
{ "type": "pong" }
```

### WebRTC DataChannel (end-to-end зашифровано)
```json
{ "type": "hello",     "publicKey": "<base64 SPKI ECDH P-256>" }
{ "type": "msg",       "id": "uuid", "ts": 1234567890, "payload": "<base64 AES-GCM>" }
{ "type": "ack",       "id": "uuid" }
{ "type": "file-meta", "id": "uuid", "fileName": "photo.jpg", "fileSize": 102400, "fileMimeType": "image/jpeg", "ts": 1234567890 }
// Бинарные фреймы: [36 байт ID в UTF-8][данные чанка]
{ "type": "file-done", "id": "uuid" }
```

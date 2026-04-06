# P2P Архитектура Jimmix Messenger

## Обзор

Jimmix — это полностью децентрализованный P2P мессенджер с end-to-end шифрованием. Сервер выполняет **только** роль сигнального сервера для установления WebRTC соединений.

## Архитектура

```
┌─────────────┐         ┌──────────────┐         ┌─────────────┐
│   Client A  │◄───────►│  Signaling   │◄───────►│   Client B  │
│  (Next.js)  │  WebSocket│   Server    │  WebSocket│  (Next.js)  │
│             │         │  (Node.js)   │         │             │
└──────┬──────┘         └──────────────┘         └──────┬──────┘
       │                                                │
       │◄────────────── WebRTC DataChannel ─────────────►│
       │              (прямое соединение)                │
       │                                                │
       │  • Текст (AES-256-GCM)                         │
       │  • Файлы (чанки по 16KB)                       │
       │  • История синхронизируется при подключении    │
       └────────────────────────────────────────────────┘
```

## Компоненты

### 1. Signaling Server (`server.ts`)

**Роль:** Только для обмена метаданными WebRTC (SDP, ICE кандидаты)

**Функции:**
- Поддержание списка подключенных пользователей (`userId -> socket`)
- Ретрансляция сигнальных сообщений:
  - `join` — регистрация пользователя
  - `offer/answer` — обмен SDP для WebRTC handshake
  - `ice` — обмен ICE кандидатами
  - `announce/leave` — статус присутствия
- **НЕ хранит** сообщения или файлы
- **НЕ расшифровывает** данные

**WebSocket протокол:**
```typescript
// Client → Server
{ type: "join", peerId, alias, publicKey }
{ type: "ping", peerId }
{ type: "leave", peerId }
{ type: "offer", to, from, sdp }
{ type: "answer", to, from, sdp }
{ type: "ice", to, from, candidate }

// Server → Client
{ type: "peers", peers: [...] }
{ type: "announce", peerId, alias, publicKey }
{ type: "leave", peerId }
{ type: "offer/answer/ice", ... }
```

### 2. PeerManager (`lib/peer.ts`)

**Роль:** Управление WebRTC соединениями и шифрованием

**Ключевые возможности:**

#### WebRTC
- `RTCPeerConnection` для каждого пира
- `RTCDataChannel` "jimmix" для данных
- STUN/TURN серверы для NAT traversal
- Автоматическое переподключение

#### Шифрование
- **ECDH P-256** — обмен ключами при подключении
- **AES-256-GCM** — шифрование сообщений
- Ключи никогда не покидают устройство

#### Передача файлов
```typescript
CHUNK_SIZE = 16 KB

Файл → [Chunk 1][Chunk 2]...[Chunk N] → RTCDataChannel → Сборка → Файл
```

#### История сообщений
- Локальное хранение в IndexedDB
- Синхронизация при подключении (`history-req`/`history-msg`)

### 3. Messenger Store (`lib/messenger-store.tsx`)

**Роль:** React контекст для управления состоянием

**Функции:**
- Управление идентичностью (регистрация/вход/экспорт)
- Подписка на события PeerManager
- Синхронизация состояния с UI

### 4. UI Компоненты

```
components/messenger/
├── onboarding.tsx      # Регистрация/вход
├── sidebar.tsx         # Список пиров
├── chat-window.tsx     # Окно чата
├── message-bubble.tsx  # Пузыри сообщений
├── empty-state.tsx     # Пустое состояние
└── messenger-layout.tsx # Layout
```

## Поток данных

### 1. Установка соединения

```
Client A                          Signaling Server                      Client B
    │                                   │                                   │
    │───join(peerId, publicKey)───────►│                                   │
    │                                   │───announce(A)──────────────────►│
    │                                   │                                   │
    │                                   │◄───────────────────join(B)───────│
    │◄────────peers([B])────────────────│                                   │
    │                                   │                                   │
    │───createOffer()─────────────────►│                                   │
    │                                   │───offer(A→B)────────────────────►│
    │                                   │                                   │
    │                                   │◄──────────────createAnswer()─────│
    │                                   │◄────────answer(B→A)──────────────│
    │◄──────────────────────────────────│                                   │
    │                                   │                                   │
    │◄══════════════ WebRTC DataChannel установлен ═══════════════════════►│
    │                                   │                                   │
    │───hello(publicKey)─────────────────────────────────────────────────►│
    │◄────────────────────────────────────────────────hello(publicKey)─────│
    │                                   │                                   │
    │────ECDH key exchange (AES-256-GCM общий ключ)──────────────────────►│
```

### 2. Отправка сообщения

```
Client A                          Client B
    │                               │
    │──text → encrypt(AES)─────────►│
    │                               │──decrypt → UI
    │                               │
    │◄──────────────ack─────────────│
```

### 3. Передача файла

```
Client A                          Client B
    │                               │
    │──file-meta───────────────────►│
    │                               │
    │──[chunk 1][chunk 2]...───────►│
    │                               │──сборка буфера
    │                               │──decrypt → Blob
    │                               │
    │──file-done───────────────────►│
    │                               │──сохранить в IndexedDB
```

## Безопасность

### Криптография

| Алгоритм | Назначение |
|----------|------------|
| ECDH P-256 | Обмен ключами |
| AES-256-GCM | Шифрование сообщений |
| SHA-256 | Хэширование |

### Что защищено

✅ Сообщения (текст)
✅ Файлы
✅ Метаданные файлов
✅ История переписки

### Что НЕ защищено

⚠️ Факт подключения (видно сигнальному серверу)
⚠️ Peer ID (публичный идентификатор)
⚠️ Alias (отображаемое имя)

## Развертывание

### Требования

- Node.js 18+
- WebSocket поддержка
- HTTPS для продакшена (требуется для WebRTC)

### Локальная разработка

Запуск двух серверов параллельно:

```bash
pnpm dev
# Запускает:
# 1. Next.js dev сервер на http://localhost:3000
# 2. Signaling сервер на ws://localhost:3001/ws
```

### Переменные окружения

```bash
# .env.local (client)
NEXT_PUBLIC_SIGNAL_URL=ws://localhost:3001/ws

# Server (server.ts)
PORT=3000
SIGNAL_PORT=3001
HOSTNAME=0.0.0.0
```

### Production

В production режиме используется единый сервер:

```bash
pnpm build && pnpm start
# Запускает Next.js + Signaling на одном порту (3000)
```

### Development

В режиме разработки запускается один сервер:

```bash
pnpm dev
# Запускает Next.js на http://localhost:3000
# + WebSocket signaling на ws://localhost:3001/ws
```

### STUN/TURN серверы

**Для локальной разработки:**
```typescript
iceServers: [
  { urls: "stun:stun.l.google.com:19302" }
]
```

**Для продакшена:**
- coturn (self-hosted)
- Twilio TURN
- Xirsys

## Ограничения

1. **Размер файла:** 50 MB (ограничение браузера + UX)
2. **Одновременные подключения:** Зависит от браузера (обычно ~10-20)
3. **NAT traversal:** Требуется TURN для симметричных NAT
4. **Только браузер:** WebRTC не работает в Node.js без оберток

## Будущие улучшения

- [ ] Групповые чаты (mesh или SFU)
- [ ] Голосовые/видео звонки
- [ ] Резервное копирование истории
- [ ] Push-уведомления (Service Worker)
- [ ] Мобильное приложение (React Native)

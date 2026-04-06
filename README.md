# 🔐 Jimmix — Encrypted P2P Messenger

Полностью децентрализованный мессенджер с end-to-end шифрованием.

## ✨ Возможности

- 🔒 **E2E Шифрование** — AES-256-GCM + ECDH P-256
- 📁 **Передача файлов** — до 50MB с чанкингом
- 🎤 **Голосовые сообщения** — с визуализацией
- 💬 **Ответы на сообщения** — с превью
- ⌨️ **Индикаторы набора** — показывает когда пользователь печатает
- ✓✓ **Статусы сообщений** — доставлено/прочитано
- 👥 **Добавление пиров** — по Peer ID
- 💾 **SQLite база** — хранение активных пиров
- 🔄 **Авто-переподключение** — к офлайн пирам

## 🚀 Быстрый старт

### Требования

- Node.js 18+
- pnpm (рекомендуется) или npm

### Установка

```bash
# 1. Клонировать репозиторий
git clone <your-repo-url> jimmix
cd jimmix

# 2. Установить зависимости
pnpm install

# 3. Создать .env.local из примера
cp .env.example .env.local

# 4. Запустить
pnpm dev
```

Откройте http://localhost:3000

## 📦 Production деплой

### 1. Railway (рекомендуется)

```bash
# 1. Подключить GitHub репозиторий в Railway
# 2. Settings → Deploy:
#    Build Command: pnpm install && pnpm build
#    Start Command: pnpm start
# 3. Добавить переменные окружения из .env.example
```

### 2. VPS (Ubuntu 22+)

```bash
# Установка
sudo apt update && sudo apt upgrade -y
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs nginx git

# Установка PM2
sudo npm install -g pm2

# Клонирование
git clone <your-repo-url> /opt/jimmix
cd /opt/jimmix
pnpm install
pnpm build

# Запуск
pm2 start "pnpm start" --name jimmix
pm2 save
pm2 startup

# Nginx конфигурация
sudo nano /etc/nginx/sites-available/jimmix
```

**Nginx конфиг:**
```nginx
server {
    listen 80;
    server_name your-domain.com;

    # HTTPS redirect
    if ($scheme = http) {
        return 301 https://$server_name$request_uri;
    }

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_read_timeout 86400s;
    }

    # Health check
    location /health {
        proxy_pass http://localhost:3000/health;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
    }
}
```

**HTTPS (Let's Encrypt):**
```bash
sudo apt install certbot python3-certbot-nginx -y
sudo certbot --nginx -d your-domain.com
```

### 3. Render

```bash
# 1. New Web Service → Connect GitHub
# 2. Build: pnpm install && pnpm build
# 3. Start: pnpm start
# 4. Добавить переменные окружения
```

## 🔧 Конфигурация

### Переменные окружения

| Переменная | Описание | По умолчанию |
|------------|----------|--------------|
| `PORT` | Порт сервера | `3000` |
| `HOSTNAME` | Адрес прослушивания | `0.0.0.0` |
| `NODE_ENV` | `production` или `development` | `development` |
| `NEXT_PUBLIC_SIGNAL_URL` | WebSocket URL | авто |
| `NEXT_PUBLIC_TURN_URL` | TURN сервер | — |
| `NEXT_PUBLIC_TURN_USER` | TURN логин | — |
| `NEXT_PUBLIC_TURN_PASS` | TURN пароль | — |

### TURN сервер (опционально)

Для 80% соединений достаточно STUN (Google). TURN нужен для:
- Мобильных сетей (3G/4G/5G)
- Корпоративных файрволов
- Симметричных NAT

**Бесплатный TURN (Metered.ca):**
```env
NEXT_PUBLIC_TURN_URL=turn:openrelay.metered.ca:80
NEXT_PUBLIC_TURN_USER=<username>
NEXT_PUBLIC_TURN_PASS=<credential>
```

**Свой COTURN:**
```bash
sudo apt install coturn -y
sudo nano /etc/turnserver.conf
```

```ini
listening-port=3478
tls-listening-port=5349
fingerprint
lt-cred-mech
user=jimmix:StrongPassword123
realm=your-domain.com
total-quota=100
```

```bash
sudo systemctl enable coturn && sudo systemctl start coturn
```

## 📊 Мониторинг

### Health check

```bash
curl https://your-domain.com/health
```

**Ответ:**
```json
{
  "status": "ok",
  "uptime": 12345.67,
  "peers": {
    "online": 5,
    "total": 50
  },
  "timestamp": 1234567890
}
```

### Логи PM2

```bash
pm2 logs jimmix
pm2 monit
```

### Логи Railway

Dashboard → Logs

## 🔒 Безопасность

### Что защищено

| Компонент | Защита |
|-----------|--------|
| Сообщения | AES-256-GCM |
| Обмен ключами | ECDH P-256 |
| Файлы | Шифруются целиком |
| История | IndexedDB локально |

### Что видит сервер

- Peer ID
- Псевдоним (alias)
- Время онлайн
- SDP handshake (metadata)

**Сервер НЕ видит:**
- Содержимое сообщений
- Ключи шифрования
- Файлы (только метаданные)

### Security headers

Добавлены автоматически:
- `Strict-Transport-Security`
- `X-Frame-Options`
- `X-Content-Type-Options`
- `X-XSS-Protection`
- `Referrer-Policy`

## 🏗 Архитектура

```
┌─────────────┐         ┌──────────────┐         ┌─────────────┐
│  Browser A  │◄───────►│  Signaling   │◄───────►│  Browser B  │
│  (Next.js)  │  WebSocket│   Server    │  WebSocket│  (Next.js)  │
└──────┬──────┘         │  (Node.js)   │         └──────┬──────┘
       │                │   + SQLite   │                │
       │◄───────────────┴──────────────┴───────────────►│
       │              WebRTC DataChannel                │
       │           (AES-256-GCM encrypted)              │
```

### Компоненты

```
server.ts              — HTTP + WebSocket + SQLite
lib/database.ts        — SQLite для пиров
lib/peer.ts            — WebRTC менеджер
lib/crypto.ts          — Шифрование (Web Crypto)
lib/history.ts         — IndexedDB для истории
components/messenger/  — UI компоненты
```

## 🐛 Troubleshooting

### Пиры не появляются

```bash
# Проверить WebSocket
DevTools → Network → WS → /ws

# Проверить логи
pm2 logs jimmix
```

### "Connect" зависает

Добавить TURN сервер (см. выше).

### Ошибка сборки

```bash
pnpm type-check
pnpm lint:fix
```

### База данных заблокирована

```bash
pnpm db:clean
pm2 restart jimmix
```

## 📝 Лицензия

MIT

## 🤝 Contributing

1. Fork репозиторий
2. Создать feature branch (`git checkout -b feature/amazing-feature`)
3. Commit изменений (`git commit -m 'Add amazing feature'`)
4. Push (`git push origin feature/amazing-feature`)
5. Открыть Pull Request

## 📞 Поддержка

- Issues: GitHub Issues
- Email: support@your-domain.com

# 🚀 Production Deployment Checklist

## ✅ Выполнено

### Окружение
- [x] Создан `.env.example` с документацией
- [x] Обновлён `.gitignore` для базы данных
- [x] Добавлен `postinstall` скрипт для создания `data/`
- [x] Обновлён `package.json` с правильным названием

### Безопасность
- [x] Убран `ignoreBuildErrors` из `next.config.mjs`
- [x] Добавлены security headers (HSTS, X-Frame-Options, etc.)
- [x] Добавлен graceful shutdown (SIGTERM, SIGINT)
- [x] Добавлена обработка uncaughtException
- [x] SQLite база для хранения пиров

### Надёжность
- [x] Health check endpoint (`/health`)
- [x] Авто-очистка stale пиров из БД
- [x] Логирование событий
- [x] Type-check проходит успешно
- [x] Production сборка работает

### Документация
- [x] Обновлён `README.md` с полными инструкциями
- [x] Добавлен `DEPLOYMENT_CHECKLIST.md`
- [x] `.env.example` с комментариями

---

## 📋 Перед деплоем

### 1. Настроить окружение

```bash
# Скопировать .env.example
cp .env.example .env.local

# Отредактировать .env.local
nano .env.local

# Обязательно установить:
NEXT_PUBLIC_SIGNAL_URL=wss://your-domain.com/ws
NODE_ENV=production
```

### 2. Проверить сборку

```bash
pnpm install
pnpm type-check
pnpm build
```

### 3. Протестировать локально

```bash
pnpm start
# Открыть http://localhost:3000
# Проверить в двух браузерах
```

---

## 🌐 Деплой на Railway

```bash
# 1. GitHub
- Push репозиторий на GitHub
- Railway → New Project → Deploy from GitHub

# 2. Settings → Deploy
Build Command: pnpm install && pnpm build
Start Command: pnpm start

# 3. Variables (из .env.local)
PORT=3000
NODE_ENV=production
NEXT_PUBLIC_SIGNAL_URL=wss://your-app.up.railway.app/ws

# 4. Deploy
```

**Проверка:**
```bash
curl https://your-app.up.railway.app/health
```

---

## 🖥 Деплой на VPS

### Подготовка сервера

```bash
# Обновить систему
sudo apt update && sudo apt upgrade -y

# Установить Node.js 20
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs

# Установить pnpm
curl -fsSL https://get.pnpm.io/install.sh | sh -

# Установить PM2
sudo npm install -g pm2

# Установить Nginx
sudo apt install -y nginx
```

### Настройка приложения

```bash
# Клонировать репозиторий
sudo mkdir -p /opt/jimmix
sudo chown $USER:$USER /opt/jimmix
cd /opt/jimmix
git clone <your-repo-url> .

# Установить зависимости
pnpm install

# Создать .env.local
cp .env.example .env.local
nano .env.local

# Собрать
pnpm build
```

### PM2 конфигурация

```bash
# Запустить
pm2 start "pnpm start" --name jimmix

# Автозапуск
pm2 save
pm2 startup
# Скопировать команду из вывода

# Мониторинг
pm2 monit
pm2 logs jimmix
```

### Nginx конфигурация

```bash
sudo nano /etc/nginx/sites-available/jimmix
```

**Конфиг:**
```nginx
server {
    listen 80;
    server_name your-domain.com;
    
    # Redirect to HTTPS
    if ($scheme = http) {
        return 301 https://$server_name$request_uri;
    }
}

server {
    listen 443 ssl http2;
    server_name your-domain.com;

    # SSL certificates (после certbot)
    ssl_certificate /etc/letsencrypt/live/your-domain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/your-domain.com/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers on;
    ssl_ciphers HIGH:!aNULL:!MD5;

    # Security headers
    add_header Strict-Transport-Security "max-age=63072000; includeSubDomains; preload" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-XSS-Protection "1; mode=block" always;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 86400s;
    }

    location /health {
        proxy_pass http://localhost:3000/health;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        access_log off;
    }
}
```

**Включить сайт:**
```bash
sudo ln -s /etc/nginx/sites-available/jimmix /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl restart nginx
```

### HTTPS (Let's Encrypt)

```bash
sudo apt install certbot python3-certbot-nginx -y
sudo certbot --nginx -d your-domain.com

# Auto-renewal
sudo systemctl enable certbot.timer
sudo systemctl start certbot.timer
```

### Firewall

```bash
sudo ufw allow 'Nginx Full'
sudo ufw allow OpenSSH
sudo ufw enable
```

---

## ✅ После деплоя

### Проверка работы

```bash
# Health check
curl https://your-domain.com/health

# Должно вернуть:
# {"status":"ok","uptime":...,"peers":{"online":0,"total":0},"timestamp":...}
```

### Тестирование

1. Открыть https://your-domain.com в Chrome
2. Открыть https://your-domain.com в Firefox
3. Зарегистрировать двух пользователей
4. Проверить появление в списке пиров
5. Отправить сообщение
6. Проверить статусы (✓ → ✓✓)
7. Отправить файл
8. Проверить голосовое сообщение

### Мониторинг

```bash
# PM2
pm2 monit
pm2 logs jimmix --lines 100

# Nginx
sudo tail -f /var/log/nginx/access.log
sudo tail -f /var/log/nginx/error.log

# System
htop
df -h
free -m
```

---

## 🔧 Обслуживание

### Обновление

```bash
cd /opt/jimmix
git pull
pnpm install
pnpm build
pm2 restart jimmix
pm2 logs jimmix
```

### Бэкап базы

```bash
# SQLite база в data/peers.db
sudo cp /opt/jimmix/data/peers.db /opt/jimmix/data/peers.db.backup.$(date +%Y%m%d)
```

### Очистка логов

```bash
pm2 flush jimmix
sudo journalctl --vacuum-time=7d
```

---

## 🆘 Troubleshooting

### Приложение не запускается

```bash
pm2 logs jimmix --lines 100
# Проверить ошибки в логах

# Проверить порт
sudo lsof -i :3000

# Перезапустить
pm2 restart jimmix
```

### WebSocket не подключается

```bash
# Проверить Nginx конфиг
sudo nginx -t

# Проверить upgrade заголовки
curl -i -N -H "Connection: Upgrade" -H "Upgrade: websocket" \
  -H "Host: your-domain.com" \
  https://your-domain.com/ws
```

### База данных заблокирована

```bash
pm2 stop jimmix
rm /opt/jimmix/data/peers.db-journal
pm2 start jimmix
```

### SSL сертификат истекает

```bash
# Проверить
sudo certbot certificates

# Обновить
sudo certbot renew --dry-run
sudo certbot renew
```

---

## 📊 Метрики

### Health check

```bash
watch -n 5 'curl -s https://your-domain.com/health | jq'
```

### PM2 метрики

```bash
pm2 show jimmix
```

### Nginx статус

```bash
sudo nginx -T | grep stub_status
```

---

## ✅ Финальный чек-лист

- [ ] `.env.local` настроен
- [ ] `pnpm build` проходит успешно
- [ ] Health check работает
- [ ] HTTPS настроен
- [ ] WebSocket подключается
- [ ] Сообщения отправляются
- [ ] Файлы передаются
- [ ] Голосовые работают
- [ ] Логи пишутся
- [ ] PM2 автозапуск настроен
- [ ] Firewall настроен
- [ ] Бэкапы настроены
- [ ] Мониторинг работает

---

## 🎉 Готово!

Приложение готово к продакшену! 🚀

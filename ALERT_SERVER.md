# Binance Discord Alert Server

รัน alert ได้ตลอดโดยไม่ต้องเปิด `index.html` ค้างไว้ เพราะ `alert-bot.js` ทำงานฝั่ง server:

- อ่าน Discord webhook จาก `DISCORD_WEBHOOK` หรือ `URLBot.txt`
- สแกนทุกเหรียญทุก category/chain ใน watchlist
- ยิง Discord เมื่อ score ผ่านเกณฑ์
- เปิดหน้า status ที่ `http://localhost:8787`

## ทดสอบแบบไม่ยิง Discord

```bash
DRY_RUN=1 node alert-bot.js --once
```

## รันจริงบนเครื่อง

```bash
node alert-bot.js
```

เปิดดูสถานะ:

```text
http://localhost:8787
```

## รันค้างด้วย PM2

ติดตั้ง PM2:

```bash
npm install -g pm2
```

เริ่ม bot:

```bash
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup
```

ดู log:

```bash
pm2 logs binance-discord-alert
```

หยุด:

```bash
pm2 stop binance-discord-alert
```

## ตั้งค่าด้วย environment

```bash
DISCORD_WEBHOOK="https://discord.com/api/webhooks/..." ALERT_TF=15m ALERT_MIN_SCORE=15 ALERT_PORT=8787 node alert-bot.js
```

ค่า default:

- `ALERT_TF=5m`
- `ALERT_MIN_SCORE=14`
- `ALERT_SCAN_MS=60000`
- `ALERT_DEDUPE_MS=600000`
- `ALERT_PORT=8787`
- `DISCORD_WEBHOOK=` ใช้แทน `URLBot.txt` เวลารันบน cloud

## เปิดให้ดูจากข้างนอก

ถ้ารันบน VPS:

1. เปิด firewall port `8787` หรือใช้ reverse proxy เช่น Caddy/Nginx
2. ชี้ domain/subdomain มาที่ IP ของ VPS
3. ให้ reverse proxy ทำ HTTPS แล้ว proxy เข้า `127.0.0.1:8787`

ตัวอย่าง Caddyfile:

```text
alerts.your-domain.com {
  reverse_proxy 127.0.0.1:8787
}
```

หมายเหตุ: อย่า public ไฟล์ `URLBot.txt` และอย่าเอา webhook ไปใส่ในหน้าเว็บฝั่ง client
เพราะใครเห็น URL จะยิงข้อความเข้า Discord ได้.

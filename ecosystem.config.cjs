module.exports = {
  apps: [
    {
      name: 'binance-discord-alert',
      script: './alert-bot.js',
      cwd: __dirname,
      autorestart: true,
      watch: false,
      max_memory_restart: '300M',
      env: {
        NODE_ENV: 'production',
        ALERT_TF: '5m',
        ALERT_MIN_SCORE: '14',
        ALERT_SCAN_MS: '60000',
        ALERT_DEDUPE_MS: '600000',
        ALERT_PORT: '8787'
      }
    }
  ]
};

// PM2 process manager config — run with: pm2 start ecosystem.config.js
module.exports = {
  apps: [
    {
      name: 'zero-code-breaker',
      script: 'index.js',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '450M',
      time: true,
      env: {
        NODE_ENV: 'production'
      }
    }
  ]
};

// PM2 process config — optional. Use this if you want pm2 to manage the
// bot lifecycle (autorestart, log files, memory caps).
//
// Quick start:
//   npm install -g pm2
//   pm2 start ecosystem.config.js
//   pm2 save
//   pm2 startup        # follow the instructions to enable on boot

module.exports = {
  apps: [{
    name: process.env.BOT_NAME || 'character-bot',
    script: './index.js',
    instances: 1,
    autorestart: true,
    watch: false,
    max_memory_restart: '256M',
    env: { NODE_ENV: 'production' },
    error_file: './logs/error.log',
    out_file:   './logs/out.log',
    merge_logs: true,
    time: true,
  }],
};

module.exports = {
  apps: [
    {
      name: 'flashads-api',
      cwd: '/var/www/flashads/backend',
      script: 'src/server.js',
      instances: 1, // Keep 1 instance while express-rate-limit uses in-memory store
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      // Disk-spooled uploads (multer.diskStorage) keep memory flat; 768M leaves generous Node/S3 headroom
      max_memory_restart: '768M',
      kill_timeout: 12000,
      listen_timeout: 10000,
      env: {
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: 5000,
        TRUST_PROXY: '1',
      },
      env_production: {
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: 5000,
        TRUST_PROXY: '1',
      },
      out_file: '/var/log/flashads/api-out.log',
      error_file: '/var/log/flashads/api-error.log',
      merge_logs: true,
      time: true,
    },
  ],
};

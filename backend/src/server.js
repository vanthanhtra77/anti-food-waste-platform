const fs = require('fs');
const path = require('path');
const env = require('./config/env');
const { closePool } = require('./config/db');
const app = require('./app');

let workerHandle = null;

function maybeStartWorker() {
  if (!env.WORKER_ENABLED || env.NODE_ENV === 'test') {
    return;
  }

  const workerPath = path.resolve(__dirname, './worker/expirationWorker.js');
  if (!fs.existsSync(workerPath)) {
    return;
  }

  // eslint-disable-next-line global-require, import/no-dynamic-require
  const workerModule = require('./worker/expirationWorker');
  if (typeof workerModule.startWorker === 'function') {
    workerHandle = workerModule.startWorker();
  } else if (typeof workerModule.start === 'function') {
    workerHandle = workerModule.start();
  }
}

const server = app.listen(env.PORT, () => {
  console.log(
    `[Anti-Food Waste API] Listening on http://127.0.0.1:${env.PORT} (${env.NODE_ENV})`
  );
  maybeStartWorker();
});

async function shutdown(signal) {
  console.log(`[Anti-Food Waste API] Received ${signal}, shutting down...`);
  if (workerHandle && typeof workerHandle.stop === 'function') {
    workerHandle.stop();
  }
  server.close(async () => {
    try {
      await closePool();
    } catch (_err) {
      // ignore
    }
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

module.exports = server;

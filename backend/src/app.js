const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const env = require('./config/env');
const { requestMonitor } = require('./middlewares/requestMonitor');
const serverTimeMiddleware = require('./middlewares/serverTimeMiddleware');
const { notFoundHandler, errorHandler } = require('./middlewares/errorHandler');
const v1Router = require('./routes/v1');

const app = express();

if (env.TRUST_PROXY) {
  app.set('trust proxy', env.TRUST_PROXY);
}

// Request tracing (X-Request-Id), latency telemetry & structured JSON logging
app.use(requestMonitor);

// Security & CORS
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

const allowedOrigins = env.CORS_ORIGIN.split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      // Allow localhost/127.0.0.1 variants in development
      if (
        env.NODE_ENV !== 'production' &&
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
      ) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    exposedHeaders: [
      'X-Request-Id',
      'X-Server-Time',
      'X-Server-Timestamp',
      'X-Idempotency-Replayed',
    ],
  })
);

// Body & Cookie parsers
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Attach authoritative server clock headers to every response
app.use(serverTimeMiddleware);

// API v1 routes
app.use('/api/v1', v1Router);

// RFC 7807 404 & global error handling
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;

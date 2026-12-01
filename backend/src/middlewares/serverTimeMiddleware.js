const { getServerClockInfo } = require('../utils/timeUtils');

/**
 * Attach authoritative server time headers to every HTTP response for
 * client-side Server Clock Skew synchronization (BR-02 / 03-rest-api-spec.md).
 */
function serverTimeMiddleware(req, res, next) {
  const { server_time, server_timestamp } = getServerClockInfo();
  res.setHeader('X-Server-Time', server_time);
  res.setHeader('X-Server-Timestamp', String(server_timestamp));
  next();
}

module.exports = serverTimeMiddleware;

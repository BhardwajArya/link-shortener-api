const Redis = require('ioredis');

const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
  enableOfflineQueue: false, // fail immediately instead of queueing while disconnected
  maxRetriesPerRequest: 1,
});

// without a listener, connection errors would be thrown as unhandled events
redis.on('error', (err) => console.error('redis error:', err.message));

module.exports = redis;

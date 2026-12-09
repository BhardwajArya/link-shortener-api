const express = require('express');
const pool = require('./db');
const redis = require('./redis');
const authRoutes = require('./routes/auth');
const linkRoutes = require('./routes/links');
const redirectRoutes = require('./routes/redirect');
const errorHandler = require('./middleware/errorHandler');

const app = express();
app.use(express.json());

app.get('/health', async (req, res) => {
  const health = { postgres: 'down', redis: 'down' };

  try {
    await pool.query('SELECT 1');
    health.postgres = 'up';
  } catch (err) {}

  try {
    await redis.ping();
    health.redis = 'up';
  } catch (err) {}

  const ok = health.postgres === 'up' && health.redis === 'up';
  res.status(ok ? 200 : 503).json({ status: ok ? 'ok' : 'degraded', ...health });
});

app.use('/auth', authRoutes);
app.use('/links', linkRoutes);
app.use('/', redirectRoutes); // must stay last: /:code matches any path

app.use(errorHandler);

module.exports = app;

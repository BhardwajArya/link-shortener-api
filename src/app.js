const path = require('path');
const express = require('express');
const pool = require('./db');
const redis = require('./redis');
const authRoutes = require('./routes/auth');
const linkRoutes = require('./routes/links');
const redirectRoutes = require('./routes/redirect');
const rateLimit = require('./middleware/rateLimit');
const errorHandler = require('./middleware/errorHandler');
const { RATE_LIMIT_AUTH } = require('./config');

const app = express();

// number of proxies in front of the app (0 locally, 1 on Render/Railway).
// Never trust X-Forwarded-For blindly: clients can fake it to dodge rate limits.
app.set('trust proxy', Number(process.env.TRUST_PROXY) || 0);

app.use(express.json());

// landing page for the home URL, so visitors don't see "Cannot GET /"
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// browsers ask for this automatically; answer it here so it never reaches /:code
app.get('/favicon.ico', (req, res) => res.status(204).end());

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

app.use('/auth', rateLimit({ name: 'auth', limit: RATE_LIMIT_AUTH }), authRoutes);
app.use('/links', linkRoutes);
app.use('/', redirectRoutes); // must stay last: /:code matches any path

app.use(errorHandler);

module.exports = app;

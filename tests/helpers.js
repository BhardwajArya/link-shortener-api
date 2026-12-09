const request = require('supertest');
const pool = require('../src/db');
const redis = require('../src/redis');

// redis.js disables the offline queue, so commands fail if the
// connection isn't ready yet; wait for it explicitly
async function waitForRedis() {
  if (redis.status === 'ready') return;
  await new Promise((resolve) => redis.once('ready', resolve));
}

async function resetState() {
  await waitForRedis();
  await pool.query('TRUNCATE users, links, clicks RESTART IDENTITY CASCADE');
  await redis.flushdb();
}

async function closeAll() {
  // let any fire-and-forget click inserts finish before closing the pool
  await new Promise((resolve) => setTimeout(resolve, 100));
  await pool.end();
  await redis.quit();
}

async function registerUser(app, email = 'user@example.com', password = 'password123') {
  const res = await request(app).post('/auth/register').send({ email, password });
  return res.body.token;
}

function createLink(app, token, body) {
  return request(app)
    .post('/links')
    .set('Authorization', `Bearer ${token}`)
    .send(body);
}

// clicks are written asynchronously, so poll instead of assuming they're there
async function waitForClicks(expected, timeoutMs = 2000) {
  const start = Date.now();
  let count = 0;
  while (Date.now() - start < timeoutMs) {
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM clicks');
    count = rows[0].n;
    if (count >= expected) return count;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return count;
}

module.exports = { resetState, closeAll, registerUser, createLink, waitForClicks };

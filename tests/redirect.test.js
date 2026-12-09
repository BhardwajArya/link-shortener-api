const request = require('supertest');
const app = require('../src/app');
const pool = require('../src/db');
const {
  resetState, closeAll, registerUser, createLink, waitForClicks,
} = require('./helpers');

beforeEach(resetState);
afterAll(closeAll);

describe('redirect', () => {
  test('redirects with 302 and the Location header', async () => {
    const token = await registerUser(app);
    await createLink(app, token, { url: 'https://example.com/target', alias: 'go12345' });

    const res = await request(app).get('/go12345');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('https://example.com/target');
  });

  test('first request is a cache MISS, the second is a HIT', async () => {
    const token = await registerUser(app);
    await createLink(app, token, { url: 'https://example.com', alias: 'cache12' });

    const first = await request(app).get('/cache12');
    const second = await request(app).get('/cache12');

    expect(first.headers['x-cache']).toBe('MISS');
    expect(second.headers['x-cache']).toBe('HIT');
  });

  test('an expired link returns 410', async () => {
    const token = await registerUser(app);
    const future = new Date(Date.now() + 3600 * 1000).toISOString();
    await createLink(app, token, {
      url: 'https://example.com',
      alias: 'old1234',
      expiresAt: future,
    });

    // move the expiry into the past directly in the database
    await pool.query(
      "UPDATE links SET expires_at = now() - interval '1 minute' WHERE code = 'old1234'"
    );

    const res = await request(app).get('/old1234');
    expect(res.status).toBe(410);
  });

  test('an unknown code returns 404', async () => {
    const res = await request(app).get('/doesnotexist');
    expect(res.status).toBe(404);
  });

  test('a redirect logs a click asynchronously, with a hashed IP', async () => {
    const token = await registerUser(app);
    await createLink(app, token, { url: 'https://example.com', alias: 'click12' });

    await request(app).get('/click12').set('User-Agent', 'TestAgent');

    const count = await waitForClicks(1);
    expect(count).toBe(1);

    const { rows } = await pool.query('SELECT user_agent, ip_hash FROM clicks');
    expect(rows[0].user_agent).toBe('TestAgent');
    expect(rows[0].ip_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0].ip_hash).not.toContain('127.0.0.1');
  });
});

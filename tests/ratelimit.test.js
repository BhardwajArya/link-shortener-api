// must be set BEFORE the app is required, because config reads them at load time
process.env.RATE_LIMIT_REDIRECT = '5';
process.env.RATE_LIMIT_AUTH = '3';

const request = require('supertest');
const app = require('../src/app');
const { resetState, closeAll } = require('./helpers');

beforeEach(resetState);
afterAll(closeAll);

describe('rate limiting', () => {
  test('redirects return 429 with Retry-After after 5 requests', async () => {
    for (let i = 0; i < 5; i++) {
      const ok = await request(app).get('/anycode');
      expect(ok.status).toBe(404); // allowed through, link just doesn't exist
    }

    const blocked = await request(app).get('/anycode');
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  test('auth endpoints return 429 after 3 attempts', async () => {
    const attempt = () =>
      request(app)
        .post('/auth/login')
        .send({ email: 'a@example.com', password: 'wrongpass1' });

    for (let i = 0; i < 3; i++) {
      expect((await attempt()).status).toBe(401);
    }
    expect((await attempt()).status).toBe(429);
  });
});

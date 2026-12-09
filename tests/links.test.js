const request = require('supertest');
const app = require('../src/app');
const { resetState, closeAll, registerUser, createLink } = require('./helpers');

beforeEach(resetState);
afterAll(closeAll);

describe('links', () => {
  test('creating a link returns 201 with a 7-character base62 code', async () => {
    const token = await registerUser(app);
    const res = await createLink(app, token, { url: 'https://example.com/page' });

    expect(res.status).toBe(201);
    expect(res.body.code).toMatch(/^[A-Za-z0-9]{7}$/);
    expect(res.body.originalUrl).toBe('https://example.com/page');
  });

  test('a duplicate custom alias returns 409', async () => {
    const token = await registerUser(app);
    await createLink(app, token, { url: 'https://example.com', alias: 'taken1' });
    const res = await createLink(app, token, { url: 'https://example.org', alias: 'taken1' });

    expect(res.status).toBe(409);
  });

  test('rejects non-http schemes', async () => {
    const token = await registerUser(app);
    const res = await createLink(app, token, { url: 'javascript:alert(1)' });

    expect(res.status).toBe(400);
  });

  test('rejects URLs that point at this service', async () => {
    const token = await registerUser(app);
    const res = await createLink(app, token, { url: 'http://localhost:3000/abc' });

    expect(res.status).toBe(400);
  });

  test('another user cannot delete your link (404) and it keeps working', async () => {
    const owner = await registerUser(app, 'owner@example.com');
    const other = await registerUser(app, 'other@example.com');
    await createLink(app, owner, { url: 'https://example.com', alias: 'mine123' });

    const del = await request(app)
      .delete('/links/mine123')
      .set('Authorization', `Bearer ${other}`);
    expect(del.status).toBe(404);

    const redirect = await request(app).get('/mine123');
    expect(redirect.status).toBe(302);
  });

  test('deleting your own link returns 204 and clears the cache', async () => {
    const token = await registerUser(app);
    await createLink(app, token, { url: 'https://example.com', alias: 'gone123' });

    // warm the cache, so the delete has something to invalidate
    const warm = await request(app).get('/gone123');
    expect(warm.status).toBe(302);

    const del = await request(app)
      .delete('/links/gone123')
      .set('Authorization', `Bearer ${token}`);
    expect(del.status).toBe(204);

    const after = await request(app).get('/gone123');
    expect(after.status).toBe(404);
  });

  test('listing only returns your own links, paginated', async () => {
    const alice = await registerUser(app, 'alice@example.com');
    const bob = await registerUser(app, 'bob@example.com');
    await createLink(app, alice, { url: 'https://example.com/1' });
    await createLink(app, alice, { url: 'https://example.com/2' });
    await createLink(app, bob, { url: 'https://example.com/3' });

    const res = await request(app)
      .get('/links?page=1&limit=1')
      .set('Authorization', `Bearer ${alice}`);

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(2);
    expect(res.body.totalPages).toBe(2);
    expect(res.body.items).toHaveLength(1);
  });
});

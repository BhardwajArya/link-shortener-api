const request = require('supertest');
const app = require('../src/app');
const { resetState, closeAll, registerUser } = require('./helpers');

beforeEach(resetState);
afterAll(closeAll);

describe('auth', () => {
  test('register returns 201 with a user and a token', async () => {
    const res = await request(app)
      .post('/auth/register')
      .send({ email: 'alice@example.com', password: 'password123' });

    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe('alice@example.com');
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user.password_hash).toBeUndefined();
  });

  test('registering the same email twice returns 409', async () => {
    await registerUser(app, 'alice@example.com');
    const res = await request(app)
      .post('/auth/register')
      .send({ email: 'alice@example.com', password: 'password123' });

    expect(res.status).toBe(409);
  });

  test('login with the right password returns a token that works', async () => {
    await registerUser(app, 'alice@example.com');
    const login = await request(app)
      .post('/auth/login')
      .send({ email: 'alice@example.com', password: 'password123' });

    expect(login.status).toBe(200);

    const me = await request(app)
      .get('/auth/me')
      .set('Authorization', `Bearer ${login.body.token}`);
    expect(me.status).toBe(200);
  });

  test('wrong password and unknown email give the same generic 401', async () => {
    await registerUser(app, 'alice@example.com');

    const wrongPassword = await request(app)
      .post('/auth/login')
      .send({ email: 'alice@example.com', password: 'wrongpass1' });
    const unknownEmail = await request(app)
      .post('/auth/login')
      .send({ email: 'nobody@example.com', password: 'password123' });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.error).toBe(unknownEmail.body.error);
  });

  test('protected route rejects a missing or invalid token', async () => {
    const none = await request(app).get('/auth/me');
    const bad = await request(app).get('/auth/me').set('Authorization', 'Bearer garbage');

    expect(none.status).toBe(401);
    expect(bad.status).toBe(401);
  });
});

const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const pool = require('../db');
const validate = require('../middleware/validate');
const auth = require('../middleware/auth');
const { JWT_SECRET } = require('../config');

const router = express.Router();

// bcrypt only uses the first 72 bytes, so cap the length
const credentials = z.object({
  email: z.email().max(254),
  password: z.string().min(8).max(72),
});

// compared against when the user doesn't exist, so timing doesn't leak that
const DUMMY_HASH = bcrypt.hashSync('dummy-password', 12);

const sign = (user) =>
  jwt.sign({ sub: String(user.id) }, JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '1h',
  });

router.post('/register', validate(credentials), async (req, res) => {
  const email = req.body.email.toLowerCase();
  const hash = await bcrypt.hash(req.body.password, 12);

  try {
    const { rows } = await pool.query(
      'INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email',
      [email, hash]
    );
    res.status(201).json({ user: rows[0], token: sign(rows[0]) });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Email already registered' });
    }
    throw err;
  }
});

router.post('/login', validate(credentials), async (req, res) => {
  const email = req.body.email.toLowerCase();
  const { rows } = await pool.query(
    'SELECT id, email, password_hash FROM users WHERE email = $1',
    [email]
  );
  const user = rows[0];

  const ok = await bcrypt.compare(
    req.body.password,
    user ? user.password_hash : DUMMY_HASH
  );

  if (!user || !ok) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  res.json({ token: sign(user) });
});

// temporary helper to test the auth middleware
router.get('/me', auth, (req, res) => {
  res.json({ userId: req.user.id });
});

module.exports = router;

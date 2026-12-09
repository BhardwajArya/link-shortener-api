const crypto = require('crypto');
const pool = require('../db');

const ALPHABET =
  '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const CODE_LENGTH = 7;
const MAX_ATTEMPTS = 5;

// random base62 code; randomInt avoids modulo bias
function generateCode() {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += ALPHABET[crypto.randomInt(ALPHABET.length)];
  }
  return code;
}

const INSERT_SQL = `
  INSERT INTO links (code, original_url, user_id, expires_at)
  VALUES ($1, $2, $3, $4)
  RETURNING code, original_url, expires_at, created_at`;

async function createLink({ userId, url, alias, expiresAt }) {
  // custom alias: one attempt, a collision means the alias is taken
  if (alias) {
    try {
      const { rows } = await pool.query(INSERT_SQL, [alias, url, userId, expiresAt || null]);
      return rows[0];
    } catch (err) {
      if (err.code === '23505') {
        throw Object.assign(new Error('Alias taken'), { code: 'ALIAS_TAKEN' });
      }
      throw err;
    }
  }

  // generated code: retry on unique violation (23505)
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      const { rows } = await pool.query(INSERT_SQL, [
        generateCode(), url, userId, expiresAt || null,
      ]);
      return rows[0];
    } catch (err) {
      if (err.code !== '23505') throw err;
    }
  }
  throw new Error('Could not generate a unique code');
}

async function findByCode(code) {
  const { rows } = await pool.query(
    'SELECT id, original_url, expires_at FROM links WHERE code = $1',
    [code]
  );
  return rows[0] || null;
}

module.exports = { createLink, findByCode };

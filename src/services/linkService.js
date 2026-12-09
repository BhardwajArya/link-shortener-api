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

async function listByUser(userId, page, limit) {
  const offset = (page - 1) * limit;
  const [items, total] = await Promise.all([
    pool.query(
      `SELECT code, original_url, expires_at, created_at
       FROM links
       WHERE user_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset]
    ),
    pool.query('SELECT count(*)::int AS n FROM links WHERE user_id = $1', [userId]),
  ]);
  return { rows: items.rows, total: total.rows[0].n };
}

// ownership is enforced inside the query itself
async function deleteOwned(code, userId) {
  const { rowCount } = await pool.query(
    'DELETE FROM links WHERE code = $1 AND user_id = $2',
    [code, userId]
  );
  return rowCount > 0;
}


// returns null if the link doesn't exist or isn't owned by userId
async function getStats(code, userId, days) {
  const link = await pool.query(
    'SELECT id FROM links WHERE code = $1 AND user_id = $2',
    [code, userId]
  );
  if (!link.rows[0]) return null;
  const linkId = link.rows[0].id;

  const [total, perDay] = await Promise.all([
    pool.query('SELECT count(*)::int AS n FROM clicks WHERE link_id = $1', [linkId]),
    pool.query(
      `SELECT to_char(clicked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
              count(*)::int AS clicks
       FROM clicks
       WHERE link_id = $1
         AND clicked_at >= now() - make_interval(days => $2::int)
       GROUP BY day
       ORDER BY day`,
      [linkId, days]
    ),
  ]);

  return { totalClicks: total.rows[0].n, perDay: perDay.rows };
}

module.exports = { createLink, findByCode, listByUser, deleteOwned, getStats };

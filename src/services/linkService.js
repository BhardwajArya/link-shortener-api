const crypto = require('crypto');
const pool = require('../db');
const redis = require('../redis');

const ALPHABET =
  '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const CODE_LENGTH = 7;
const MAX_ATTEMPTS = 5;

const CACHE_ENABLED = process.env.CACHE_ENABLED !== 'false'; // flip off for benchmarks
const CACHE_TTL = 3600; // 1h for real links
const NEG_TTL = 60; // 60s for codes that don't exist
const NEG_MARKER = '__none__';
const key = (code) => `link:${code}`;

// ---------- cache helpers: never let Redis problems break a request ----------

async function cacheGet(code) {
  if (!CACHE_ENABLED) return null;
  try {
    return await redis.get(key(code));
  } catch {
    return null;
  }
}

async function cacheSet(code, value, ttl) {
  if (!CACHE_ENABLED) return;
  try {
    await redis.set(key(code), value, 'EX', ttl);
  } catch {}
}

async function invalidate(code) {
  try {
    await redis.del(key(code));
  } catch {}
}

// ---------- code generation ----------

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
  let link;

  if (alias) {
    // custom alias: one attempt, a collision means the alias is taken
    try {
      const { rows } = await pool.query(INSERT_SQL, [alias, url, userId, expiresAt || null]);
      link = rows[0];
    } catch (err) {
      if (err.code === '23505') {
        throw Object.assign(new Error('Alias taken'), { code: 'ALIAS_TAKEN' });
      }
      throw err;
    }
  } else {
    // generated code: retry on unique violation (23505)
    for (let attempt = 0; attempt < MAX_ATTEMPTS && !link; attempt++) {
      try {
        const { rows } = await pool.query(INSERT_SQL, [
          generateCode(), url, userId, expiresAt || null,
        ]);
        link = rows[0];
      } catch (err) {
        if (err.code !== '23505') throw err;
      }
    }
    if (!link) throw new Error('Could not generate a unique code');
  }

  // a 404 for this code may be cached for up to 60s; clear it now that it exists
  await invalidate(link.code);
  return link;
}

// ---------- redirect lookup (cache-aside) ----------

// returns { status: 'ok' | 'notfound' | 'expired', link?, source: 'HIT' | 'MISS' }
async function resolveLink(code) {
  const cached = await cacheGet(code);

  if (cached === NEG_MARKER) return { status: 'notfound', source: 'HIT' };

  if (cached) {
    const link = JSON.parse(cached);
    if (link.expiresAt && new Date(link.expiresAt) <= new Date()) {
      return { status: 'expired', source: 'HIT' };
    }
    return { status: 'ok', link, source: 'HIT' };
  }

  // miss: go to Postgres
  const { rows } = await pool.query(
    'SELECT id, original_url, expires_at FROM links WHERE code = $1',
    [code]
  );

  if (!rows[0]) {
    await cacheSet(code, NEG_MARKER, NEG_TTL);
    return { status: 'notfound', source: 'MISS' };
  }

  const link = {
    id: rows[0].id,
    originalUrl: rows[0].original_url,
    expiresAt: rows[0].expires_at,
  };

  let ttl = CACHE_TTL;
  if (link.expiresAt) {
    const secondsLeft = Math.floor((new Date(link.expiresAt) - Date.now()) / 1000);
    if (secondsLeft <= 0) return { status: 'expired', source: 'MISS' };
    ttl = Math.min(ttl, secondsLeft); // never cache past the expiry time
  }

  await cacheSet(code, JSON.stringify(link), ttl);
  return { status: 'ok', link, source: 'MISS' };
}

// ---------- list, delete, stats ----------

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
  if (rowCount > 0) await invalidate(code);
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

module.exports = { createLink, resolveLink, listByUser, deleteOwned, getStats };

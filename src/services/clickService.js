const crypto = require('crypto');
const pool = require('../db');
const { IP_HASH_SECRET } = require('../config');

// HMAC with a secret, not a plain hash: there are only ~4 billion IPv4
// addresses, so an unkeyed SHA-256 of an IP can be reversed by brute force
function hashIp(ip) {
  return crypto
    .createHmac('sha256', IP_HASH_SECRET)
    .update(String(ip || ''))
    .digest('hex');
}

// fire-and-forget: this function never rejects, so callers don't need to await it
function logClick({ linkId, userAgent, ip }) {
  return pool
    .query(
      'INSERT INTO clicks (link_id, user_agent, ip_hash) VALUES ($1, $2, $3)',
      [linkId, (userAgent || '').slice(0, 512), hashIp(ip)]
    )
    .catch((err) => console.error('click log failed:', err.message));
}

module.exports = { logClick, hashIp };

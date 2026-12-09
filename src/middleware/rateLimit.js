const redis = require('../redis');

// fixed-window limiter: one counter per (name, ip), living for windowSec
module.exports = function rateLimit({ name, limit, windowSec = 60 }) {
  return async (req, res, next) => {
    const key = `rl:${name}:${req.ip}`;

    try {
      // MULTI/EXEC runs the three commands as one atomic unit.
      // EXPIRE ... NX sets the TTL only if the key has none, so the window
      // starts at the first request and later requests don't extend it.
      // (INCR then EXPIRE as two separate calls could leave a key with no TTL
      // forever if the process died in between.)
      const results = await redis
        .multi()
        .incr(key)
        .expire(key, windowSec, 'NX')
        .ttl(key)
        .exec();

      const [incrErr, count] = results[0];
      const [ttlErr, ttl] = results[2];
      if (incrErr || ttlErr) throw incrErr || ttlErr;

      const retryAfter = ttl > 0 ? ttl : windowSec;
      res.set('X-RateLimit-Limit', String(limit));
      res.set('X-RateLimit-Remaining', String(Math.max(0, limit - count)));

      if (count > limit) {
        res.set('Retry-After', String(retryAfter));
        return res.status(429).json({ error: 'Too many requests', retryAfter });
      }
    } catch (err) {
      // fail open: if Redis is down, serve the request rather than block everyone
      console.error('rate limiter error:', err.message);
    }

    next();
  };
};

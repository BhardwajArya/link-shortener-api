const express = require('express');
const { resolveLink } = require('../services/linkService');
const { logClick } = require('../services/clickService');
const rateLimit = require('../middleware/rateLimit');
const { RATE_LIMIT_REDIRECT } = require('../config');

const router = express.Router();

router.get(
  '/:code',
  rateLimit({ name: 'redirect', limit: RATE_LIMIT_REDIRECT }),
  async (req, res) => {
    const result = await resolveLink(req.params.code);
    res.set('X-Cache', result.source); // HIT or MISS, handy for testing

    if (result.status === 'notfound') {
      return res.status(404).json({ error: 'Link not found' });
    }
    if (result.status === 'expired') {
      return res.status(410).json({ error: 'Link expired' });
    }

    // deliberately NOT awaited: the redirect must not wait on the insert
    logClick({
      linkId: result.link.id,
      userAgent: req.get('user-agent'),
      ip: req.ip,
    });

    res.redirect(302, result.link.originalUrl);
  }
);

module.exports = router;

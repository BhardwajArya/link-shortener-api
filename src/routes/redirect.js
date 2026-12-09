const express = require('express');
const { findByCode } = require('../services/linkService');

const router = express.Router();

router.get('/:code', async (req, res) => {
  const link = await findByCode(req.params.code);

  if (!link) return res.status(404).json({ error: 'Link not found' });
  if (link.expires_at && link.expires_at < new Date()) {
    return res.status(410).json({ error: 'Link expired' });
  }

  res.redirect(302, link.original_url);
});

module.exports = router;

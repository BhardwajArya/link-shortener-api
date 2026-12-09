const express = require('express');
const { z } = require('zod');
const auth = require('../middleware/auth');
const validate = require('../middleware/validate');
const { createLink } = require('../services/linkService');
const { BASE_URL } = require('../config');

const router = express.Router();

const RESERVED = new Set(['links', 'auth', 'health']);

function isAllowedUrl(value) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    // don't allow links pointing back at this service
    if (u.hostname === new URL(BASE_URL).hostname) return false;
    return true;
  } catch {
    return false;
  }
}

const createLinkSchema = z.object({
  url: z
    .string()
    .max(2048)
    .refine(isAllowedUrl, 'Must be an http(s) URL that does not point at this service'),
  alias: z
    .string()
    .regex(/^[A-Za-z0-9]{3,32}$/, 'Alias must be 3-32 letters or digits')
    .refine((a) => !RESERVED.has(a.toLowerCase()), 'Alias is reserved')
    .optional(),
  expiresAt: z.iso
    .datetime({ offset: true })
    .refine((d) => new Date(d) > new Date(), 'Must be in the future')
    .optional(),
});

router.post('/', auth, validate(createLinkSchema), async (req, res) => {
  try {
    const link = await createLink({
      userId: req.user.id,
      url: req.body.url,
      alias: req.body.alias,
      expiresAt: req.body.expiresAt,
    });
    res.status(201).json({
      code: link.code,
      shortUrl: `${BASE_URL}/${link.code}`,
      originalUrl: link.original_url,
      expiresAt: link.expires_at,
    });
  } catch (err) {
    if (err.code === 'ALIAS_TAKEN') {
      return res.status(409).json({ error: 'Alias already in use' });
    }
    throw err;
  }
});

module.exports = router;

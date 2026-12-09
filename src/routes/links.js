const express = require('express');
const { z } = require('zod');
const auth = require('../middleware/auth');
const validate = require('../middleware/validate');
const { createLink, listByUser, deleteOwned, getStats } = require('../services/linkService');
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

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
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

router.get('/', auth, async (req, res) => {
  const parsed = listQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid pagination parameters' });
  }
  const { page, limit } = parsed.data;

  const { rows, total } = await listByUser(req.user.id, page, limit);
  res.json({
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
    items: rows.map((r) => ({
      code: r.code,
      shortUrl: `${BASE_URL}/${r.code}`,
      originalUrl: r.original_url,
      expiresAt: r.expires_at,
      createdAt: r.created_at,
    })),
  });
});

router.delete('/:code', auth, async (req, res) => {
  const deleted = await deleteOwned(req.params.code, req.user.id);
  // 404 for both "doesn't exist" and "not yours", so ownership of codes isn't revealed
  if (!deleted) return res.status(404).json({ error: 'Link not found' });
  res.status(204).end();
});


const statsQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(90).default(30),
});

router.get('/:code/stats', auth, async (req, res) => {
  const parsed = statsQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid days parameter' });
  }

  const stats = await getStats(req.params.code, req.user.id, parsed.data.days);
  // 404 for missing or not yours, same as delete
  if (!stats) return res.status(404).json({ error: 'Link not found' });

  res.json({
    code: req.params.code,
    days: parsed.data.days,
    totalClicks: stats.totalClicks,
    clicksPerDay: stats.perDay,
  });
});

module.exports = router;

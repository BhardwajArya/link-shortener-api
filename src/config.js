const isProd = process.env.NODE_ENV === 'production';

if (isProd && (!process.env.JWT_SECRET || !process.env.IP_HASH_SECRET)) {
  throw new Error('JWT_SECRET and IP_HASH_SECRET must be set in production');
}

module.exports = {
  JWT_SECRET: process.env.JWT_SECRET || 'dev-secret-change-me',
  IP_HASH_SECRET: process.env.IP_HASH_SECRET || 'dev-ip-secret-change-me',
  BASE_URL: process.env.BASE_URL || 'http://localhost:3000',
  RATE_LIMIT_REDIRECT: Number(process.env.RATE_LIMIT_REDIRECT) || 60,
  RATE_LIMIT_AUTH: Number(process.env.RATE_LIMIT_AUTH) || 10,
};

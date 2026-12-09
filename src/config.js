const isProd = process.env.NODE_ENV === 'production';

if (isProd && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be set in production');
}

module.exports = {
  JWT_SECRET: process.env.JWT_SECRET || 'dev-secret-change-me',
  BASE_URL: process.env.BASE_URL || 'http://localhost:3000',
};

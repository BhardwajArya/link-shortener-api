// runs before every test file, before any app code is loaded
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  'postgres://postgres:pass@localhost:5432/shortener_test';
process.env.REDIS_URL = process.env.TEST_REDIS_URL || 'redis://localhost:6379/1';

// high defaults so normal tests are never throttled;
// the rate limit tests lower them on purpose
process.env.RATE_LIMIT_AUTH = '1000';
process.env.RATE_LIMIT_REDIRECT = '1000';

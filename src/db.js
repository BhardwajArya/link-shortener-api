const { Pool } = require('pg');
const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    'postgres://postgres:pass@localhost:5432/shortener',
});
module.exports=pool;

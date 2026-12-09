const fs = require('fs');
const path = require('path');
const pool = require('./db');

async function run(){
    const dir = path.join(__dirname, '..', 'migrations');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();

    for (const file of files){
        const sql = fs.readFileSync(path.join(dir, file), 'utf8');
        await pool.query(sql);
        console.log('applied', file);
    }
    await pool.end();
}

run().catch((err) => {
    console.log(err);
    process.exit(1);
});

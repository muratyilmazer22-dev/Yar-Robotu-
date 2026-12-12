#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');
const { getDatabaseUrl, secureDatabaseConnectionString } = require('../lib/db/connection-string');

async function main() {
  const url = getDatabaseUrl();
  if (!url) {
    console.error('DATABASE_URL is not configured; cannot apply migrations.');
    process.exitCode = 2;
    return;
  }
  const directory = path.join(__dirname, '..', 'db', 'migrations');
  const files = fs.readdirSync(directory).filter((file) => file.endsWith('.sql')).sort();
  const pool = new Pool({ connectionString: secureDatabaseConnectionString(url), max: 1, connectionTimeoutMillis: 10000 });
  try {
    for (const file of files) {
      const sql = fs.readFileSync(path.join(directory, file), 'utf8');
      const client = await pool.connect();
      try {
        await client.query('begin');
        await client.query(sql);
        await client.query('commit');
        console.log(`applied ${file}`);
      } catch (error) {
        await client.query('rollback').catch(() => {});
        throw new Error(`${file}: ${error.message}`);
      } finally {
        client.release();
      }
    }
  } finally {
    await pool.end().catch(() => {});
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

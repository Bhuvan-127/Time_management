'use strict';

const { Client } = require('pg');

async function main() {
    const schema = process.env.PG_SCHEMA || 'time_tracking';
    const vcap = process.env.VCAP_SERVICES ? JSON.parse(process.env.VCAP_SERVICES) : {};
    const pgBinding = (vcap['postgresql-db'] && vcap['postgresql-db'][0]) || null;
    if (!pgBinding || !pgBinding.credentials) {
        console.log('No VCAP_SERVICES postgresql-db binding found; skipping schema pre-creation.');
        return;
    }
    const c = pgBinding.credentials;
    const client = new Client({
        host: c.hostname || c.host,
        port: Number(c.port) || 5432,
        database: c.dbname || c.database,
        user: c.username || c.user,
        password: c.password,
        ssl: c.sslrootcert ? { ca: c.sslrootcert, rejectUnauthorized: false } : false
    });
    await client.connect();
    try {
        await client.query(`CREATE SCHEMA IF NOT EXISTS "${schema.replace(/"/g, '')}"`);
        console.log(`Ensured PostgreSQL schema "${schema}" exists.`);
    } finally {
        await client.end();
    }
}

main().catch((err) => {
    console.error('Failed to ensure PostgreSQL schema:', err);
    process.exit(1);
});

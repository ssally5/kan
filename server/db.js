import pg from 'pg';

let pool;
export function getPool() {
  if (!process.env.DATABASE_URL || process.env.DATABASE_URL.includes('USER:PASSWORD')) {
    throw Object.assign(new Error('Database not configured. Set DATABASE_URL and run npm run db:setup.'), { status: 503 });
  }
  if (!pool) {
    // Neon pooled URL supplies TLS options. Do not disable certificate validation.
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3,
      idleTimeoutMillis: 10000, connectionTimeoutMillis: 10000, statement_timeout: 10000 });
    pool.on('error', error => console.error('Idle database connection error:', error.code || 'unknown'));
  }
  return pool;
}
export const db = {
  query: (...args) => getPool().query(...args),
  connect: () => getPool().connect()
};

import {readFile} from 'node:fs/promises';
import {getPool} from '../server/db.js';
const pool=getPool();
try {
  await pool.query(await readFile(new URL('../db/schema.sql',import.meta.url),'utf8'));
  console.log('Kan schema ready.');
  // Optional index: separate from the required schema so it can be skipped.
  try {
    await pool.query(await readFile(new URL('../db/optional-search-indexes.sql',import.meta.url),'utf8'));
    console.log('English dictionary search index ready.');
  } catch (err) { console.warn('Optional pg_trgm index not created:',err.code || err.name); }
} finally { await pool.end(); }

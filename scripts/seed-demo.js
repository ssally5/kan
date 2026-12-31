import {words} from '../src/data.js';
import {getPool} from '../server/db.js';
const pool=getPool();
try {
  const result=await pool.query('SELECT count(*)::int AS count FROM dictionary_entries');
  if (result.rows[0].count) throw new Error('Demo seed requires an empty dictionary. Do not mix demo IDs with your real export.');
  for (const w of words) {
    await pool.query(`INSERT INTO dictionary_entries(id,simplified,traditional,pinyin,pinyin_numbered,definitions,hsk_level)
      VALUES ($1,$2,$3,$4,$4,$5,$6)`,[String(w.id+1),w.ch,w.tr,w.py,w.en.split('; '),w.hsk]);
  }
  console.log('Inserted 20 sample dictionary entries for testing. Not the full dictionary.');
} finally { await pool.end(); }

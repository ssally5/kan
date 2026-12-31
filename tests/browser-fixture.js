// Local smoke-test fixture only; never used for deployment.
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {createApp} from '../server/app.js';
import {words} from '../src/data.js';
const postgres=new PGlite();
await postgres.exec(await readFile(new URL('../db/schema.sql',import.meta.url),'utf8'));
for (const w of words) await postgres.query('INSERT INTO dictionary_entries(id,simplified,traditional,pinyin,pinyin_numbered,definitions,hsk_level) VALUES ($1,$2,$3,$4,$4,$5,$6)',[w.id+1,w.ch,w.tr,w.py,w.en.split('; '),w.hsk]);
const db={query:(...args)=>postgres.query(...args),connect:async()=>({query:(...args)=>postgres.query(...args),release(){}})};
createApp(db).listen(3001,'localhost',()=>console.log('Fixture API ready'));

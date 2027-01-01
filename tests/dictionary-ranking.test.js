import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {searchDictionary} from '../server/dictionary.js';

test('Chinese length breaks equal ranking ties after frequency priority',async()=>{
  const pg=new PGlite(),db={query:(...args)=>pg.query(...args)};
  await pg.exec(await readFile(new URL('../db/schema.sql',import.meta.url),'utf8'));
  await db.query(`INSERT INTO dictionary_entries(id,simplified,traditional,pinyin,pinyin_numbered,definitions) VALUES
    (31,'学习','學習','xue','xue2',ARRAY['to study']),
    (32,'学','學','xue','xue2',ARRAY['to study']),
    (33,'学习者','學習者','xue','xue2',ARRAY['to study'])`);
  const byPinyin=await searchDictionary(db,'xue','Pinyin');
  assert.deepEqual(byPinyin.slice(0,3).map(row=>row.id),["32","31","33"]);
  await db.query("INSERT INTO hsk_vocabulary(simplified,hsk_level,frequency) VALUES ('学习',1,5),('学',1,10)");
  const ranked=await searchDictionary(db,'xue','Pinyin');
  assert.equal(ranked[0].id,'31');
  await pg.close();
});

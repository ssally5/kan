import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {getAnnotations,saveAnnotation,restoreDefinition} from '../server/annotations.js';
import {listHistory,recordHistory,clearHistory} from '../server/search-history.js';

test('personal annotations are private, entry-specific, survive unsaving, and restore definition without notes',async()=>{
  const pg=new PGlite(),db={query:(...args)=>pg.query(...args)};
  await pg.exec(await readFile(new URL('../db/schema.sql',import.meta.url),'utf8'));
  const a='10000000-0000-4000-8000-000000000101',b='10000000-0000-4000-8000-000000000102';
  await db.query('INSERT INTO kan_profiles(user_id,username) VALUES($1,$2),($3,$4)',[a,'annotator_a',b,'annotator_b']);
  await db.query(`INSERT INTO dictionary_entries(id,simplified,traditional,pinyin,pinyin_numbered,definitions) VALUES
    (11,'学','學','xue','xue2',ARRAY['study']), (12,'学','學','xue2','xue2',ARRAY['learn'])`);
  await saveAnnotation(db,a,'11','Practice learning.', 'My own example\n我每天学习。');
  await saveAnnotation(db,a,'12','Second pronunciation.',null);
  await saveAnnotation(db,b,'11','User B meaning.',null);
  assert.equal((await getAnnotations(db,a,['11']))[0].custom_definition,'Practice learning.');
  assert.equal((await getAnnotations(db,b,['11']))[0].custom_definition,'User B meaning.');
  await db.query('DELETE FROM kan_saved_words WHERE user_id=$1 AND entry_id=11',[a]);
  const restored=await restoreDefinition(db,a,'11');
  assert.equal(restored.custom_definition,null);assert.equal(restored.notes,'My own example\n我每天学习。');
  assert.equal((await getAnnotations(db,a,['12'])).length,1);
  assert.equal((await db.query('SELECT definitions FROM dictionary_entries WHERE id=11')).rows[0].definitions[0],'study');
  await db.query('DELETE FROM kan_profiles WHERE user_id=$1',[b]);
  assert.equal((await getAnnotations(db,b)).length,0);
  await pg.close();
});

test('search history deduplicates equivalent intent and remains account-isolated',async()=>{
  const pg=new PGlite(),db={query:(...args)=>pg.query(...args)};
  await pg.exec(await readFile(new URL('../db/schema.sql',import.meta.url),'utf8'));
  const a='10000000-0000-4000-8000-000000000111',b='10000000-0000-4000-8000-000000000112';
  await db.query('INSERT INTO kan_profiles(user_id,username) VALUES($1,$2),($3,$4)',[a,'history_a',b,'history_b']);
  await recordHistory(db,a,' 学 ','Auto',null);await recordHistory(db,a,'学','Auto',null);await recordHistory(db,b,'工作','Auto',null);
  assert.equal((await listHistory(db,a)).length,1);assert.equal((await listHistory(db,a))[0].query,'学');
  assert.equal((await listHistory(db,b)).length,1);await clearHistory(db,a);
  assert.equal((await listHistory(db,a)).length,0);assert.equal((await listHistory(db,b)).length,1);
  await pg.close();
});

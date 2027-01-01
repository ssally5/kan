import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {listFolders,listFolderContents} from '../server/folders.js';
import {available,generate} from '../server/quiz.js';
import {previewEnrollment,enrollSources} from '../server/review.js';

test('virtual HSK folders, mixed quiz sources, and review enrollment deduplicate entries',async()=>{
  const pg=new PGlite(),db={query:(...args)=>pg.query(...args),connect:async()=>({query:(...args)=>pg.query(...args),release(){}})};
  await pg.exec(await readFile(new URL('../db/schema.sql',import.meta.url),'utf8'));
  const user='10000000-0000-4000-8000-000000000121';await db.query('INSERT INTO kan_profiles(user_id,username) VALUES($1,$2)',[user,'virtual_test']);
  await db.query(`INSERT INTO dictionary_entries(id,simplified,traditional,pinyin,pinyin_numbered,definitions) VALUES
    (21,'学','學','xue2','xue2',ARRAY['to study']), (22,'学','學','xiao2','xiao2',ARRAY['variant of something']),
    (23,'习','習','xi2','xi2',ARRAY['to practice']), (24,'罕','罕','han3','han3',ARRAY['variant of an uncommon word'])`);
  await db.query("INSERT INTO hsk_vocabulary(simplified,hsk_level,frequency,pinyin_variants) VALUES ('学',1,1,'xue2'),('习',1,2,'xi2'),('罕',1,3,'han3')");
  const folder='20000000-0000-4000-8000-000000000121';await db.query('INSERT INTO kan_folders(user_id,folder_id,name) VALUES($1,$2,$3)',[user,folder,'Personal']);
  await db.query('INSERT INTO kan_saved_words(user_id,entry_id) VALUES($1,21),($1,23)',[user]);
  await db.query('INSERT INTO kan_folder_words(user_id,folder_id,entry_id) VALUES($1,$2,21),($1,$2,23)',[user,folder]);
  const listed=await listFolders(db,user);assert.equal(listed.find(x=>x.folderId==='hsk:1').word_count,3);
  const hsk=await listFolderContents(db,user,'hsk:1',{limit:10});assert.deepEqual(hsk.entries.map(x=>x.id),['21','23','24']);
  const source={type:'folders',folderIds:[folder,'hsk:1','system:all']};assert.equal(await available(db,user,source),3);
  const quiz=await generate(db,user,source,null);assert.equal(quiz.entries.length,3);
  const preview=await previewEnrollment(db,user,['hsk:1']);assert.equal(preview.new,3);
  const result=await enrollSources(db,user,['hsk:1'],'UTC');assert.equal(result.added,3);
  const again=await previewEnrollment(db,user,['hsk:1']);assert.equal(again.active,3);assert.equal(again.new,0);
  const guestFolders=await listFolders(db,null);assert.equal(guestFolders.some(f=>f.folderId.startsWith('system:')),false);
  await pg.close();
});

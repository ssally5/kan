import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createApp} from '../server/app.js';

test('database quiz generation, drafts, ownership and result folders',async()=>{
  const postgres=new PGlite();
  const db={query:(...args)=>postgres.query(...args),connect:async()=>({query:(...args)=>postgres.query(...args),release(){}})};
  await postgres.exec(await readFile(new URL('../db/schema.sql',import.meta.url),'utf8'));
  await db.query(`INSERT INTO dictionary_entries(id,simplified,traditional,pinyin,pinyin_numbered,definitions,hsk_level)
    VALUES (9007199254740999,'学习','學習','xué xí','xue2 xi2',ARRAY['to study'],1),
      (2,'学校','學校','xué xiào','xue2 xiao4',ARRAY['school'],1),
      (3,'行','行','háng','hang2',ARRAY['profession'],2),
      (4,'行','行','xíng','xing2',ARRAY['to walk'],2),
      (5,'行','行','xíng','xing2',ARRAY['rare variant of 行'],2),
      (6,'僻','僻','pì','pi4',ARRAY['rare variant of 避'],6)`);
  await db.query(`INSERT INTO hsk_vocabulary(simplified,hsk_level,pinyin_variants)
    VALUES ('学习',1,'xue2 xi2'),('学校',1,'xue2 xiao4'),('行',2,'xing2 | hang2'),('僻',6,'pi4')`);
  const server=createApp(db).listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  const request=(path,body,cookie)=>fetch(base+path,{
    method:body===undefined?'GET':'POST',
    headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(cookie?{cookie}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  });
  try {
    const source={type:'hsk',levels:[1,2]};
    let response=await request('/api/quiz/count',{source});
    assert.equal(response.status,200);
    assert.equal((await response.json()).available,3);
    response=await request('/api/quiz/generate',{source,length:null});
    assert.equal(response.status,200);
    const generated=await response.json();
    assert.equal(generated.available,3);
    assert.equal(generated.entries.length,3);
    assert.ok(generated.entries.some(entry=>entry.id==='4'));
    assert.ok(!generated.entries.some(entry=>entry.id==='3'||entry.id==='5'));
    assert.equal((await (await request('/api/quiz/generate',{source,length:2})).json()).entries.length,2);
    assert.equal((await request('/api/quiz/generate',{source,length:0})).status,400);
    assert.equal((await request('/api/quiz/count',{source:{type:'hsk',levels:[]}})).status,400);
    const fallbackHsk=await (await request('/api/quiz/generate',{source:{type:'hsk',levels:[6]},length:null})).json();
    assert.equal(fallbackHsk.entries.length,1);
    assert.equal((await request('/api/quiz/draft')).status,401);
    const signup=await request('/api/auth/signup',{username:'quizuser',password:'strong-password'});
    assert.equal(signup.status,201);
    const cookie=signup.headers.get('set-cookie').split(';')[0];
    const signup2=await request('/api/auth/signup',{username:'quizother',password:'strong-password'});
    const other=signup2.headers.get('set-cookie').split(';')[0];
    await db.query(`INSERT INTO kan_review_progress(user_id,word_id,level,due)
      SELECT user_id,2,4,'2030-01-01T00:00:00Z' FROM kan_profiles WHERE username='quizuser'`);
    const first=await (await request('/api/folders/create',{name:'First'},cookie)).json();
    const second=await (await request('/api/folders/create',{name:'Second'},cookie)).json();
    const folderIds=[first.folderId,second.folderId];
    assert.equal((await request('/api/folders/memberships',{entryId:'9007199254740999',folderIds},cookie)).status,200);
    assert.equal((await request('/api/folders/memberships',{entryId:'2',folderIds:[second.folderId]},cookie)).status,200);
    const savedBefore=await db.query('SELECT saved_at FROM kan_saved_words WHERE entry_id=$1',['9007199254740999']);
    const folderSource={type:'folders',folderIds};
    assert.equal((await (await request('/api/quiz/count',{source:folderSource},cookie)).json()).available,2);
    assert.equal((await (await request('/api/quiz/generate',{source:folderSource,length:null},cookie)).json()).entries.length,2);
    assert.equal((await request('/api/quiz/generate',{source:folderSource,length:null},other)).status,403);
    assert.equal((await request('/api/quiz/generate',{source:folderSource,length:null})).status,401);
    const ids=['9007199254740999','2','4'];
    const initial={ids,grades:[],index:0,layout:0,script:'traditional',revealed:[],source};
    response=await request('/api/quiz/draft/save',{quizId:null,version:null,state:initial},cookie);
    assert.equal(response.status,200);
    let draft=await response.json();
    assert.equal((await request('/api/quiz/draft/save',{quizId:null,version:null,state:initial},cookie)).status,409);
    for(let layout=0;layout<6;layout++){
      response=await request('/api/quiz/draft/save',{...draft,state:{...initial,layout}},cookie);
      assert.equal(response.status,200);
      draft=await response.json();
      const restored=await (await request('/api/quiz/draft',undefined,cookie)).json();
      assert.equal(restored.state.layout,layout);
      assert.deepEqual(restored.entries.map(entry=>entry.id),ids);
    }
    const progressed={...initial,index:1,grades:['Wrong'],revealed:['py']};
    const stale={...draft};
    assert.equal((await request('/api/quiz/draft/save',{...draft,state:{...progressed,grades:['Cheat']}},cookie)).status,400);
    response=await request('/api/quiz/draft/save',{...draft,state:progressed},cookie);
    assert.equal(response.status,200);
    draft=await response.json();
    assert.equal((await request('/api/quiz/draft/save',{...stale,state:progressed},cookie)).status,409);
    assert.equal((await request('/api/quiz/draft/delete',draft,other)).status,409);
    const restored=await (await request('/api/quiz/draft',undefined,cookie)).json();
    assert.deepEqual(restored.state.grades,['Wrong']);
    assert.deepEqual(restored.state.revealed,['py']);
    assert.equal((await request('/api/quiz/draft/delete',draft,cookie)).status,200);
    assert.equal(await (await request('/api/quiz/draft',undefined,cookie)).json(),null);
    response=await request('/api/quiz/save-folder',{name:'Results',ids},cookie);
    assert.equal(response.status,200);
    const resultFolder=await response.json();
    assert.equal(resultFolder.added,3);
    assert.equal(resultFolder.alreadyPresent,0);
    response=await request('/api/quiz/save-folder',{folderId:resultFolder.folderId,ids:[ids[0],'2']},cookie);
    assert.deepEqual(await response.json(),{folderId:resultFolder.folderId,name:'Results',added:0,alreadyPresent:2});
    response=await request('/api/quiz/save-folder',{folderId:first.folderId,ids},cookie);
    const existingResult=await response.json();
    assert.equal(existingResult.added,2);
    assert.equal(existingResult.alreadyPresent,1);
    assert.equal((await request('/api/quiz/save-folder',{folderId:first.folderId,ids},other)).status,403);
    assert.equal((await request('/api/quiz/save-folder',{name:'Both',folderId:first.folderId,ids},cookie)).status,400);
    assert.equal((await request('/api/quiz/save-folder',{name:'Missed',ids:[ids[0]]},cookie)).status,200);
    assert.equal((await request('/api/quiz/save-folder',{name:'Results',ids},cookie)).status,409);
    const savedAfter=await db.query('SELECT saved_at FROM kan_saved_words WHERE entry_id=$1',['9007199254740999']);
    assert.equal(new Date(savedAfter.rows[0].saved_at).getTime(),new Date(savedBefore.rows[0].saved_at).getTime());
    const oldFolder=await (await request('/api/folders/contents',{folderId:first.folderId},cookie)).json();
    assert.deepEqual(new Set(oldFolder.entries.map(entry=>entry.id)),new Set(ids));
    const saved=await db.query('SELECT entry_id FROM kan_saved_words');
    assert.equal(saved.rows.length,3);
    const review=await db.query('SELECT word_id,level,due FROM kan_review_progress');
    assert.equal(review.rows.length,1);
    assert.equal(review.rows[0].word_id,2);
    assert.equal(review.rows[0].level,4);
    assert.equal(new Date(review.rows[0].due).toISOString(),'2030-01-01T00:00:00.000Z');
    assert.equal((await request('/api/quiz/save-folder',{name:'Invalid',ids:['9999']},cookie)).status,400);
    assert.ok(!(await (await request('/api/folders',undefined,cookie)).json()).some(folder=>folder.name==='Invalid'));
  } finally {
    await new Promise(resolve=>server.close(resolve));
    await postgres.close();
  }
});

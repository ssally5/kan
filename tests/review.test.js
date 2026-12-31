import test from 'node:test';
import assert from 'node:assert/strict';
import {gradeTransition,addCalendarDays,localDate,DEFAULT_INTERVALS} from '../server/review.js';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {enroll,dueCards,grade,dashboard,updateSettings,advanceEmptySession} from '../server/review.js';

test('custom grade algorithm covers all six levels',()=>{
  for(let level=1;level<=6;level++){
    assert.deepEqual(gradeTransition(level,'wrong'),{level:1,completed:false,interval:1});
    assert.deepEqual(gradeTransition(level,'right'),{level,completed:false,interval:DEFAULT_INTERVALS[level-1]});
    if(level<6)assert.deepEqual(gradeTransition(level,'easy'),{level:level+1,completed:false,interval:DEFAULT_INTERVALS[level]});
  }
  assert.deepEqual(gradeTransition(6,'easy'),{level:6,completed:true,interval:null});
});

test('calendar intervals advance by date across daylight saving boundaries',()=>{
  assert.equal(addCalendarDays('2026-03-07',1),'2026-03-08');
  assert.equal(addCalendarDays('2026-11-01',1),'2026-11-02');
  assert.equal(localDate(new Date('2026-03-08T06:30:00Z'),'America/Denver'),'2026-03-07');
  assert.equal(localDate(new Date('2026-03-08T08:30:00Z'),'America/Denver'),'2026-03-08');
});

test('custom positive intervals are applied to the resulting level',()=>{
  const custom=[2,4,6,8,10,12];
  assert.deepEqual(gradeTransition(2,'wrong',custom),{level:1,completed:false,interval:2});
  assert.deepEqual(gradeTransition(2,'right',custom),{level:2,completed:false,interval:4});
  assert.deepEqual(gradeTransition(2,'easy',custom),{level:3,completed:false,interval:6});
});

test('database enrollment preserves active progress and grading is optimistic',async()=>{
  const postgres=new PGlite(),db={query:(...args)=>postgres.query(...args),connect:async()=>({query:(...args)=>postgres.query(...args),release(){}})};
  await postgres.exec(await readFile(new URL('../db/schema.sql',import.meta.url),'utf8'));
  const user='10000000-0000-4000-8000-000000000001';
  const otherUser='10000000-0000-4000-8000-000000000002';
  await db.query('INSERT INTO kan_profiles(user_id,username) VALUES($1,$2)',[user,'reviewer']);
  await db.query('INSERT INTO kan_profiles(user_id,username) VALUES($1,$2)',[otherUser,'reviewer_two']);
  await db.query(`INSERT INTO dictionary_entries(id,simplified,traditional,pinyin,pinyin_numbered,definitions) VALUES(1,'学','學','xue','xue2',ARRAY['study'])`);
  await enroll(db,user,['1'],'America/Denver');
  const folder='20000000-0000-4000-8000-000000000001';
  await db.query('INSERT INTO kan_folders(user_id,folder_id,name) VALUES($1,$2,$3)',[user,folder,'Review folder']);
  await db.query('INSERT INTO kan_folder_words(user_id,folder_id,entry_id) VALUES($1,$2,1)',[user,folder]);
  await db.query('DELETE FROM kan_folders WHERE user_id=$1 AND folder_id=$2',[user,folder]);
  assert.equal((await db.query('SELECT count(*)::int AS count FROM kan_review_cards WHERE user_id=$1',[user])).rows[0].count,1);
  assert.equal((await dashboard(db,otherUser,'America/Denver')).active,0);
  await assert.rejects(()=>grade(db,otherUser,'1','right','0','America/Denver'),e=>e.status===409);
  let due=await dueCards(db,user,'America/Denver');
  assert.equal(due.length,1);assert.equal(due[0].level,1);
  await grade(db,user,'1','right','0','America/Denver');
  await enroll(db,user,['1'],'America/Denver');
  let state=await dashboard(db,user,'America/Denver');
  assert.equal(state.active,1);assert.equal(state.levels[0],1);assert.equal(state.due,0);
  await assert.rejects(()=>grade(db,user,'1','easy','0','America/Denver'),e=>e.status===409);
  await updateSettings(db,user,{mode:'sessions',intervals:[1,2,3,5,7,10],timeZone:'America/Denver'});
  state=await dashboard(db,user,'America/Denver');assert.equal(state.mode,'sessions');
  assert.equal((await dueCards(db,user,'America/Denver')).length,0);
  assert.equal((await advanceEmptySession(db,user)).completedSessions,1);
  assert.equal((await dueCards(db,user,'America/Denver')).length,1);
  await postgres.close();
});

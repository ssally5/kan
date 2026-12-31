import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createApp} from '../server/app.js';

test('preferences migrate safely, validate partial updates and remain account-specific',async()=>{
  const postgres=new PGlite();
  const db={query:(...args)=>postgres.query(...args),connect:async()=>({query:(...args)=>postgres.query(...args),release(){}})};
  await postgres.exec(await readFile(new URL('../db/schema.sql',import.meta.url),'utf8'));
  const server=createApp(db).listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  const request=(path,body,cookie,method)=>fetch(base+path,{
    method:method||(body===undefined?'GET':'POST'),
    headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(cookie?{cookie}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  });
  try {
    assert.equal((await request('/api/preferences')).status,401);
    const signup=await request('/api/auth/signup',{username:'preferenceuser',password:'strong-password'});
    assert.equal(signup.status,201);
    const cookie=signup.headers.get('set-cookie').split(';')[0];
    const otherSignup=await request('/api/auth/signup',{username:'preferenceother',password:'strong-password'});
    const other=otherSignup.headers.get('set-cookie').split(';')[0];
    await db.query(`INSERT INTO kan_preferences(user_id,traditional)
      SELECT user_id,true FROM kan_profiles WHERE username='preferenceuser'`);
    const migration=await readFile(new URL('../db/migrations/001_user_preferences.sql',import.meta.url),'utf8');
    await postgres.exec(migration);
    await postgres.exec(migration);
    assert.deepEqual(await (await request('/api/preferences',undefined,cookie)).json(),
      {characterScript:'traditional',defaultQuizLayout:0,defaultReviewLayout:0});
    assert.deepEqual(await (await request('/api/preferences',undefined,other)).json(),
      {characterScript:'simplified',defaultQuizLayout:0,defaultReviewLayout:0});
    assert.equal((await request('/api/preferences/update',{defaultQuizLayout:4},cookie)).status,200);
    assert.equal((await request('/api/preferences/update',{defaultReviewLayout:5},cookie)).status,200);
    assert.equal((await request('/api/preferences/update',{characterScript:'invalid'},cookie)).status,400);
    assert.equal((await request('/api/preferences/update',{defaultQuizLayout:6},cookie)).status,400);
    assert.equal((await request('/api/preferences/update',{userId:'other'},cookie)).status,400);
    assert.equal((await request('/api/preferences/update',{constructor:'bad'},cookie)).status,400);
    assert.deepEqual(await (await request('/api/preferences',undefined,cookie)).json(),
      {characterScript:'traditional',defaultQuizLayout:4,defaultReviewLayout:5});
    assert.equal((await (await request('/api/preferences',undefined,other)).json()).defaultQuizLayout,0);
    await db.query(`INSERT INTO kan_review_progress(user_id,word_id,level)
      SELECT user_id,1,4 FROM kan_profiles WHERE username='preferenceuser'`);
    assert.equal((await request('/api/account/state',{state:{history:[]}},cookie,'PUT')).status,200);
    assert.equal((await db.query('SELECT level FROM kan_review_progress')).rows[0].level,4);
    assert.equal((await request('/api/account',{confirmation:'DELETE',password:'strong-password'},cookie,'DELETE')).status,200);
    const rows=await db.query('SELECT count(*)::int AS count FROM kan_user_preferences');
    assert.equal(rows.rows[0].count,1);
  } finally {
    await new Promise(resolve=>server.close(resolve));
    await postgres.close();
  }
});

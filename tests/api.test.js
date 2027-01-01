import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import bcrypt from 'bcryptjs';
import {createApp} from '../server/app.js';
import {sha256,IDLE_SESSION_MS} from '../server/auth.js';

test('Postgres schema, dictionary and authentication routes',async()=>{
  const postgres=new PGlite();
  const db={query:(...args)=>postgres.query(...args),connect:async()=>({query:(...args)=>postgres.query(...args),release(){}})};
  await postgres.exec(await readFile(new URL('../db/schema.sql',import.meta.url),'utf8'));
  await db.query(`INSERT INTO dictionary_entries(id,simplified,traditional,pinyin,pinyin_numbered,definitions,hsk_level)
    VALUES (9007199254740999,'学习','學習','xué xí','xue2 xi2',ARRAY['to study','to learn'],NULL),
    (2,'朋友','朋友','péng you','peng2 you5',ARRAY['friend'],1),
    (3,'学校','學校','xué xiào','xue2 xiao4',ARRAY['school'],1),
    (4,'绿色','綠色','lǜ sè','lu:4 se4',ARRAY['green'],NULL),
    (5,'是','是','shì','shi4',ARRAY['to be','yes'],1),
    (6,'爱','愛','ài','ai4',ARRAY['love','to love'],1),
    (7,'学','學','xué','xue2',ARRAY['to study','to learn'],1),
    (8,'学生','學生','xué sheng','xue2 sheng5',ARRAY['student'],1),
    (9,'的','的','de','de5',ARRAY['possessive particle'],1),
    (10,'的','的','dì','di4',ARRAY['aim','goal'],NULL),
    (11,'姓氏的','姓氏的','xìng shì de','xing4 shi4 de5',ARRAY['possessive','archaic variant of 的'],NULL)`);
  await db.query(`INSERT INTO hsk_vocabulary(simplified,hsk_level,frequency,pinyin_variants)
    VALUES ('学习',1,50,NULL),('是',1,5,NULL),('爱',1,20,NULL),
    ('学',1,10,NULL),('学校',1,100,NULL),('学生',1,80,NULL),
    ('的',1,1,'de | dì'),('姓氏的',1,1000000,NULL)`);
  const server=createApp(db).listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const get=(path,cookie)=>fetch(base+path,{headers:cookie?{cookie}:{}});
  const post=(path,body,headers={})=>fetch(base+path,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
  try {
    assert.equal((await get('/api/health')).status,200);
    for(const [query,mode,expected] of [['学习','Auto','学习'],['學習','Auto','学习'],['xue2 xi2','Pinyin','学习'],['xué xí','Auto','学习'],['peng you','Pinyin','朋友'],['friend','English','朋友'],['lu:4 se4','Pinyin','绿色'],['我们一起去学校','Auto','学校']]){
      const response=await post('/api/dictionary/search',{query,mode});
      assert.equal(response.status,200);
      const entries=await response.json();
      assert.ok(entries.some(entry=>entry.simplified===expected),query);
      if(query==='学习'){
        assert.equal(entries[0].id,'9007199254740999');
        assert.equal(entries[0].hsk_level,1);
      }
    }
    const first=async(query,mode)=>{const response=await post('/api/dictionary/search',{query,mode});assert.equal(response.status,200);return (await response.json())[0]?.simplified};
    assert.equal(await first('shi','Pinyin'),'是');
    assert.equal(await first('love','English'),'爱');
    assert.equal((await (await post('/api/dictionary/search',{query:'de',mode:'Pinyin'})).json())[0].pinyin,'de');
    assert.equal(await first('学','Auto'),'学');
    assert.equal(await first('xue2 xi2','Pinyin'),'学习');
    assert.deepEqual(await (await post('/api/dictionary/search',{query:"%' OR 1=1 --",mode:'English'})).json(),[]);
    assert.equal((await post('/api/dictionary/search',{query:'a',mode:'bad'})).status,400);
    const account={username:'learner',password:'Secret-password-123',recoveryEmail:'learner@example.com'};
    assert.equal((await post('/api/auth/signup',{...account,password:'short'})).status,400);
    assert.equal((await post('/api/auth/signup',account,{origin:'https://evil.example'})).status,403);
    const signupResponse=await post('/api/auth/signup',account);
    assert.equal(signupResponse.status,201);
    assert.equal((await signupResponse.json()).username,'learner');
    const signupCookie=signupResponse.headers.get('set-cookie').split(';')[0];
    assert.deepEqual(await (await get('/api/auth/me',signupCookie)).json(),{
      username:'learner',recoveryEmail:'learner@example.com',recoveryEmailVerified:false
    });
    assert.equal((await post('/api/auth/signup',{...account,username:'LEARNER'})).status,409);
    assert.equal((await post('/api/auth/login',{...account,password:'wrongwrong'})).status,401);
    const response=await post('/api/auth/login',account);
    assert.equal(response.status,200);
    assert.equal((await response.clone().json()).username,'learner');
    const rawCookie=response.headers.get('set-cookie');
    assert.match(rawCookie,/HttpOnly/i);
    assert.match(rawCookie,/SameSite=Lax/i);
    assert.match(rawCookie,/Expires=/i);
    const cookie=rawCookie.split(';')[0];
    const meResponse=await get('/api/auth/me',cookie);
    assert.deepEqual(await meResponse.json(),{
      username:'learner',recoveryEmail:'learner@example.com',recoveryEmailVerified:false
    });
    assert.match(meResponse.headers.get('set-cookie'),/Expires=/i,'authenticated activity refreshes the persistent cookie');
    const token=cookie.slice(cookie.indexOf('=')+1);
    const sessionRow=(await db.query('SELECT created_at,expires_at FROM kan_sessions WHERE token_hash=$1',[sha256(token)])).rows[0];
    assert.ok(Math.abs((new Date(sessionRow.expires_at)-new Date(sessionRow.created_at))-IDLE_SESSION_MS)<1500,
      'new sessions start with a 30-day database expiry');
    const savedPost=(path,body,cookies)=>fetch(base+path,{method:'POST',headers:{'content-type':'application/json',cookie:cookies},body:JSON.stringify(body)});
    assert.equal((await savedPost('/api/saved/add',{entryId:'9007199254740999'},cookie)).status,200);
    assert.equal((await savedPost('/api/saved/add',{entryId:'9007199254740999'},cookie)).status,200);
    assert.equal((await savedPost('/api/saved/add',{entryId:'999999999999999999'},cookie)).status,404);
    assert.equal((await savedPost('/api/saved/add',{entryId:'9007199254740999'})).status,401);
    let savedResponse=await get('/api/saved?limit=10&offset=0',cookie);
    assert.equal(savedResponse.status,200);
    let savedPage=await savedResponse.json();
    assert.equal(savedPage.total,1);
    assert.equal(savedPage.entries[0].id,'9007199254740999');
    assert.equal(savedPage.entries[0].simplified,'学习');
    const secondSignup=await post('/api/auth/signup',{username:'otherlearner',password:'Other-password-123',recoveryEmail:''});
    assert.equal(secondSignup.status,201);
    const otherCookie=secondSignup.headers.get('set-cookie').split(';')[0];
    assert.equal((await get('/api/saved',otherCookie)).status,200);
    assert.equal((await (await get('/api/saved',otherCookie)).json()).entries.length,0);
    assert.equal((await savedPost('/api/saved/remove',{entryId:'9007199254740999'},otherCookie)).status,200);
    assert.equal((await savedPost('/api/folders/create',{name:'Study A'},cookie)).status,201);
    let folderList=await (await get('/api/folders',cookie)).json();
    assert.equal(folderList.length,9);
    const folderA=folderList.find(folder=>folder.name==='Study A').folderId;
    assert.equal((await savedPost('/api/folders/create',{name:'Study B'},cookie)).status,201);
    folderList=await (await get('/api/folders',cookie)).json();
    const folderB=folderList.find(f=>f.name==='Study B').folderId;
    assert.equal((await savedPost('/api/folders/create',{name:'study a'},cookie)).status,409);
    assert.equal((await savedPost('/api/saved/add',{entryId:'9007199254740999'},cookie)).status,200);
    assert.equal((await savedPost('/api/folders/memberships',{entryId:'9007199254740999',folderIds:[folderA,folderB]},cookie)).status,200);
    let savedCount=await db.query('SELECT entry_id FROM kan_saved_words');
    assert.equal(savedCount.rows.length,1);
    assert.equal((await savedPost('/api/folders/delete',{folderIds:[folderA]},cookie)).status,200);
    let union=await (await savedPost('/api/folders/union',{folderIds:[folderB]},cookie)).json();
    assert.equal(union.length,1);
    assert.equal((await savedPost('/api/folders/delete',{folderIds:[folderB]},cookie)).status,200);
    const unorganized=await (await get('/api/saved',cookie)).json();
    assert.equal(unorganized.entries.length,1);
    assert.equal((await savedPost('/api/folders/create',{name:'   '},cookie)).status,400);
    assert.equal((await savedPost('/api/folders/union',{folderIds:[folderA]},otherCookie)).status,403);
    assert.equal((await savedPost('/api/saved/remove',{entryId:'9007199254740999'},cookie)).status,200);
    savedResponse=await get('/api/saved',cookie);
    assert.equal((await savedResponse.json()).entries.length,0);
    const put=(path,body,cookies)=>fetch(base+path,{method:'PUT',headers:{'content-type':'application/json',...(cookies?{cookie:cookies}: {})},body:JSON.stringify(body)});
    assert.equal((await fetch(base+'/api/account/profile',{method:'PUT',headers:{'content-type':'application/json',origin:'https://evil.example',cookie},body:JSON.stringify({username:'learner'})})).status,403);
    const remove=(path,body,cookies)=>fetch(base+path,{method:'DELETE',headers:{'content-type':'application/json',cookie:cookies},body:JSON.stringify(body)});
    await db.query("UPDATE kan_profiles SET recovery_email_verified=true WHERE username='learner'");
    const unchanged=await put('/api/account/profile',{username:'learner',recoveryEmail:'learner@example.com'},cookie);
    assert.equal((await unchanged.json()).recoveryEmailVerified,true);
    assert.equal((await put('/api/account/profile',{username:'learner2',recoveryEmail:''},cookie)).status,200);
    assert.equal((await (await get('/api/auth/me',cookie)).json()).recoveryEmailVerified,false);
    assert.equal((await put('/api/account/state',{state:{folders:[{id:1,name:'Test',words:[1]}],review:{},completed:[],history:[],preferences:{traditional:false,schedule:'days',intervals:[1,2,3,5,7,10]}}},cookie)).status,200);
    const stateResponse=await get('/api/account/state',cookie);
    assert.equal(stateResponse.status,200);
    assert.equal((await put('/api/account/password',{currentPassword:'Secret-password-123',newPassword:'New-secret-123'},cookie)).status,200);
    assert.equal((await get('/api/auth/me',cookie)).status,200);
    assert.equal(await (await get('/api/auth/me',signupCookie)).json(),null,'password change revokes other sessions but keeps the current one');
    assert.equal((await post('/api/auth/login',{username:'learner2',password:'Secret-password-123'})).status,401);
    assert.equal((await post('/api/auth/login',{username:'learner2',password:'New-secret-123'})).status,200);
    assert.equal((await remove('/api/account',{confirmation:'DELETE',password:'wrong'},cookie)).status,401);
    assert.equal((await remove('/api/account',{confirmation:'DELETE',password:'New-secret-123'},cookie)).status,200);
    assert.equal((await get('/api/auth/me',cookie)).status,200);
    assert.deepEqual(await (await get('/api/auth/me')).json(),null);
    assert.equal((await post('/api/auth/logout',{}, {cookie})).status,200);
    assert.deepEqual(await (await get('/api/auth/me',cookie)).json(),null);
    const legacyHash=await bcrypt.hash('existing-password',8);
    await db.query("INSERT INTO kan_profiles(user_id,username) VALUES ('00000000-0000-4000-8000-000000000001','legacy')");
    await db.query("INSERT INTO kan_accounts(user_id,password_hash) VALUES ('00000000-0000-4000-8000-000000000001',$1)",[legacyHash]);
    const legacyLogin=await post('/api/auth/login',{username:'legacy',password:'existing-password'});
    assert.equal(legacyLogin.status,200);
    const legacyCookie=legacyLogin.headers.get('set-cookie').split(';')[0];
    const legacyToken=legacyCookie.slice(legacyCookie.indexOf('=')+1);
    await db.query('UPDATE kan_sessions SET expires_at=now()-interval \'1 minute\' WHERE token_hash=$1',[sha256(legacyToken)]);
    assert.equal(await (await get('/api/auth/me',legacyCookie)).json(),null);
    const guestSearch=await post('/api/dictionary/search',{query:'friend',mode:'English'},{cookie:legacyCookie});
    assert.equal(guestSearch.status,200,'expired account cookies do not block guest dictionary use');
    assert.match(guestSearch.headers.get('set-cookie'),/Expires=/i,'expired cookie is cleared');
    const expiredProtected=await get('/api/saved',legacyCookie);
    assert.equal(expiredProtected.status,401);
    assert.match(expiredProtected.headers.get('set-cookie'),/Expires=/i);
    const deleted=await db.query("SELECT 1 FROM kan_profiles WHERE lower(username)=lower('learner2')");
    assert.equal(deleted.rows.length,0);
    const stored=await db.query("SELECT password_hash FROM kan_accounts a JOIN kan_profiles p USING(user_id) WHERE username='legacy'");
    assert.match(stored.rows[0].password_hash,/^\$2[aby]\$/);
  } finally {
    await new Promise(resolve=>server.close(resolve));
    await postgres.close();
  }
});

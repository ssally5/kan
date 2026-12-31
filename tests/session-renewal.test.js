import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {session,sha256,IDLE_SESSION_MS,ABSOLUTE_SESSION_MS} from '../server/auth.js';

test('sessions renew from database time, stop at 90 days, and remain independent',async()=>{
  const postgres=new PGlite();
  const db={query:(...args)=>postgres.query(...args)};
  await postgres.exec(await readFile(new URL('../db/schema.sql',import.meta.url),'utf8'));
  const userId='00000000-0000-4000-8000-000000000001';
  await db.query("INSERT INTO kan_profiles(user_id,username) VALUES($1,'sessiontest')",[userId]);
  await db.query("INSERT INTO kan_accounts(user_id,password_hash) VALUES($1,'not-used')",[userId]);
  const tokens=['A'.repeat(43),'B'.repeat(43),'C'.repeat(43)];
  const add=async(token,createdDaysAgo,expiryDaysFromNow)=>db.query(`INSERT INTO kan_sessions(token_hash,user_id,created_at,expires_at)
    VALUES($1,$2,now()-($3::double precision*interval '1 day'),now()+($4::double precision*interval '1 day'))`,
    [sha256(token),userId,createdDaysAgo,expiryDaysFromNow]);
  const remaining=async token=>(await db.query('SELECT extract(epoch from (expires_at-now()))/86400 AS days FROM kan_sessions WHERE token_hash=$1',[sha256(token)])).rows[0]?.days;
  try{
    assert.equal(IDLE_SESSION_MS,30*24*60*60*1000);
    assert.equal(ABSOLUTE_SESSION_MS,90*24*60*60*1000);
    for(const [age,oldExpiry,expected] of [[0,30,30],[10,20,30],[25,15,30],[50,5,30],[70,10,20],[89,1,1]]){
      const token=tokens[0];
      await db.query('DELETE FROM kan_sessions WHERE token_hash=$1',[sha256(token)]);
      await add(token,age,oldExpiry);
      const createdBefore=(await db.query('SELECT created_at FROM kan_sessions WHERE token_hash=$1',[sha256(token)])).rows[0].created_at;
      const account=await session(db,token);
      assert.ok(account,`day ${age} remains valid`);
      assert.ok(Math.abs((await remaining(token))-expected)<0.01,`day ${age} expiry is clamped correctly`);
      const createdAfter=(await db.query('SELECT created_at FROM kan_sessions WHERE token_hash=$1',[sha256(token)])).rows[0].created_at;
      assert.equal(new Date(createdAfter).getTime(),new Date(createdBefore).getTime(),'renewal leaves created_at unchanged');
    }
    await db.query('DELETE FROM kan_sessions WHERE token_hash=$1',[sha256(tokens[0])]);
    await add(tokens[0],90,1);
    assert.equal(await session(db,tokens[0]),null,'90-day absolute expiry cannot be renewed');
    assert.ok(Math.abs((await remaining(tokens[0]))-1)<0.01,'absolute-expired row is not changed');
    await db.query('DELETE FROM kan_sessions WHERE token_hash=$1',[sha256(tokens[0])]);
    await add(tokens[0],40,-0.001);
    assert.equal(await session(db,tokens[0]),null,'idle-expired row cannot be resurrected');
    await db.query('DELETE FROM kan_sessions WHERE token_hash=$1',[sha256(tokens[0])]);
    await add(tokens[0],2,5);
    await add(tokens[1],2,5);
    await Promise.all(Array.from({length:8},()=>session(db,tokens[0])));
    assert.ok(Math.abs((await remaining(tokens[0]))-30)<0.01);
    assert.ok(Math.abs((await remaining(tokens[1]))-5)<0.01,'activity renews only the matching device');
    await db.query('DELETE FROM kan_sessions WHERE token_hash=$1',[sha256(tokens[1])]);
    assert.equal(await session(db,tokens[1]),null,'revoked token is invalid');
    await db.query('DELETE FROM kan_accounts WHERE user_id=$1',[userId]);
    assert.equal(await session(db,tokens[0]),null,'session requires a live account');
  }finally{await postgres.close();}
});

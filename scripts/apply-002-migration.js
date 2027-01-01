import {readFile} from 'node:fs/promises';
import {getPool} from '../server/db.js';

const pool=getPool();
try{
  const before=await pool.query(`SELECT to_regclass('dictionary_entries') IS NOT NULL AS dictionary_exists,
    to_regclass('hsk_vocabulary') IS NOT NULL AS hsk_exists,
    to_regclass('kan_word_annotations') IS NOT NULL AS annotations_exists,
    to_regclass('kan_search_history') IS NOT NULL AS history_exists,
    (SELECT count(*) FROM dictionary_entries)::bigint AS dictionary_rows,
    (SELECT count(*) FROM hsk_vocabulary)::bigint AS hsk_rows`);
  const schema=before.rows[0];
  if(!schema.dictionary_exists||!schema.hsk_exists)throw new Error('Expected shared dictionary tables are missing.');
  console.log(`Before migration: dictionary_entries=${schema.dictionary_rows}, hsk_vocabulary=${schema.hsk_rows}, annotations=${schema.annotations_exists}, search_history=${schema.history_exists}`);
  if(schema.dictionary_rows!=='125365'||schema.hsk_rows!=='4991')console.warn('Shared dictionary counts differ from the requested baseline; no shared data will be changed.');
  if(!schema.annotations_exists||!schema.history_exists){
    await pool.query(await readFile(new URL('../db/migrations/002_personal_annotations_and_search_history.sql',import.meta.url),'utf8'));
    console.log('Migration 002 applied.');
  }else console.log('Migration 002 already present; no changes applied.');
  const after=await pool.query(`SELECT to_regclass('kan_word_annotations') IS NOT NULL AS annotations_exists,to_regclass('kan_search_history') IS NOT NULL AS history_exists,(SELECT count(*) FROM dictionary_entries)::bigint AS dictionary_rows,(SELECT count(*) FROM hsk_vocabulary)::bigint AS hsk_rows`);
  console.log(`After migration: dictionary_entries=${after.rows[0].dictionary_rows}, hsk_vocabulary=${after.rows[0].hsk_rows}, annotations=${after.rows[0].annotations_exists}, search_history=${after.rows[0].history_exists}`);
}finally{await pool.end();}

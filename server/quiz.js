import {randomUUID} from 'node:crypto';

const error=(status,message)=>Object.assign(new Error(message),{status});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validId=id=>typeof id==='string' && /^[1-9]\d{0,18}$/.test(id) && BigInt(id)<=9223372036854775807n;
const validVersion=v=>typeof v==='string' && /^(0|[1-9]\d{0,18})$/.test(v) && BigInt(v)<=9223372036854775807n;
const unique=items=>new Set(items).size===items.length;

function sourceInput(source) {
  if (!source || typeof source!=='object') throw error(400,'Choose a quiz source.');
  if (source.type==='hsk') {
    if (!Array.isArray(source.levels) || !source.levels.length || !source.levels.every(n=>Number.isInteger(n) && n>=1 && n<=6))
      throw error(400,'Choose at least one HSK level.');
    return {type:'hsk',levels:[...new Set(source.levels)]};
  }
  if (source.type==='folders') {
    if (!Array.isArray(source.folderIds) || !source.folderIds.length || source.folderIds.length>1000 ||
        !source.folderIds.every(id=>typeof id==='string' && (uuid.test(id)||/^hsk:[1-6]$/.test(id)||['system:all','system:unorganized'].includes(id))))
      throw error(400,'Choose at least one valid folder.');
    return {type:'folders',folderIds:[...new Set(source.folderIds)]};
  }
  throw error(400,'Invalid quiz source.');
}

async function checkFolders(db,userId,ids) {
  const personal=ids.filter(id=>uuid.test(id));if(personal.length&&!userId)throw error(401,'Sign in to quiz personal folders.');
  if(personal.length){const {rows}=await db.query('SELECT folder_id FROM kan_folders WHERE user_id=$1 AND folder_id=ANY($2::uuid[])',[userId,personal]);if(rows.length!==personal.length)throw error(403,'One or more folders do not belong to this account.');}
}

const columns=`d.id::text AS id,d.simplified,d.traditional,d.pinyin,d.pinyin_numbered,d.definitions,
  COALESCE(d.hsk_level,h.hsk_level) AS hsk_level`;
const commonDefinition=`NOT EXISTS (SELECT 1 FROM unnest(d.definitions) definition
  WHERE lower(btrim(definition)) ~ '^(variant of|old variant of|archaic variant of|unofficial variant of|dialect variant of|rare variant of|surname|abbr\\. for|archaic form of)')`;
const hskCandidates=`FROM hsk_vocabulary h
  JOIN LATERAL (
    SELECT d.* FROM dictionary_entries d WHERE d.simplified=h.simplified
    ORDER BY CASE WHEN ${commonDefinition} THEN 0 ELSE 1 END,
      CASE WHEN h.pinyin_variants IS NOT NULL AND (
        regexp_replace(translate(replace(lower(d.pinyin_numbered),'u:','v'),'ü','v'),'[[:space:]''’·-]+','','g') =
        regexp_replace(translate(replace(lower(split_part(h.pinyin_variants,' | ',1)),'u:','v'),'ü','v'),'[[:space:]''’·-]+','','g')
        OR lower(d.pinyin)=lower(split_part(h.pinyin_variants,' | ',1))) THEN 0
        WHEN h.pinyin_variants IS NOT NULL AND
          kan_pinyin_key(split_part(h.pinyin_variants,' | ',1)) IN (d.pinyin_key,d.numbered_key) THEN 1
        ELSE 2 END,
      d.id
    LIMIT 1
  ) d ON true
  WHERE h.hsk_level=ANY($1::int[])`;

export async function available(db,userId,input) {
  const source=sourceInput(input);
  if (source.type==='folders') {
    await checkFolders(db,userId,source.folderIds);
    const {ids}=await resolveSources(db,userId,source.folderIds);return ids.length;
  }
  const {rows}=await db.query(`SELECT count(*)::int AS count FROM hsk_vocabulary h
    WHERE h.hsk_level=ANY($1::int[]) AND EXISTS
    (SELECT 1 FROM dictionary_entries d WHERE d.simplified=h.simplified)`,[source.levels]);
  return rows[0].count;
}

export async function generate(db,userId,input,length) {
  const source=sourceInput(input);
  if (length!==null && (!Number.isSafeInteger(length) || length<1)) throw error(400,'Quiz length must be a positive whole number, or All.');
  const count=await available(db,userId,source);
  const limit=length===null?count:Math.min(count,length);
  if (!limit) return {available:count,entries:[]};
  let result;
  if (source.type==='hsk') result=await db.query(`SELECT ${columns} ${hskCandidates} ORDER BY random() LIMIT $2`,[source.levels,limit]);
  else {const {ids}=await resolveSources(db,userId,source.folderIds);if(!ids.length)return {available:0,entries:[]};result=await db.query(`SELECT ${columns} FROM dictionary_entries d LEFT JOIN hsk_vocabulary h ON h.simplified=d.simplified WHERE d.id=ANY($1::bigint[]) ORDER BY random() LIMIT $2`,[ids,limit]);}
  return {available:count,entries:result.rows.map(row=>({...row,id:String(row.id)}))};
}

async function resolveSources(db,userId,sources){
  const ids=new Set(),personal=sources.filter(value=>uuid.test(value));
  if(personal.length){if(!userId)throw error(401,'Sign in to use personal folders.');await checkFolders(db,userId,personal);const rows=await db.query('SELECT DISTINCT entry_id::text id FROM kan_folder_words WHERE user_id=$1 AND folder_id=ANY($2::uuid[])',[userId,personal]);for(const row of rows.rows)ids.add(String(row.id));}
  const hsk=sources.filter(value=>/^hsk:[1-6]$/.test(value)).map(value=>Number(value.slice(4)));
  if(hsk.length){const rows=await db.query(`SELECT d.id::text id ${hskCandidates}`,[hsk]);for(const row of rows.rows)ids.add(String(row.id));}
  if(sources.includes('system:all')||sources.includes('system:unorganized')){if(!userId)throw error(401,'Sign in to use saved vocabulary.');const unorganized=sources.includes('system:unorganized')&&!sources.includes('system:all');const rows=await db.query(`SELECT s.entry_id::text id FROM kan_saved_words s WHERE s.user_id=$1 AND ($2::boolean=false OR NOT EXISTS(SELECT 1 FROM kan_folder_words fw WHERE fw.user_id=s.user_id AND fw.entry_id=s.entry_id))`,[userId,unorganized]);for(const row of rows.rows)ids.add(String(row.id));}
  return {ids:[...ids]};
}

function validateState(state) {
  if (!state || typeof state!=='object' || Array.isArray(state)) throw error(400,'Invalid quiz draft.');
  const {ids,grades,index,layout,script,revealed,source}=state;
  sourceInput(source);
  if (!Array.isArray(ids) || !ids.length || !ids.every(validId) || !unique(ids) ||
      !Array.isArray(grades) || !grades.every(g=>['Wrong','Right','Easy'].includes(g)) ||
      !Number.isInteger(index) || index<0 || index>=ids.length || grades.length!==index ||
      !Number.isInteger(layout) || layout<0 || layout>5 ||
      !['default','simplified','traditional'].includes(script) ||
      !Array.isArray(revealed) || !revealed.every(f=>['ch','py','en'].includes(f)) || !unique(revealed))
    throw error(400,'Invalid quiz draft.');
  return {ids,grades,index,layout,script,revealed,source:sourceInput(source)};
}

export async function getDraft(db,userId) {
  const {rows}=await db.query('SELECT quiz_id,version::text,state FROM kan_quiz_drafts WHERE user_id=$1',[userId]);
  if (!rows.length) return null;
  const state=validateState(rows[0].state);
  const entries=await db.query(`SELECT ${columns} FROM dictionary_entries d
    LEFT JOIN hsk_vocabulary h ON h.simplified=d.simplified WHERE d.id=ANY($1::bigint[])`,[state.ids]);
  const byId=new Map(entries.rows.map(row=>[String(row.id),row]));
  if (byId.size!==state.ids.length) throw error(409,'Some dictionary entries in this draft are unavailable.');
  return {quizId:rows[0].quiz_id,version:rows[0].version,state,entries:state.ids.map(id=>byId.get(id))};
}

export async function saveDraft(db,userId,body) {
  const state=validateState(body?.state);
  if (state.source.type==='folders') await checkFolders(db,userId,state.source.folderIds);
  const ids=await db.query('SELECT count(*)::int AS count FROM dictionary_entries WHERE id=ANY($1::bigint[])',[state.ids]);
  if (ids.rows[0].count!==state.ids.length) throw error(400,'One or more dictionary entries do not exist.');
  let result;
  if (body.quizId===null && body.version===null) {
    result=await db.query(`INSERT INTO kan_quiz_drafts(user_id,quiz_id,state,version)
      VALUES($1,$2,$3::jsonb,0) ON CONFLICT(user_id) DO NOTHING RETURNING quiz_id,version::text`,
      [userId,randomUUID(),JSON.stringify(state)]);
  } else {
    if (typeof body.quizId!=='string' || !uuid.test(body.quizId) || !validVersion(body.version)) throw error(400,'Invalid draft version.');
    result=await db.query(`UPDATE kan_quiz_drafts SET state=$4::jsonb,version=version+1,updated_at=now()
      WHERE user_id=$1 AND quiz_id=$2 AND version=$3::bigint RETURNING quiz_id,version::text`,
      [userId,body.quizId,body.version,JSON.stringify(state)]);
  }
  if (!result.rows.length) throw error(409,'This quiz draft has changed. Reload it before continuing.');
  return {quizId:result.rows[0].quiz_id,version:result.rows[0].version};
}

export async function deleteDraft(db,userId,quizId,version) {
  if (typeof quizId!=='string' || !uuid.test(quizId) || !validVersion(version)) throw error(400,'Invalid draft version.');
  const result=await db.query('DELETE FROM kan_quiz_drafts WHERE user_id=$1 AND quiz_id=$2 AND version=$3::bigint RETURNING quiz_id',[userId,quizId,version]);
  if (!result.rows.length) throw error(409,'This quiz draft has changed. Reload it before continuing.');
  return {ok:true};
}

export async function saveQuizFolder(db,userId,name,ids,selectedFolderId) {
  if ((name !== undefined) === (selectedFolderId !== undefined)) throw error(400,'Choose an existing folder or enter a new folder name.');
  if (name !== undefined && (typeof name!=='string' || name.trim().length<1 || name.trim().length>80)) throw error(400,'Folder name must be 1–80 characters.');
  if (selectedFolderId !== undefined && (typeof selectedFolderId!=='string' || !uuid.test(selectedFolderId))) throw error(400,'Choose a valid folder.');
  if (!Array.isArray(ids) || !ids.length || !ids.every(validId) || !unique(ids)) throw error(400,'Invalid quiz words.');
  const client=await db.connect();
  try {
    await client.query('BEGIN');
    const existing=await client.query('SELECT count(*)::int AS count FROM dictionary_entries WHERE id=ANY($1::bigint[])',[ids]);
    if (existing.rows[0].count!==ids.length) throw error(400,'One or more dictionary entries do not exist.');
    let folderId=selectedFolderId, folderName;
    if (folderId) {
      const folder=await client.query('SELECT name FROM kan_folders WHERE user_id=$1 AND folder_id=$2 FOR UPDATE',[userId,folderId]);
      if (!folder.rows.length) throw error(403,'This folder does not belong to this account.');
      folderName=folder.rows[0].name;
    } else {
      folderId=randomUUID();
      folderName=name.trim();
      await client.query('INSERT INTO kan_folders(user_id,folder_id,name) VALUES($1,$2,$3)',[userId,folderId,folderName]);
    }
    await client.query(`INSERT INTO kan_saved_words(user_id,entry_id)
      SELECT $1,id FROM unnest($2::bigint[]) id ON CONFLICT DO NOTHING`,[userId,ids]);
    const inserted=await client.query(`INSERT INTO kan_folder_words(user_id,folder_id,entry_id)
      SELECT $1,$2,id FROM unnest($3::bigint[]) id ON CONFLICT DO NOTHING RETURNING entry_id`,[userId,folderId,ids]);
    await client.query('COMMIT');
    return {folderId,name:folderName,added:inserted.rows.length,alreadyPresent:ids.length-inserted.rows.length};
  } catch (e) {
    await client.query('ROLLBACK');
    if (e.code==='23505') throw error(409,'A folder with that name already exists.');
    throw e;
  } finally { client.release(); }
}

const error=(status,message)=>Object.assign(new Error(message),{status});

function entryId(value) {
  if (typeof value !== 'string' && typeof value !== 'number') throw error(400,'A valid dictionary entry ID is required.');
  const text=String(value);
  if (!/^\d+$/.test(text)) throw error(400,'A valid dictionary entry ID is required.');
  try {
    if (BigInt(text)>9223372036854775807n) throw error(400,'A valid dictionary entry ID is required.');
  } catch (caught) {
    if (caught.status) throw caught;
  }
  return text;
}

export async function listSaved(db,userId,limit=50,offset=0) {
  const pageSize=Math.max(1,Math.min(100,Number(limit)||50));
  const pageOffset=Math.max(0,Number(offset)||0);
  const result=await db.query(`SELECT d.id,d.simplified,d.traditional,d.pinyin,d.definitions,
      COALESCE(d.hsk_level,h.hsk_level) AS hsk_level,s.saved_at,
      count(*) OVER()::int AS total
    FROM kan_saved_words s
    JOIN dictionary_entries d ON d.id=s.entry_id
    LEFT JOIN hsk_vocabulary h ON h.simplified=d.simplified
    WHERE s.user_id=$1
    ORDER BY s.saved_at DESC,d.id ASC
    LIMIT $2 OFFSET $3`,[userId,pageSize,pageOffset]);
  return {
    entries:result.rows.map(row=>({...row,id:String(row.id)})),
    total:result.rows[0]?.total || 0,
    limit:pageSize,
    offset:pageOffset
  };
}

export async function addSaved(db,userId,value) {
  const id=entryId(value);
  const {rows}=await db.query('SELECT id FROM dictionary_entries WHERE id=$1::bigint',[id]);
  if(!rows.length) throw error(404,'Dictionary entry not found.');
  await db.query(`INSERT INTO kan_saved_words(user_id,entry_id)
    VALUES($1,$2) ON CONFLICT DO NOTHING`,[userId,id]);
  return {entryId:id,saved:true};
}

export async function removeSaved(db,userId,value) {
  const id=entryId(value);
  await db.query('DELETE FROM kan_saved_words WHERE user_id=$1 AND entry_id=$2',[userId,id]);
  return {entryId:id,saved:false};
}

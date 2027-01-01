const err=(status,message)=>Object.assign(new Error(message),{status});
const modes=new Set(['Auto','Pinyin','English','Chinese','Scan']);
const validId=value=>{if(value===null||value===undefined||value==='')return null;const s=String(value);if(!/^[1-9]\d{0,18}$/.test(s)||BigInt(s)>9223372036854775807n)throw err(400,'Invalid dictionary entry ID.');return s;};
export async function listHistory(db,userId){const {rows}=await db.query(`SELECT h.history_id,h.query,h.search_mode,h.entry_id::text,d.simplified,d.traditional,d.pinyin,d.definitions,
  h.searched_at,a.custom_definition,a.notes FROM kan_search_history h LEFT JOIN dictionary_entries d ON d.id=h.entry_id LEFT JOIN kan_word_annotations a ON a.user_id=h.user_id AND a.entry_id=h.entry_id WHERE h.user_id=$1
  ORDER BY h.searched_at DESC,h.history_id DESC LIMIT 500`,[userId]);return rows;}
export async function recordHistory(db,userId,query,mode,entry){const text=typeof query==='string'?query.trim():'';if(!text)return {recorded:false};if(text.length>200||!modes.has(mode))throw err(400,'Enter up to 200 characters and choose a valid search mode.');const id=validId(entry);if(id){const found=await db.query('SELECT 1 FROM dictionary_entries WHERE id=$1::bigint',[id]);if(!found.rows.length)throw err(404,'Dictionary entry not found.');}
  const {rows}=await db.query(`INSERT INTO kan_search_history(user_id,query,search_mode,entry_id) VALUES($1,$2,$3,$4::bigint)
   ON CONFLICT (user_id,lower(btrim(query)),search_mode,COALESCE(entry_id,0)) DO UPDATE SET searched_at=now(),query=EXCLUDED.query
   RETURNING history_id`,[userId,text,mode,id]);return {recorded:true,historyId:rows[0].history_id};}
export async function deleteHistoryItem(db,userId,id){if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))throw err(400,'Invalid search history item.');const result=await db.query('DELETE FROM kan_search_history WHERE user_id=$1 AND history_id=$2::uuid',[userId,id]);return {deleted:Number(result.rowCount||0)>0};}
export async function clearHistory(db,userId){const result=await db.query('DELETE FROM kan_search_history WHERE user_id=$1',[userId]);return {deleted:Number(result.rowCount||0)};}

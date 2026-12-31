import {randomUUID} from 'node:crypto';

const err=(status,message)=>Object.assign(new Error(message),{status});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validateName=name=>{const value=typeof name==='string'?name.trim():'';if(value.length<1||value.length>80)throw err(400,'Folder name must be 1–80 characters.');return value;};
const validateFolder=(folderId)=>{if(typeof folderId!=='string'||!uuid.test(folderId))throw err(400,'Invalid folder ID.');return folderId;};
const validateEntry=entryId=>{if((typeof entryId!=='string'&&typeof entryId!=='number')||!/^\d+$/.test(String(entryId)))throw err(400,'Invalid dictionary entry ID.');return String(entryId);};

export async function listFolders(db,userId) {
  const {rows}=await db.query(`SELECT f.folder_id,f.name,f.created_at,count(fw.entry_id)::int AS word_count
    FROM kan_folders f LEFT JOIN kan_folder_words fw ON fw.user_id=f.user_id AND fw.folder_id=f.folder_id
    WHERE f.user_id=$1 GROUP BY f.folder_id,f.name,f.created_at ORDER BY f.created_at ASC,f.folder_id ASC`,[userId]);
  return rows.map(r=>({...r,folderId:r.folder_id}));
}
export async function createFolder(db,userId,name) {
  const value=validateName(name);
  try {
    const folderId=randomUUID();
    const {rows}=await db.query(`INSERT INTO kan_folders(user_id,folder_id,name) VALUES($1,$2,$3)
      ON CONFLICT DO NOTHING RETURNING folder_id,name,created_at`,[userId,folderId,value]);
    if(!rows.length)throw err(409,'A folder with that name already exists.');
    return {...rows[0],folderId:rows[0].folder_id,wordCount:0};
  } catch(e){if(e.code==='23505')throw err(409,'A folder with that name already exists.');throw e;}
}
export async function renameFolder(db,userId,folderId,name) {
  const id=validateFolder(folderId),value=validateName(name);
  try {
    const {rows}=await db.query(`UPDATE kan_folders SET name=$3
      WHERE user_id=$1 AND folder_id=$2 RETURNING folder_id,name,created_at`,[userId,id,value]);
    if(!rows.length)throw err(404,'Folder not found.');
    return {...rows[0],folderId:rows[0].folder_id};
  } catch(e){if(e.code==='23505')throw err(409,'A folder with that name already exists.');throw e;}
}
export async function deleteFolders(db,userId,folderIds) {
  if(!Array.isArray(folderIds)||!folderIds.length)throw err(400,'Select at least one folder.');
  const ids=[...new Set(folderIds.map(validateFolder))];
  const {rowCount}=await db.query('DELETE FROM kan_folders WHERE user_id=$1 AND folder_id=ANY($2::uuid[])',[userId,ids]);
  return {deleted:Number(rowCount||0)};
}
export async function listFolderContents(db,userId,folderId) {
  const id=validateFolder(folderId);
  const folder=await db.query('SELECT folder_id,name FROM kan_folders WHERE user_id=$1 AND folder_id=$2',[userId,id]);
  if(!folder.rows.length)throw err(404,'Folder not found.');
  const {rows}=await db.query(`SELECT d.id,d.simplified,d.traditional,d.pinyin,d.definitions,
      COALESCE(d.hsk_level,h.hsk_level) AS hsk_level,fw.added_at
    FROM kan_folder_words fw
    JOIN dictionary_entries d ON d.id=fw.entry_id
    LEFT JOIN hsk_vocabulary h ON h.simplified=d.simplified
    JOIN kan_saved_words s ON s.user_id=fw.user_id AND s.entry_id=fw.entry_id
    WHERE fw.user_id=$1 AND fw.folder_id=$2
    ORDER BY fw.added_at DESC,d.id ASC`,[userId,id]);
  return {folderId:id,name:folder.rows[0].name,entries:rows.map(r=>({...r,id:String(r.id)}))};
}
export async function updateMemberships(db,userId,entryId,folderIds) {
  const id=validateEntry(entryId);
  if(!Array.isArray(folderIds))throw err(400,'folderIds must be an array.');
  const ids=[...new Set(folderIds.map(validateFolder))];
  const client=await db.connect();
  try {
    await client.query('BEGIN');
    const exists=await client.query('SELECT id FROM dictionary_entries WHERE id=$1',[id]);
    if(!exists.rows.length)throw err(404,'Dictionary entry not found.');
    await client.query(`INSERT INTO kan_saved_words(user_id,entry_id) VALUES($1,$2)
      ON CONFLICT DO NOTHING`,[userId,id]);
    if(ids.length){
      const owned=await client.query('SELECT folder_id FROM kan_folders WHERE user_id=$1 AND folder_id=ANY($2::uuid[])',[userId,ids]);
      if(owned.rows.length!==ids.length)throw err(403,'One or more folders do not belong to this account.');
    }
    await client.query('DELETE FROM kan_folder_words WHERE user_id=$1 AND entry_id=$2',[userId,id]);
    for(const folderId of ids) await client.query(`INSERT INTO kan_folder_words(user_id,folder_id,entry_id)
      VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,[userId,folderId,id]);
    await client.query('COMMIT');
    return {entryId:id,folderIds:ids};
  } catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}
export async function removeMembership(db,userId,folderId,entryId) {
  const fid=validateFolder(folderId),eid=validateEntry(entryId);
  const result=await db.query(`DELETE FROM kan_folder_words
    WHERE user_id=$1 AND folder_id=$2 AND entry_id=$3`,[userId,fid,eid]);
  return {removed:Number(result.rowCount||0)>0};
}
export async function unionFolderEntries(db,userId,folderIds) {
  if(!Array.isArray(folderIds)||!folderIds.length)throw err(400,'Select at least one folder.');
  const ids=[...new Set(folderIds.map(validateFolder))];
  const owned=await db.query('SELECT folder_id FROM kan_folders WHERE user_id=$1 AND folder_id=ANY($2::uuid[])',[userId,ids]);
  if(owned.rows.length!==ids.length)throw err(403,'One or more folders do not belong to this account.');
  const {rows}=await db.query(`SELECT DISTINCT d.id,d.simplified,d.traditional,d.pinyin,d.definitions,
      COALESCE(d.hsk_level,h.hsk_level) AS hsk_level
    FROM kan_folder_words fw JOIN dictionary_entries d ON d.id=fw.entry_id
    LEFT JOIN hsk_vocabulary h ON h.simplified=d.simplified
    WHERE fw.user_id=$1 AND fw.folder_id=ANY($2::uuid[]) ORDER BY d.id ASC`,[userId,ids]);
  return rows.map(r=>({...r,id:String(r.id)}));
}

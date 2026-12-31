import {createReadStream,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {parse} from 'csv-parse';
import {getPool} from '../server/db.js';

const folder=resolve(process.argv[2] || 'migration');
const types={
  'dictionary_entries.csv':{
    table:'dictionary_entries',cols:['id','simplified','traditional','pinyin','pinyin_numbered','definitions','hsk_level','created_at'],
    nullable:new Set(['hsk_level','created_at']), conflict:'id'
  },
  'hsk_vocabulary.csv':{
    table:'hsk_vocabulary',cols:['simplified','hsk_level','frequency','pinyin_variants'],
    nullable:new Set(['frequency','pinyin_variants']), conflict:'simplified'
  }
};

function validateHeaders(headers,expected) {
  if(headers.length!==expected.length || headers.some((h,i)=>h!==expected[i]))
    throw new Error('CSV columns must match the export instructions exactly: '+expected.join(', '));
  return headers;
}
const stream=(path,cols)=>createReadStream(path).pipe(parse({bom:true,columns:h=>validateHeaders(h,cols),skip_empty_lines:true}));
function parseDefinitions(text) {
  const value=JSON.parse(text);
  if (!Array.isArray(value) || value.some(item=>typeof item!=='string')) throw new Error('Definitions must be an array of strings.');
  return value;
}
async function importTable(client,path,spec) {
  let count=0,batch=[];
  async function insert() {
    if (!batch.length) return;
    const values=batch.flatMap(row=>spec.cols.map(col=>spec.nullable.has(col)&&row[col]===''?null:col==='definitions'&&row[col].startsWith('[')?parseDefinitions(row[col]):row[col]));
    const placeholders=batch.map((_,i)=>'('+spec.cols.map((_,j)=>'$'+(i*spec.cols.length+j+1)).join(',')+')').join(',');
    const updates=spec.cols.filter(c=>c!==spec.conflict).map(c=>c+'=EXCLUDED.'+c).join(',');
    await client.query(`INSERT INTO ${spec.table}(${spec.cols.join(',')}) VALUES ${placeholders} ON CONFLICT(${spec.conflict}) DO UPDATE SET ${updates}`,values);
    count+=batch.length;
    batch=[];
  }
  for await (const row of stream(path,spec.cols)) {
    batch.push(row);
    if(batch.length>=500) await insert();
  }
  await insert();
  return count;
}
async function importAccounts(client,path) {
  const cols=['user_id','username','recovery_email','recovery_email_verified','created_at','updated_at','password_hash'];
  let count=0;
  for await (const row of stream(path,cols)) {
    if(!/^\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}$/.test(row.password_hash))
      throw new Error('An imported account has no supported bcrypt hash. Exclude non-password accounts or arrange a secure reset.');
    // Refuse conflicts instead of replacing an existing account/password.
    await client.query(`INSERT INTO kan_profiles(user_id,username,recovery_email,recovery_email_verified,created_at,updated_at)
      VALUES ($1,$2,$3,$4,$5,$6)`,[row.user_id,row.username,row.recovery_email||null,row.recovery_email_verified,row.created_at,row.updated_at]);
    await client.query('INSERT INTO kan_accounts(user_id,password_hash) VALUES ($1,$2)',[row.user_id,row.password_hash]);
    count++;
  }
  return count;
}
const pool=getPool();
let client;
try {
  client=await pool.connect();
  await client.query('BEGIN');
  const found=[];
  for(const [filename,spec] of Object.entries(types)) {
    const path=resolve(folder,filename);
    if(!existsSync(path)) continue;
    const count=await importTable(client,path,spec);
    found.push([filename,count]);
  }
  const accounts=resolve(folder,'accounts.csv');
  if(existsSync(accounts)) found.push(['accounts.csv',await importAccounts(client,accounts)]);
  if(!found.length) throw new Error('No matching CSV files found in '+folder);
  await client.query('COMMIT');
  for(const [filename,count] of found) console.log(filename+': '+count+' rows imported.');
} catch(err) {
  if (client) await client.query('ROLLBACK').catch(()=>{});
  // Avoid printing PostgreSQL error details that might contain private data.
  console.error('Import rolled back:',err.code || err.message);
  process.exitCode=1;
} finally { client?.release(); await pool.end(); }

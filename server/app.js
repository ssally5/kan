import express from 'express';
import cookieParser from 'cookie-parser';
import {db as defaultDb} from './db.js';
import {searchDictionary} from './dictionary.js';
import {validateCredentials,throttle,signup,login,session,logout,requireSession,updateProfile,changePassword,deleteAccount,COOKIE,cookieOptions} from './auth.js';
import {listSaved,addSaved,removeSaved} from './saved.js';
import {listFolders,createFolder,renameFolder,deleteFolders,listFolderContents,updateMemberships,removeMembership,unionFolderEntries} from './folders.js';
import {available,generate,getDraft,saveDraft,deleteDraft,saveQuizFolder} from './quiz.js';

export function createApp(db = defaultDb) {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', (req,res,next) => {
    res.set('Cache-Control','no-store');
    res.set('X-Content-Type-Options','nosniff');
    // Allow requests from this website only. No CORS headers are sent.
    if (req.method === 'POST') {
      const origin = req.get('origin');
      if (origin) {
        let host;
        try { host = new URL(origin).host; } catch { return res.status(403).json({error:'Request origin not allowed.'}); }
        if (host !== req.get('host')) return res.status(403).json({error:'Request origin not allowed.'});
      }
      if (req.get('sec-fetch-site') === 'cross-site') return res.status(403).json({error:'Request origin not allowed.'});
      if (!req.is('application/json')) return res.status(415).json({error:'Send JSON.'});
    }
    next();
  });
  app.use('/api/quiz',express.json({limit:'8mb'}));
  app.use(express.json({limit:'32kb'}));
  app.use(cookieParser());
  const ip = req => process.env.VERCEL ? (req.get('x-vercel-forwarded-for') || req.ip).split(',')[0].trim() : req.ip;
  app.get('/api/health',async (_req,res) => {
    await db.query('SELECT 1');
    res.json({status:'ok'});
  });
  app.post('/api/dictionary/search',async (req,res) => {
    const {query,mode='Auto'} = req.body || {};
    if (typeof query !== 'string' || query.length > 200 || !['Auto','Pinyin','English'].includes(mode))
      return res.status(400).json({error:'Enter up to 200 characters and a valid search mode.'});
    res.json(await searchDictionary(db,query,mode));
  });
  app.post('/api/quiz/count',async(req,res)=>{
    const account=await session(db,req.cookies[COOKIE]);
    res.json({available:await available(db,account?.userId,req.body?.source)});
  });
  app.post('/api/quiz/generate',async(req,res)=>{
    const account=await session(db,req.cookies[COOKIE]);
    res.json(await generate(db,account?.userId,req.body?.source,req.body?.length));
  });
  app.get('/api/quiz/draft',async(req,res)=>{
    const account=await requireSession(db,req.cookies[COOKIE]);
    res.json(await getDraft(db,account.userId));
  });
  app.post('/api/quiz/draft/save',async(req,res)=>{
    const account=await requireSession(db,req.cookies[COOKIE]);
    res.json(await saveDraft(db,account.userId,req.body));
  });
  app.post('/api/quiz/draft/delete',async(req,res)=>{
    const account=await requireSession(db,req.cookies[COOKIE]);
    res.json(await deleteDraft(db,account.userId,req.body?.quizId,req.body?.version));
  });
  app.post('/api/quiz/save-folder',async(req,res)=>{
    const account=await requireSession(db,req.cookies[COOKIE]);
    res.json(await saveQuizFolder(db,account.userId,req.body?.name,req.body?.ids));
  });
  app.get('/api/saved',async(req,res)=>{
    const account=await requireSession(db,req.cookies[COOKIE]);
    res.json(await listSaved(db,account.userId,req.query.limit,req.query.offset));
  });
  app.post('/api/saved/add',async(req,res)=>{
    const account=await requireSession(db,req.cookies[COOKIE]);
    res.json(await addSaved(db,account.userId,req.body?.entryId));
  });
  app.post('/api/saved/remove',async(req,res)=>{
    const account=await requireSession(db,req.cookies[COOKIE]);
    res.json(await removeSaved(db,account.userId,req.body?.entryId));
  });
  app.get('/api/folders',async(req,res)=>{
    const account=await requireSession(db,req.cookies[COOKIE]);
    res.json(await listFolders(db,account.userId));
  });
  app.post('/api/folders/create',async(req,res)=>{
    const account=await requireSession(db,req.cookies[COOKIE]);
    res.status(201).json(await createFolder(db,account.userId,req.body?.name));
  });
  app.post('/api/folders/rename',async(req,res)=>{
    const account=await requireSession(db,req.cookies[COOKIE]);
    res.json(await renameFolder(db,account.userId,req.body?.folderId,req.body?.name));
  });
  app.post('/api/folders/delete',async(req,res)=>{
    const account=await requireSession(db,req.cookies[COOKIE]);
    res.json(await deleteFolders(db,account.userId,req.body?.folderIds));
  });
  app.post('/api/folders/contents',async(req,res)=>{
    const account=await requireSession(db,req.cookies[COOKIE]);
    res.json(await listFolderContents(db,account.userId,req.body?.folderId));
  });
  app.post('/api/folders/memberships',async(req,res)=>{
    const account=await requireSession(db,req.cookies[COOKIE]);
    res.json(await updateMemberships(db,account.userId,req.body?.entryId,req.body?.folderIds));
  });
  app.post('/api/folders/remove-membership',async(req,res)=>{
    const account=await requireSession(db,req.cookies[COOKIE]);
    res.json(await removeMembership(db,account.userId,req.body?.folderId,req.body?.entryId));
  });
  app.post('/api/folders/union',async(req,res)=>{
    const account=await requireSession(db,req.cookies[COOKIE]);
    res.json(await unionFolderEntries(db,account.userId,req.body?.folderIds));
  });
  app.post('/api/auth/signup',async (req,res) => {
    const values=validateCredentials(req.body,true);
    await throttle(db,'signup:'+ip(req),12);
    const result=await signup(db,values);
    res.cookie(COOKIE,result.token,{...cookieOptions(),expires:result.expiry});
    res.status(201).json(result.session);
  });
  app.post('/api/auth/login',async (req,res) => {
    const values=validateCredentials(req.body,false);
    await throttle(db,'login-ip:'+ip(req),50);
    await throttle(db,'login-user:'+values.username.toLowerCase(),12);
    const result=await login(db,values);
    res.cookie(COOKIE,result.token,{...cookieOptions(),expires:result.expiry});
    res.json(result.session);
  });
  app.get('/api/auth/me',async (req,res) => {
    const account=await session(db,req.cookies[COOKIE]);
    res.json(account ? {
      username:account.username,
      recoveryEmail:account.recoveryEmail,
      recoveryEmailVerified:account.recoveryEmailVerified
    } : null);
  });
  app.post('/api/auth/logout',async (req,res) => {
    await logout(db,req.cookies[COOKIE]);
    res.clearCookie(COOKIE,cookieOptions());
    res.json({ok:true});
  });
  app.get('/api/account/state',async (req,res)=>{
    const account=await requireSession(db,req.cookies[COOKIE]);
    const [review,history,prefs]=await Promise.all([
      db.query('SELECT word_id,level,due,completed FROM kan_review_progress WHERE user_id=$1',[account.userId]),
      db.query('SELECT id,word_id,origin FROM kan_history WHERE user_id=$1 ORDER BY created_at DESC,id DESC LIMIT 500',[account.userId]),
      db.query('SELECT traditional,schedule,intervals FROM kan_preferences WHERE user_id=$1',[account.userId])
    ]);
    res.json({
      review:Object.fromEntries(review.rows.map(row=>[row.word_id,{level:row.level,due:row.due ? new Date(row.due).getTime():0}])),
      completed:review.rows.filter(row=>row.completed).map(row=>row.word_id),
      history:history.rows.map(row=>({id:row.word_id,origin:row.origin})),
      preferences:prefs.rows[0] ? {traditional:prefs.rows[0].traditional,schedule:prefs.rows[0].schedule,intervals:prefs.rows[0].intervals}:null
    });
  });
  app.put('/api/account/state',async (req,res)=>{
    const account=await requireSession(db,req.cookies[COOKIE]);
    const state=req.body?.state;
    if (!state || typeof state !== 'object') return res.status(400).json({error:'Invalid account state.'});
    const client=await db.connect();
    try{
      await client.query('BEGIN');
      await client.query('DELETE FROM kan_review_progress WHERE user_id=$1',[account.userId]);
      await client.query('DELETE FROM kan_history WHERE user_id=$1',[account.userId]);
      for(const [wordIdRaw,value] of Object.entries(state.review||{})){
        const wordId=Number(wordIdRaw);
        await client.query('INSERT INTO kan_review_progress(user_id,word_id,level,due,completed) VALUES($1,$2,$3,$4,false)',[account.userId,wordId,Number(value.level)||0,Number(value.due)>0?new Date(Number(value.due)):null]);
      }
      for(const wordId of Array.isArray(state.completed)?state.completed:[]) await client.query('INSERT INTO kan_review_progress(user_id,word_id,level,due,completed) VALUES($1,$2,0,NULL,true) ON CONFLICT(user_id,word_id) DO UPDATE SET completed=true',[account.userId,Number(wordId)]);
      for(const [index,item] of (Array.isArray(state.history)?state.history:[]).slice(0,500).entries()) await client.query('INSERT INTO kan_history(user_id,id,word_id,origin) VALUES($1,$2,$3,$4)',[account.userId,index,Number(item.id),String(item.origin||'All')]);
      if(state.preferences){
        const p=state.preferences;
        await client.query(`INSERT INTO kan_preferences(user_id,traditional,schedule,intervals)
          VALUES($1,$2,$3,$4::int[])
          ON CONFLICT(user_id) DO UPDATE SET traditional=EXCLUDED.traditional,schedule=EXCLUDED.schedule,intervals=EXCLUDED.intervals`,
          [account.userId,!!p.traditional,['days','sessions'].includes(p.schedule)?p.schedule:'days',Array.isArray(p.intervals)?p.intervals:[1,2,3,5,7,10]]);
      }
      await client.query('COMMIT');
      res.json({ok:true});
    }catch(err){await client.query('ROLLBACK');throw err;}finally{client.release();}
  });
  app.put('/api/account/profile',async (req,res)=>{
    const account=await requireSession(db,req.cookies[COOKIE]);
    const result=await updateProfile(db,account,req.body||{});
    res.json(result);
  });
  app.put('/api/account/password',async (req,res)=>{
    const account=await requireSession(db,req.cookies[COOKIE]);
    await changePassword(db,account,req.body?.currentPassword,req.body?.newPassword,req.cookies[COOKIE]);
    res.json({ok:true});
  });
  app.delete('/api/account',async (req,res)=>{
    const account=await requireSession(db,req.cookies[COOKIE]);
    if(req.body?.confirmation!== 'DELETE') return res.status(400).json({error:'Type DELETE to confirm.'});
    await deleteAccount(db,account,req.body?.password);
    res.clearCookie(COOKIE,cookieOptions());
    res.json({ok:true});
  });
  app.use('/api',(_req,res)=>res.status(404).json({error:'API route not found.'}));
  app.use((err,_req,res,_next) => {
    const status=err.status === 400 || err.status === 403 || err.status === 401 || err.status === 404 || err.status === 409 || err.status === 413 || err.status === 429 || err.status === 503 ? err.status : 500;
    if (status === 500) console.error('API error:',err.code || err.name);
    res.status(status).json({error:status === 500 ? 'Server error. Check the backend logs and database setup.' : err.type === 'entity.parse.failed' ? 'Invalid JSON.' : err.message});
  });
  return app;
}
export default createApp();

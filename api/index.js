import app from '../server/app.js';
const allowed = new Set([
  'health','dictionary/search',
  'auth/signup','auth/login','auth/me','auth/logout',
  'account/state','account/profile','account/password','account','preferences','preferences/update'
  ,'saved','saved/add','saved/remove',
  'folders','folders/create','folders/rename','folders/delete','folders/contents','folders/memberships','folders/remove-membership','folders/union',
  'quiz/count','quiz/generate','quiz/draft','quiz/draft/save','quiz/draft/delete','quiz/save-folder',
  'review/settings','review/dashboard','review/enroll','review/enroll-folders','review/remove','review/due','review/grade','review/advance-empty','review/completed'
  ,'annotations/batch','annotations/save','annotations/restore','annotations/remove-notes','history','history/item','review/preview-sources','review/enroll-sources'
]);
export default function handler(req,res) {
  const url=new URL(req.url,'http://localhost');
  if (url.pathname === '/api/index' || url.pathname === '/api/index.js') {
    const route=url.searchParams.get('route') || req.query?.route;
    if (!allowed.has(route)) return res.status(404).json({error:'API route not found.'});
    req.url='/api/'+route;
  }
  return app(req,res);
}

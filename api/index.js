import app from '../server/app.js';
const allowed = new Set([
  'health','dictionary/search',
  'auth/signup','auth/login','auth/me','auth/logout',
  'account/state','account/profile','account/password','account'
  ,'saved','saved/add','saved/remove',
  'folders','folders/create','folders/rename','folders/delete','folders/contents','folders/memberships','folders/remove-membership','folders/union',
  'quiz/count','quiz/generate','quiz/draft','quiz/draft/save','quiz/draft/delete','quiz/save-folder'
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

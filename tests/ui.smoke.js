import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {JSDOM,VirtualConsole} from 'jsdom';

test('Built React UI, dictionary and temporary study interactions',async()=>{
  const assets=await readdir(new URL('../dist/assets/',import.meta.url));
  const js=assets.find(name=>name.endsWith('.js'));
  const source=await readFile(new URL('../dist/assets/'+js,import.meta.url),'utf8');
  const errors=[];
  const console=new VirtualConsole();
  console.on('jsdomError',err=>errors.push(err.message));
  const dom=new JSDOM('<div id="app"></div><div id="modal"></div><div id="toast"></div>',{
    url:'http://localhost:5173',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:console
  });
  const {window:w}=dom;
  let authenticated=false;
  const folders=[];
  w.fetch=async(url,options)=>{
    let data=null;
    if(url==='/api/dictionary/search') data=[{id:'99',simplified:'学习',traditional:'學習',pinyin:'xué xí',definitions:['to study','to learn'],hsk_level:1}];
    if(url==='/api/auth/signup') {authenticated=true;data={username:'learner'};}
    if(url==='/api/auth/login') {authenticated=true;data={username:'learner'};}
    if(url==='/api/auth/me') data=authenticated?{username:'learner'}:null;
    if(url==='/api/auth/logout') {authenticated=false;data={ok:true};}
    if(url==='/api/account/state') data={review:{},completed:[],history:[],preferences:null};
    if(url.startsWith('/api/saved?')) data={entries:[]};
    if(url==='/api/folders') data=folders;
    if(url==='/api/folders/create') {
      data={folderId:'00000000-0000-4000-8000-000000000001',name:JSON.parse(options.body).name,word_count:0};
      folders.push(data);
    }
    if(url==='/api/folders/contents') data={entries:[]};
    if(url==='/api/quiz/count') data={available:1};
    if(url==='/api/quiz/generate') data={available:1,entries:[{id:'99',simplified:'学习',traditional:'學習',pinyin:'xué xí',definitions:['to study'],hsk_level:1}]};
    if(url==='/api/quiz/draft/save') data={quizId:'00000000-0000-4000-8000-000000000002',version:'0'};
    if(url==='/api/quiz/draft/delete') data={ok:true};
    return {ok:true,status:200,json:async()=>data};
  };
  const q=selector=>w.document.querySelector(selector);
  const click=selector=>{assert.ok(q(selector),selector);q(selector).click();};
  const fill=(selector,value)=>{q(selector).value=value;q(selector).dispatchEvent(new w.Event('input',{bubbles:true}));};
  const wait=async(predicate,ms=5000)=>{
    const end=Date.now()+ms;
    while(!predicate()&&Date.now()<end) await new Promise(r=>setTimeout(r,20));
    assert.ok(predicate(),'Expected UI update');
  };
  try {
    w.eval(source);
    await wait(()=>q('#search'));
    fill('#search','学习');
    await wait(()=>q('#results .wordrow'));
    click('#results .wordrow');
    assert.match(q('#modal').textContent,/to study; to learn/);
    click('[data-action=close]');
    click('[data-action=auth-login]');
    click('[data-action=auth-signup]');
    fill('#account-username','learner');fill('#account-password','strong-password');
    q('#auth-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
    await wait(()=>q('.account')?.textContent.includes('learner'));
    click('[data-nav=saved]');
    click('[data-action=new-folder]');fill('#folder-name','Test folder');click('[data-action=create-folder]');
    await wait(()=>q('#content').textContent.includes('Test folder'));
    assert.match(q('#content').textContent,/Test folder/);
    click('[data-nav=quiz]');
    assert.equal(q('#quiz-source').options.length,2);
    click('[data-action=start-quiz]');
    await wait(()=>q('[data-action="grade:Right"]'));
    click('[data-action="grade:Right"]');
    await wait(()=>q('#content').textContent.includes('Quiz Results'));
    click('[data-nav=scan]');click('[data-action=sample-scan]');
    assert.ok(q('#scan-result button'));
    assert.deepEqual(errors,[]);
  }finally{w.close();}
});

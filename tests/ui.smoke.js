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
  let signupCalls=0,searchCalls=0,historyWrites=0;
  let preferences={characterScript:'simplified',defaultQuizLayout:0,defaultReviewLayout:0};
  const folders=[];
  w.fetch=async(url,options)=>{
    let data=null;
    if(url==='/api/dictionary/search') {searchCalls++;data=[{id:'99',simplified:'学习',traditional:'學習',pinyin:'xué xí',definitions:['to study','to learn'],hsk_level:1}];}
    if(url==='/api/auth/signup') {signupCalls++;authenticated=true;data={username:'learner'};}
    if(url==='/api/auth/login') {authenticated=true;data={username:'learner'};}
    if(url==='/api/auth/me') data=authenticated?{username:'learner'}:null;
    if(url==='/api/auth/logout') {authenticated=false;data={ok:true};}
    if(url==='/api/preferences') data={...preferences};
    if(url==='/api/preferences/update') {preferences={...preferences,...JSON.parse(options.body)};data={...preferences};}
    if(url==='/api/account/state') {
      if(options?.method==='PUT')historyWrites++;
      data={review:{},completed:[],history:[],historyAvailable:true,preferences:null};
    }
    if(url==='/api/history'&&options?.method==='POST')historyWrites++;
    if(url==='/api/history')data=[];
    if(url.startsWith('/api/saved?')) data={entries:[]};
    if(url==='/api/folders') data=[...folders,...Array.from({length:8},(_,i)=>({folderId:i<2?`system:${i?'unorganized':'all'}`:`hsk:${i-1}`,name:i===0?'All Saved Words':i===1?'Unorganized':`HSK ${i-1}`,word_count:1,system:true}))];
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
    assert.equal(q('.hint'),null);
    fill('#search','学习');
    await wait(()=>q('#results .wordrow'));
    const originalSearchCalls=searchCalls;
    click('[data-nav=settings]');
    q('#script').value='traditional';q('#script').dispatchEvent(new w.Event('change',{bubbles:true}));
    click('[data-nav=search]');
    assert.equal(q('#search').value,'学习');
    assert.match(q('#results .han').textContent,/學習/);
    assert.equal(searchCalls,originalSearchCalls);
    click('#results .wordrow');
    assert.match(q('#modal').textContent,/to study; to learn/);
    click('[data-action=close]');
    click('[data-action=auth-login]');
    click('[data-password-toggle=account-password]');
    assert.equal(q('#account-password').type,'text');
    assert.equal(q('[data-password-toggle=account-password]').getAttribute('aria-label'),'Hide password');
    click('[data-action=auth-signup]');
    fill('#account-username','learner');fill('#account-password','strong-password');fill('#confirm-password','different-password');
    q('#auth-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
    assert.equal(signupCalls,0);
    assert.equal(q('#confirm-password-error').textContent,'Passwords do not match.');
    assert.equal(q('#confirm-password-error').hidden,false);
    click('[data-password-toggle=confirm-password]');
    assert.equal(q('#confirm-password').type,'text');
    assert.equal(q('#account-password').type,'password');
    fill('#confirm-password','strong-password');
    assert.equal(q('#confirm-password-error').hidden,true);
    q('#auth-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
    await wait(()=>q('.account')?.textContent.includes('learner'));
    click('[data-nav=settings]');
    q('#script').value='traditional';q('#script').dispatchEvent(new w.Event('change',{bubbles:true}));
    q('#default-quiz-layout').value='4';q('#default-quiz-layout').dispatchEvent(new w.Event('change',{bubbles:true}));
    q('#default-review-layout').value='5';q('#default-review-layout').dispatchEvent(new w.Event('change',{bubbles:true}));
    await wait(()=>preferences.defaultQuizLayout===4&&preferences.defaultReviewLayout===5);
    assert.equal(preferences.characterScript,'traditional');
    click('[data-nav=search]');
    click('#results .wordrow');
    await wait(()=>historyWrites>0,3000);
    click('[data-action=close]');
    click('[data-nav=saved]');
    click('[data-action=new-folder]');fill('#folder-name','Test folder');click('[data-action=create-folder]');
    await wait(()=>q('#content').textContent.includes('Test folder'));
    assert.match(q('#content').textContent,/Test folder/);
    click('[data-nav=review]');
    assert.equal(q('#review-layout').value,'5');
    click('[data-nav=quiz]');
    assert.equal(q('#quiz-layout').value,'4');
    assert.ok(q('[name=quizfolder][value="hsk:1"]'));
    q('[name=quizfolder][value="hsk:1"]').click();
    await wait(()=>q('#quiz-available')?.textContent.includes('1 unique'));
    click('[data-action=start-quiz]');
    await wait(()=>q('[data-action="grade:Right"]'));
    click('[data-action="grade:Right"]');
    await wait(()=>q('#content').textContent.includes('Quiz Results'));
    click('[data-nav=scan]');click('[data-action=sample-scan]');
    assert.ok(q('#scan-result button'));
    assert.deepEqual(errors,[]);
  }finally{w.close();}
});

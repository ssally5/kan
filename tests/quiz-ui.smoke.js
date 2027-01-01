import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {JSDOM,VirtualConsole} from 'jsdom';

test('guest quiz renders every layout, prevents double grading and shows accurate results',async t=>{
  const asset=(await readdir(new URL('../dist/assets/',import.meta.url))).find(name=>name.endsWith('.js'));
  const source=await readFile(new URL('../dist/assets/'+asset,import.meta.url),'utf8');
  const errors=[];
  const virtualConsole=new VirtualConsole();
  virtualConsole.on('jsdomError',error=>errors.push(error.message));
  const dom=new JSDOM('<div id="app"></div><div id="modal"></div><div id="toast"></div>',{
    url:'http://localhost:5173',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole
  });

  await t.test('authenticated quiz resumes after refresh and saves only missed entries',async()=>{
    const asset=(await readdir(new URL('../dist/assets/',import.meta.url))).find(name=>name.endsWith('.js'));
    const source=await readFile(new URL('../dist/assets/'+asset,import.meta.url),'utf8');
    const entries=[
      {id:'9007199254740999',simplified:'学习',traditional:'學習',pinyin:'xué xí',definitions:['to study'],hsk_level:1},
      {id:'2',simplified:'朋友',traditional:'朋友',pinyin:'péng you',definitions:['friend'],hsk_level:1}
    ];
    let draft=null,savedFolder=null,version=0,failSave=true;
    const folders=[];
    const fetchMock=async(url,options)=>{
      const body=options.body && JSON.parse(options.body);
      let data=null;
      if(url==='/api/auth/me')data={username:'learner'};
      if(url==='/api/preferences')data={characterScript:'simplified',defaultQuizLayout:0,defaultReviewLayout:0};
      if(url==='/api/account/state')data={review:{},completed:[],history:[],preferences:null};
      if(url.startsWith('/api/saved?'))data={entries:[]};
      if(url==='/api/folders')data=[...folders,...Array.from({length:6},(_,i)=>({folderId:`hsk:${i+1}`,name:`HSK ${i+1}`,word_count:2,system:true}))];
      if(url==='/api/folders/contents')data={entries:[]};
      if(url==='/api/quiz/count')data={available:2};
      if(url==='/api/quiz/generate')data={available:2,entries};
      if(url==='/api/quiz/draft')data=draft && {...draft,entries};
      if(url==='/api/quiz/draft/save'){
        draft={quizId:'00000000-0000-4000-8000-000000000001',version:String(version++),state:body.state};
        data={quizId:draft.quizId,version:draft.version};
      }
      if(url==='/api/quiz/draft/delete'){draft=null;data={ok:true};}
      if(url==='/api/quiz/save-folder'){
        if(failSave){failSave=false;return {ok:false,status:500,json:async()=>({error:'Save failed.'})};}
        savedFolder=body;
        if(body.name)folders.push({folderId:'00000000-0000-4000-8000-000000000003',name:body.name,word_count:1});
        data={folderId:folders[0].folderId,name:folders[0].name,added:body.ids.length,alreadyPresent:0};
      }
      return {ok:true,status:200,json:async()=>data};
    };
    const open=()=>{
      const dom=new JSDOM('<div id="app"></div><div id="modal"></div><div id="toast"></div>',{
        url:'http://localhost:5173',runScripts:'outside-only',pretendToBeVisual:true
      });
      dom.window.fetch=fetchMock;
      dom.window.eval(source);
      return dom;
    };
    const wait=async predicate=>{
      for(let i=0;i<200 && !predicate();i++)await new Promise(resolve=>setTimeout(resolve,10));
      assert.ok(predicate(),'Expected authenticated quiz UI update');
    };
    let dom=open();
    try {
      let q=selector=>dom.window.document.querySelector(selector);
      await wait(()=>q('.account')?.textContent.includes('learner'));
      q('[data-nav=quiz]').click();
      await wait(()=>q('[data-action=start-quiz]'));
      q('[name=quizfolder][value="hsk:1"]').click();
      await wait(()=>q('#quiz-available')?.textContent.includes('2 unique'));
      q('[data-action=start-quiz]').click();
      await wait(()=>q('[data-action="grade:Wrong"]'));
      q('[data-action="grade:Wrong"]').click();
      await wait(()=>draft?.state.index===1 && q('#content').textContent.includes('Card 2 of 2'));
      assert.deepEqual(draft.state.grades,['Wrong']);
      dom.window.close();
      dom=open();
      q=selector=>dom.window.document.querySelector(selector);
      await wait(()=>q('.account')?.textContent.includes('learner'));
      q('[data-nav=quiz]').click();
      await wait(()=>q('[data-action=resume]'));
      q('[data-action=resume]').click();
      assert.match(q('#content').textContent,/Card 2 of 2/);
      q('[data-action="grade:Right"]').click();
      await wait(()=>q('#content').textContent.includes('Quiz Results'));
      assert.equal(draft,null);
      assert.match(q('#content').textContent,/50%/);
      q('[data-action="save-results:missed"]').click();
      await wait(()=>q('#result-folder-name'));
      q('#result-folder-name').value='Missed words';
      q('#result-folder-name').dispatchEvent(new dom.window.Event('input',{bubbles:true}));
      q('[data-action=commit-results]').click();
      await wait(()=>q('#result-save-error')?.textContent.includes('Save failed'));
      assert.match(q('#content').textContent,/Quiz Results/);
      q('[data-action=commit-results]').click();
      await wait(()=>savedFolder!==null);
      assert.deepEqual(savedFolder,{name:'Missed words',ids:['9007199254740999']});
      await wait(()=>!q('#result-folder'));
      savedFolder=null;
      q('[data-action="save-results:all"]').click();
      await wait(()=>q('#result-folder'));
      q('#result-folder').value=folders[0].folderId;
      q('#result-folder').dispatchEvent(new dom.window.Event('change',{bubbles:true}));
      q('[data-action=commit-results]').click();
      await wait(()=>savedFolder!==null);
      assert.deepEqual(savedFolder,{folderId:folders[0].folderId,ids:['9007199254740999','2']});
    } finally {dom.window.close();}
  });
  await t.test('guest can sign in and continue saving completed results',async()=>{
    const guest=new JSDOM('<div id="app"></div><div id="modal"></div><div id="toast"></div>',{
      url:'http://localhost:5173',runScripts:'outside-only',pretendToBeVisual:true
    });
    const w=guest.window, q=selector=>w.document.querySelector(selector);
    const entry={id:'2',simplified:'学校',traditional:'學校',pinyin:'xué xiào',definitions:['school'],hsk_level:1};
    w.fetch=async(url)=>{
      let data=null;
      if(url==='/api/auth/login')data={username:'learner'};
      if(url==='/api/preferences')data={characterScript:'traditional',defaultQuizLayout:0,defaultReviewLayout:0};
      if(url==='/api/account/state')data={history:[],historyAvailable:false};
      if(url.startsWith('/api/saved?'))data={entries:[]};
      if(url==='/api/folders')data=Array.from({length:6},(_,i)=>({folderId:`hsk:${i+1}`,name:`HSK ${i+1}`,word_count:1,system:true}));
      if(url==='/api/quiz/count')data={available:1};
      if(url==='/api/quiz/generate')data={available:1,entries:[entry]};
      return {ok:true,status:200,json:async()=>data};
    };
    const wait=async predicate=>{
      for(let i=0;i<200 && !predicate();i++)await new Promise(resolve=>setTimeout(resolve,10));
      assert.ok(predicate(),'Expected guest save continuation');
    };
    try {
      w.eval(source);
      await wait(()=>q('[data-nav=quiz]'));
      q('[data-nav=quiz]').click();
      await wait(()=>q('[data-action=start-quiz]'));
      q('[name=quizfolder][value="hsk:1"]').click();
      await wait(()=>q('#quiz-available')?.textContent.includes('1 unique'));
      q('[data-action=start-quiz]').click();
      await wait(()=>q('[data-action="grade:Wrong"]'));
      q('[data-action="grade:Wrong"]').click();
      await wait(()=>q('[data-action="save-results:missed"]'));
      q('[data-action="save-results:missed"]').click();
      q('[data-action=auth-login]').click();
      q('#account-username').value='learner';
      q('#account-password').value='strong-password';
      q('#auth-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
      await wait(()=>q('#result-folder'));
      assert.match(q('#content').textContent,/Quiz Results/);
      assert.match(q('#content').textContent,/學校/);
      assert.match(q('#modal').textContent,/Save 1 word/);
      assert.equal(q('#result-folder').value,'new');
    } finally {guest.window.close();}
  });
  const {window:w}=dom;
  const entries=[
    {id:'9007199254740999',simplified:'学习',traditional:'學習',pinyin:'xué xí',definitions:['to study'],hsk_level:1},
    {id:'2',simplified:'朋友',traditional:'朋友',pinyin:'péng you',definitions:['friend'],hsk_level:1}
  ];
  const requests=[];
  w.fetch=async(url,options)=>{
    requests.push({url,body:options.body && JSON.parse(options.body)});
    let data=null;
    if(url==='/api/folders')data=Array.from({length:6},(_,i)=>({folderId:`hsk:${i+1}`,name:`HSK ${i+1}`,word_count:2,system:true}));
    if(url==='/api/quiz/count')data={available:2};
    if(url==='/api/quiz/generate')data={available:2,entries};
    return {ok:true,status:200,json:async()=>data};
  };
  const q=selector=>w.document.querySelector(selector);
  const click=selector=>{assert.ok(q(selector),selector);q(selector).click();};
  const wait=async predicate=>{
    for(let i=0;i<200 && !predicate();i++)await new Promise(resolve=>setTimeout(resolve,10));
    assert.ok(predicate(),`Expected quiz UI update: ${q('#toast')?.textContent||''} ${q('#content')?.textContent||''}`);
  };
  try {
    w.eval(source);
    await wait(()=>q('[data-nav=quiz]'));
    click('[data-nav=quiz]');
    await wait(()=>q('[name=quizfolder][value="hsk:1"]'));
    q('[name=quizfolder][value="hsk:1"]').click();
    await wait(()=>q('#quiz-available')?.textContent.includes('2 unique'));
    for(let layout=0;layout<6;layout++){
      if(!q('[name=quizfolder][value="hsk:1"]').checked){q('[name=quizfolder][value="hsk:1"]').click();await wait(()=>q('#quiz-available')?.textContent.includes('2 unique'));}
      q('#quiz-layout').value=String(layout);
      click('[data-action=start-quiz]');
      await wait(()=>q('[data-action="grade:Right"]'));
      assert.match(q('#content').textContent,/Card 1 of 2/);
      const reveals=w.document.querySelectorAll('[data-action^="reveal:"]');
      assert.equal(reveals.length,layout<3?2:1);
      click('[data-action^="reveal:"]');
      await wait(()=>w.document.querySelectorAll('[data-action^="reveal:"]').length===reveals.length-1);
      click('[data-action=exit-quiz]');
      await wait(()=>q('#quiz-layout'));
    }
    q('#quiz-length').value='Custom';
    q('#quiz-length').dispatchEvent(new w.Event('change',{bubbles:true}));
    q('#custom-length').value='10';
    q('[name=quizfolder][value="hsk:1"]').click();
    await wait(()=>q('#quiz-available')?.textContent.includes('2 unique'));
    click('[data-action=start-quiz]');
    await wait(()=>q('[data-action="grade:Right"]'));
    assert.equal(requests.filter(r=>r.url==='/api/quiz/generate').at(-1).body.length,10);
    click('[data-action="grade:Right"]');
    await wait(()=>q('#content').textContent.includes('Card 2 of 2'));
    click('[data-action="grade:Right"]');
    assert.match(q('#content').textContent,/Card 2 of 2/);
    await new Promise(resolve=>setTimeout(resolve,400));
    click('[data-action="grade:Easy"]');
    await wait(()=>q('#content').textContent.includes('Quiz Results'));
    assert.match(q('#content').textContent,/100%/);
    assert.match(q('#content').textContent,/2 QUESTIONS/);
    assert.equal(q('[data-action="save-results:missed"]').disabled,true);
    click('[data-action="save-results:all"]');
    assert.match(q('#modal').textContent,/Sign in required/);
    click('[data-action=close]');
    assert.match(q('#content').textContent,/Quiz Results/);
    click('[data-action=missed]');
    assert.match(q('#toast').textContent,/No missed words/);
    click('[data-action=again]');
    await wait(()=>q('[data-action="grade:Wrong"]'));
    click('[data-action="grade:Wrong"]');
    await new Promise(resolve=>setTimeout(resolve,400));
    click('[data-action="grade:Right"]');
    await wait(()=>q('#content').textContent.includes('Quiz Results'));
    assert.match(q('#content').textContent,/50%/);
    click('[data-action=missed]');
    await wait(()=>q('#content').textContent.includes('Card 1 of 1'));
    click('[data-action=exit-quiz]');
    await wait(()=>q('#quiz-layout'));
    assert.ok(!requests.some(r=>r.url.startsWith('/api/quiz/draft')));
    assert.deepEqual(errors,[]);
  } finally {w.close();}
});

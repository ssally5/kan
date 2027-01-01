import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {JSDOM} from 'jsdom';

test('folder navigation and personal annotations are visible and interactive in the built UI',async()=>{
  const asset=(await readdir(new URL('../dist/assets/',import.meta.url))).find(name=>name.endsWith('.js'));
  const source=await readFile(new URL('../dist/assets/'+asset,import.meta.url),'utf8');
  const customId='20000000-0000-4000-8000-000000000001';
  const entry={id:'9007199254740999',simplified:'\u5b66\u4e60',traditional:'\u5b78\u7fd2',pinyin:'xue2 xi2',definitions:['to study; to learn'],display_definition:'to study; to learn',hsk_level:1};
  let annotation=null,failContents=false,requests=[];
  const folders=[
    {folderId:'system:all',name:'All Saved Words',word_count:1,system:true},
    {folderId:'system:unorganized',name:'Unorganized',word_count:0,system:true},
    {folderId:customId,name:'Study',word_count:1,system:false},
    ...Array.from({length:6},(_,i)=>({folderId:`hsk:${i+1}`,name:`HSK ${i+1}`,word_count:i===0?1:0,system:true}))
  ];
  const fetchMock=async(url,options={})=>{
    const body=options.body?JSON.parse(options.body):{};requests.push({url,body});let data=null;
    if(url==='/api/auth/me')data={username:'learner'};
    if(url==='/api/preferences')data={characterScript:'simplified',defaultQuizLayout:0,defaultReviewLayout:0};
    if(url==='/api/account/state')data={review:{},completed:[],history:[],historyAvailable:false};
    if(url.startsWith('/api/saved?'))data={entries:[{...entry,saved_at:'2026-01-01T00:00:00Z'}],total:1};
    if(url==='/api/folders')data=folders;
    if(url==='/api/folders/contents'){
      if(failContents){failContents=false;return {ok:false,status:503,json:async()=>({error:'Folder request failed.'})};}
      data={folderId:body.folderId,name:folders.find(f=>f.folderId===body.folderId)?.name||'Study',entries:body.folderId==='system:unorganized'?[]:[{...entry,display_definition:annotation?.custom_definition||entry.definitions[0],personal_notes:annotation?.notes||null}],hasMore:false};
    }
    if(url==='/api/annotations/batch')data=body.entryIds.includes(entry.id)&&annotation?[{entry_id:entry.id,...annotation}]:[];
    if(url==='/api/annotations/save'){
      annotation={custom_definition:body.customDefinition?.trim()||null,notes:body.notes?.trim()||null};
      data={entry_id:entry.id,...annotation};
    }
    if(url==='/api/annotations/restore'){
      annotation=annotation?.notes?{custom_definition:null,notes:annotation.notes}:null;data={entry_id:entry.id,...(annotation||{custom_definition:null,notes:null})};
    }
    if(url==='/api/history')data=[];
    if(url==='/api/review/dashboard')data={mode:'days',intervals:[1,2,3,5,7,10],completedSessions:0,due:0,active:0,completed:0,levels:[0,0,0,0,0,0],activeCards:[],completedCards:[]};
    if(url==='/api/quiz/draft')data=null;
    if(url==='/api/dictionary/search')data=[{...entry,display_definition:annotation?.custom_definition||entry.definitions[0],personal_notes:annotation?.notes||null}];
    return {ok:true,status:200,json:async()=>data};
  };
  const create=()=>{const dom=new JSDOM('<div id="app"></div><div id="modal"></div><div id="toast"></div>',{url:'http://localhost:5173',runScripts:'outside-only',pretendToBeVisual:true});dom.window.fetch=fetchMock;dom.window.eval(source);return dom;};
  let dom=create(),w=dom.window,q=selector=>w.document.querySelector(selector);
  const wait=async predicate=>{for(let i=0;i<300&&!predicate();i++)await new Promise(resolve=>setTimeout(resolve,10));assert.ok(predicate(),'Expected UI update');};
  const click=selector=>{const item=q(selector);assert.ok(item,selector);item.click();};
  try{
    await wait(()=>q('.account')?.textContent.includes('learner'));
    click('[data-nav=saved]');
    assert.doesNotMatch(q('#content').textContent,/MY LIBRARY|MY FOLDERS|HSK VOCABULARY/);
    click('[data-nav=quiz]');
    assert.doesNotMatch(q('#content').textContent,/MY LIBRARY|MY FOLDERS|HSK VOCABULARY/);
    assert.equal(q('#content').querySelectorAll('[name=quizfolder]').length,folders.length);
    assert.equal(q('#content').querySelectorAll('.quiz-folder-option .icon').length,0);
    assert.doesNotMatch(q('#content').querySelector('.quiz-folder-grid').textContent,/\b\d+ words\b/);
    const quizOption=q('.quiz-folder-option');
    assert.equal(quizOption.querySelector('input').checked,false);
    quizOption.querySelector('span').click();
    assert.equal(quizOption.querySelector('input').checked,true,'clicking the folder name selects it');
    quizOption.querySelector('span').click();
    assert.equal(quizOption.querySelector('input').checked,false,'clicking the folder name clears it');
    click('[data-nav=saved]');
    click(`[data-action="folder:${customId}"]`);
    await wait(()=>q('.wordrow')?.textContent.includes('to study; to learn'));
    assert.match(q('#content').textContent,/Study · 1 words/);
    assert.match(q('.wordrow').textContent,/xue2 xi2/);
    click('.wordrow');
    assert.ok([...q('#modal').querySelectorAll('button')].some(button=>button.textContent.includes('Edit Definition & Notes')));
    click('[data-action^="edit-annotation:"]');
    await wait(()=>q('#my-definition'));
    q('#my-definition').value='Learn by studying regularly.';
    q('#my-notes').value='\u6211\u6bcf\u5929\u5b66\u4e60\u4e2d\u6587\u3002\nI study Chinese every day.';
    click('[data-action^="save-annotation:"]');
    await wait(()=>q('#modal').textContent.includes('Learn by studying regularly.'));
    assert.match(q('#modal').textContent,/My notes|\u6bcf\u5929/);
    click('[data-action=close]');
    click('[data-action="folder:overview"]');
    click(`[data-action="folder:${customId}"]`);
    await wait(()=>q('.wordrow')?.textContent.includes('Learn by studying regularly.'));
    click('[data-action="folder:overview"]');
    click('[data-action="folder:system:all"]');
    await wait(()=>q('.wordrow')?.textContent.includes('Learn by studying regularly.'));
    click('[data-action="folder:overview"]');
    click('[data-action="folder:system:unorganized"]');
    await wait(()=>q('#content').textContent.includes('This folder has no vocabulary yet.'));
    click('[data-action="folder:overview"]');
    click('[data-action="folder:hsk:1"]');
    await wait(()=>q('.wordrow')?.textContent.includes('Learn by studying regularly.'));
    failContents=true;
    click('[data-action="folder:overview"]');click(`[data-action="folder:${customId}"]`);
    await wait(()=>q('#content').textContent.includes('Folder request failed.'));
    click('[data-action=retry-folder]');
    await wait(()=>q('.wordrow')?.textContent.includes('Learn by studying regularly.'));
    click('.wordrow');click('[data-action^="edit-annotation:"]');
    await wait(()=>q('[data-action^="restore-annotation:"]'));
    click('[data-action^="restore-annotation:"]');
    await wait(()=>q('#modal')?.textContent.includes('to study; to learn'));
    assert.match(q('#modal').textContent,/I study Chinese every day\./);
    assert.ok(requests.some(request=>request.url==='/api/folders/contents'&&request.body.folderId==='hsk:1'));
  }finally{dom.window.close();}
});

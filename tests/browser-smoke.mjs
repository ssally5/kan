import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

const base='http://localhost:5174',debug='http://127.0.0.1:9222';
const created=await fetch(`${debug}/json/new?${encodeURIComponent(base)}`,{method:'PUT'});
if(!created.ok)throw new Error(`Could not create Edge test tab (${created.status}).`);
const target=await created.json();
const socket=new WebSocket(target.webSocketDebuggerUrl),pending=new Map();let nextId=1;
await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
socket.addEventListener('message',event=>{const message=JSON.parse(event.data);if(message.id&&pending.has(message.id)){const {resolve,reject}=pending.get(message.id);pending.delete(message.id);message.error?reject(new Error(message.error.message)):resolve(message.result);}});
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=nextId++;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.text);return r.result.value;};
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const wait=async(expression,label)=>{for(let i=0;i<400;i++){if(await evaluate(expression))return;await pause(100);}throw new Error(`Timed out waiting for ${label}.`);};
const click=async selector=>{const ok=await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return false;e.click();return true})()`);assert.ok(ok,`Missing control ${selector}`);};
const fill=async(selector,value)=>{const ok=await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return false;e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);assert.ok(ok,`Missing field ${selector}`);};
const username=`brtest_${randomUUID().replaceAll('-','').slice(0,16)}`,password='BrowserTest-Pass-928!';
let createdAccount=false,passed=[];
try{
  await send('Page.enable');await send('Runtime.enable');await send('Page.navigate',{url:base});
  await wait(`!!document.querySelector('#search')`,'search page');
  await click('[data-action="auth-login"]');await click('[data-action="auth-signup"]');
  await fill('#account-username',username);await fill('#account-password',password);await fill('#confirm-password',password);
  await click('#auth-form [type=submit]');createdAccount=true;
  await wait(`document.querySelector('.account')?.textContent.includes(${JSON.stringify(username)})`,'isolated test account');
  await click('[data-nav="saved"]');await click('[data-action="new-folder"]');
  await fill('#folder-name','Browser Folder');await click('[data-action="create-folder"]');
  await wait(`document.querySelector('#content')?.textContent.includes('Browser Folder')`,'custom folder creation');
  await click('[data-nav="search"]');await fill('#search','学习');
  await wait(`Array.from(document.querySelectorAll('#results .wordrow')).some(e=>e.textContent.includes('学习'))`,'dictionary result');
  await evaluate(`(()=>{const row=Array.from(document.querySelectorAll('#results .wordrow')).find(e=>e.textContent.includes('学习'));row.click();return true})()`);
  await wait(`document.querySelector('#modal')?.textContent.includes('学习')`,'word detail');
  await click('[data-action^="save-panel:"]');await wait(`document.querySelector('[name="savefolder"]')`,'folder membership selector');
  await evaluate(`(()=>{const label=Array.from(document.querySelectorAll('[name="savefolder"]')).find(x=>x.parentElement.textContent.includes('Browser Folder'));if(!label)return false;label.checked=true;label.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
  await click('[data-action^="save-word:"]');await wait(`document.querySelector('#modal')?.textContent.includes('Saved word updated.')||document.querySelector('#toast')?.textContent.includes('Saved word updated.')`,'save word');
  passed.push('search result saved into a custom folder');
  await click('[data-nav="saved"]');
  const customAction=await evaluate(`Array.from(document.querySelectorAll('[data-action^="folder:"]')).find(x=>x.textContent.includes('Browser Folder'))?.getAttribute('data-action')`);
  assert.ok(customAction);await click(`[data-action="${customAction}"]`);
  await wait(`document.querySelector('.wordrow')?.textContent.includes('学习')`,'custom-folder vocabulary');
  assert.match(await evaluate(`document.querySelector('#content').textContent`),/Browser Folder · 1 words/);passed.push('custom folder count and vocabulary rows');
  await click('.wordrow');
  await wait(`Array.from(document.querySelectorAll('#modal button')).some(x=>x.textContent.includes('Edit Definition & Notes'))`,'visible annotation action');
  await click('[data-action^="edit-annotation:"]');await wait(`document.querySelector('#my-definition')`,'annotation editor');
  await fill('#my-definition','Learn through regular study.');await fill('#my-notes','我每天学习中文。\nI study Chinese every day.');
  await click('[data-action^="save-annotation:"]');await wait(`document.querySelector('#modal')?.textContent.includes('Learn through regular study.')`,'saved personalized definition');
  assert.match(await evaluate(`document.querySelector('#modal').textContent`),/I study Chinese every day\./);passed.push('annotation save and immediate detail update');
  await click('[data-action="close"]');await click('[data-action="folder:overview"]');await click(`[data-action="${customAction}"]`);
  await wait(`document.querySelector('.wordrow')?.textContent.includes('Learn through regular study.')`,'personalized custom-folder row');
  await click('[data-action="folder:overview"]');await click('[data-action="folder:system:all"]');
  await wait(`document.querySelector('.wordrow')?.textContent.includes('Learn through regular study.')`,'All Saved Words contents');passed.push('All Saved Words contents');
  await click('[data-action="folder:overview"]');await click('[data-action="folder:system:unorganized"]');
  await wait(`document.querySelector('#content')?.textContent.includes('This folder has no vocabulary yet.')`,'empty Unorganized state');passed.push('Unorganized empty state');
  await click('[data-action="folder:overview"]');await click('[data-action="folder:hsk:1"]');
  await wait(`document.querySelector('.wordrow')`,'HSK 1 words');
  const hskCounts=await evaluate(`({total:Number(document.querySelector('.sectiontitle h2').textContent.match(/· (\\d+) words/)?.[1]),loaded:Number(document.querySelector('.sectiontitle span')?.textContent.match(/\\d+/)?.[0]),rows:document.querySelectorAll('.wordrow').length})`);
  assert.ok(hskCounts.rows>0);assert.equal(hskCounts.loaded,hskCounts.total,'HSK folder should load its full level');passed.push(`HSK 1 full list (${hskCounts.total} entries)`);
  await click('[data-action="folder:overview"]');await click(`[data-action="${customAction}"]`);await wait(`document.querySelector('.wordrow')`,'custom folder after return');
  await click('.wordrow');await wait(`!!document.querySelector('#modal button[data-action^="edit-annotation:"]')`,'reopened word detail');
  assert.match(await evaluate(`document.querySelector('#modal').textContent`),/Learn through regular study\./);passed.push('annotation persisted after close and reopen');
  await send('Page.reload');await wait(`document.querySelector('.account')?.textContent.includes(${JSON.stringify(username)})`,'session restoration after refresh');
  await click('[data-nav="search"]');await fill('#search','学习');await wait(`Array.from(document.querySelectorAll('#results .wordrow')).some(e=>e.textContent.includes('Learn through regular study.'))`,'personalized search result after refresh');
  await evaluate(`(()=>{Array.from(document.querySelectorAll('#results .wordrow')).find(e=>e.textContent.includes('学习')).click();return true})()`);
  await wait(`document.querySelector('#modal')?.textContent.includes('Learn through regular study.')`,'annotation after refresh');passed.push('annotation persisted after browser refresh');
  console.log(JSON.stringify({status:'passed',checks:passed}));
}finally{
  if(createdAccount){try{await evaluate(`fetch('/api/account',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({confirmation:'DELETE',password:${JSON.stringify(password)}})}).then(r=>r.status)`);}catch{}}
  try{socket.close();}catch{}
  try{await fetch(`${debug}/json/close/${target.id}`);}catch{}
}

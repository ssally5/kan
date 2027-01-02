import React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {AppShell, SearchPage, LegacyPage} from './ui.jsx';
import './styles.css';
import { accountForm, passwordInput } from './account.js';
import {words, layouts, freshState} from './data.js';
import {searchDictionary} from './dictionary-service.js';
import {
  registerAccount,
  loginAccount,
  restoreAccount,
  logoutAccount,
  getAccountState,
  saveAccountState,
  updateAccountProfile,
  updateAccountPassword,
  deleteAccount
} from './auth-service.js';
import {getSavedWords,addSavedWord,removeSavedWord} from './saved-service.js';
import {listFolders,createFolder,renameFolder,deleteFolders,getFolderContents,updateFolderMemberships,removeFolderMembership} from './folder-service.js';
import {countQuiz,generateQuiz,getQuizDraft,saveQuizDraft,deleteQuizDraft,saveQuizFolder} from './quiz-service.js';
import {getReviewDashboard,enrollReviewWords,enrollReviewFolders,enrollReviewSources,previewReviewSources,removeReviewWord,gradeReviewWord,saveReviewSettings,getDueReviewCards,advanceEmptyReviewSession} from './review-service.js';
import {getPreferences,updatePreferences} from './preferences-service.js';
import {getAnnotations,saveAnnotation,restoreDefinition} from './annotation-service.js';
import {getSearchHistory,recordSearch,deleteSearchHistoryItem,clearSearchHistory} from './history-service.js';
const $ = s => document.querySelector(s), esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const paths = {
  search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
  saved:'<path d="M6 3h12v18l-6-4-6 4z"/>',
  review:'<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6"/><path d="M12 7v5l3 2"/>',
  quiz:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="m9 12 2 2 4-5"/>',
  scan:'<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M7 9h10M7 13h10M7 17h6"/>',
  history:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  settings:'<circle cx="12" cy="12" r="4"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/>',
  folder:'<path d="M3 6h7l2 3h9v11H3z"/>',
  arrow:'<path d="M5 12h14m-5-5 5 5-5 5"/>',
  book:'<path d="M12 5v16M12 5C8 2 4 3 2 4v15c4-1 7-1 10 2 3-3 6-3 10-2V4c-4-1-7-1-10 1z"/>',
  menu:'<path d="M4 6h16M4 12h16M4 18h16"/>'
};
const icon = n => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${paths[n] || paths.book}</svg>`;
let searchRequest = 0, searchTimer = null, remoteSearchIndices = null, remoteSearchError = '';
let signedInUsername = null;
let authRestoring = true;
let savedEntries = [];
let savedLoading = false;
let savedError = '';
let folderContents=[];
let folderContentsHasMore=false,folderContentsOffset=0;
let folderContentsLoading=false,folderContentsError='';
let folderContentsName='';
let quizBusy=false, quizCountRequest=0, pendingQuizStart=null, quizDraftKnown=false, lastQuizGradeAt=0;
let accountRecoveryEmail = '';
let accountRecoveryEmailVerified = false;
let reviewDashboard=null,pendingReviewSettings=null;
const defaultPreferences=()=>({characterScript:'simplified',defaultQuizLayout:0,defaultReviewLayout:0});
let preferences=defaultPreferences(), savedPreferences=defaultPreferences(), preferenceEpoch=0, preferenceQueue=Promise.resolve(), preferenceRevision={};
let preferenceError='';
let pendingGuestResultSave=null, resultSaveBusy=false;
let legacyHistoryAvailable=false, historySaveTimer;
let annotationCache=new Map(), currentAnnotation=null, currentAnnotationWord=null, historyRequest=0,annotationBusy=false;
let pendingReviewSource=null,reviewActionBusy=false;

const accountLabel = () =>
  signedInUsername ? esc(signedInUsername) : 'Guest';
const dictionaryIdToIndex = new Map();
let state = freshState(),
  page = 'search',
  query = '',
  mode = 'Auto',
  folder = 'overview',
  selectedFolders = new Set(),
  selecting = false,
  intervals = [1, 2, 3, 5, 7, 10],
  schedule = 'days',
  quiz = null,
  paused = null,
  detailStack = [],
  lastFocus = null,
  historyOrigin = 'All',
  historyQuery = '',
  scanText = '',
  imageURL = '',
  activeLayout = 0,
  sessionNumber = 0,
  pendingSave = null;
const displayChinese=(w,script=preferences.characterScript)=>{
  const simplified=w?.simplified || w?.ch || '', traditionalForm=w?.traditional || w?.tr || '';
  return script==='traditional' ? traditionalForm || simplified : simplified || traditionalForm;
};
const ch = w => displayChinese(w), dueIds = () => Object.keys(state.review).map(Number).filter(id => schedule==='days' ? (!state.review[id].due || String(state.review[id].due)<=new Intl.DateTimeFormat('en-CA').format(new Date())) : (reviewDashboard?.passRemaining ? reviewDashboard.passRemaining.includes(String(state.review[id].dbId)) : (!state.review[id].due || Number(state.review[id].due)<=sessionNumber+1)));
const btn = (text, action, cls = '') => `<button class="${cls}" data-action="${action}" ${action==='save-results:missed'&&quiz?.results?.every(result=>result.grade!=='Wrong')?'disabled':''} ${action.startsWith('save-annotation:')&&annotationBusy?'disabled':''}>${text}</button>`;
function toast(t) {
  $('#toast').textContent = t;
  $('#toast').style.display = 'block';
  setTimeout(() => $('#toast').style.display = 'none', 3200)
}
function modal(html) {
  lastFocus = document.activeElement;
  $('#modal').innerHTML = `<div class="modalshade"><section class="modal" role="dialog" aria-modal="true" aria-label="Kan dialog"><div class="modalhead"><span class="eyebrow">KAN · EXPLORE CHINESE</span>${btn('✕', 'close', 'ghost small')}</div>${html}</section></div>`;
  $('#modal button')?.focus()
}
function close() {
  $('#modal').innerHTML = '';
  lastFocus?.focus()
}
function heading(title, sub = '') {
  return `<div class="heading"><h1>${title}</h1>${sub ? `<p>${sub}</p>`:''}</div>`
}
function row(w, origin = 'Chinese') {
  return `<button class="wordrow" data-word="${w.id}" data-origin="${origin}"><span class="han">${esc(ch(w))}</span><span class="wordtext"><div class="pinyin">${esc(w.py)}</div><div class="meaning">${esc(w.en)}</div></span><span class="hsk">${w.hsk ? 'HSK ' + w.hsk : ''}</span><span class="arrow">›</span></button>`
}
function wordlist(ids, origin = 'Chinese') {
  return `<div class="card wordlist">${ids.map(id => row(words[id], origin)).join('') || '<div class="empty">No words here yet.</div>'}</div>`
}
function guestGate() {
  modal(`<h2>Sign in required</h2><div class="notice">Sign in or create an account to save vocabulary and study progress.</div><div class="toolbar">${btn('Sign in', 'auth-login','primary')}${btn('Create account', 'auth-signup')}</div>`)
}
function protectedPage() {
  return `<div class="card empty">${icon('saved')}<h2>Sign in required</h2><p>Sign in to save vocabulary and study progress.</p>${btn('Sign in', 'auth-login','primary')} ${btn('Create account', 'auth-signup')}</div>`
}
const navs = [['search', 'Search'], ['saved', 'Saved Words'], ['review', 'Spaced Review'], ['quiz', 'Quiz'], ['scan', 'Scan'], ['history', 'Search History']];

const root = createRoot($('#app'));
let renderNumber = 0;
function render() {
  const isSearch = page === 'search' && !(preferenceError && signedInUsername);
  flushSync(() => root.render(
    <AppShell key={++renderNumber} page={page} navs={navs} paths={paths}
      authenticated={!!signedInUsername} username={signedInUsername} traditional={preferences.characterScript==='traditional'} due={dueIds().length}>
      {isSearch
        ? <SearchPage query={query} mode={mode} results={remoteSearchIndices !== null || remoteSearchError ? searchResults() : null} paths={paths} traditional={preferences.characterScript==='traditional'}
          authenticated={!!signedInUsername} due={dueIds().length} saved={state.saved.size} completed={state.completed.length}/>
        : <LegacyPage html={content()}/>}
    </AppShell>
  ));
  bindInputs();
  // If navigating back during an in-flight search, restart it against the
  // newly rendered results element.
  if (isSearch && query.trim() && remoteSearchIndices === null && !remoteSearchError) scheduleDictionarySearch();
}

function content() {
  if(authRestoring && page !== 'search') return `<div class="card empty"><h2>Restoring account…</h2></div>`;
  if(preferenceError && signedInUsername)return `<div class="card empty"><h2>Could not restore preferences</h2><p>${esc(preferenceError)}</p>${btn('Retry','retry-preferences','primary')} ${btn('Sign out','signout')}</div>`;
  if(quiz && (quiz.review ? page==='review' : page==='quiz'))return quizView();
  switch(page) {
    case'search':
      return '';
    case'saved':
      return savedPage();
    case'review':
      return liveReviewPage();
    case'quiz':
      return quizSetup();
    case'scan':
      return scanPage();
    case'history':
      return historyPage();
    default:
      return settingsPage()
  }
}
const normalize = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\s1-5]/g, '');
function searchResults() {
  if(remoteSearchError)return `<div class="card empty">${esc(remoteSearchError)}</div>`;
  if(remoteSearchIndices===null)return '<div class="card empty">Enter Chinese, pinyin, or English to search.</div>';
  return remoteSearchIndices.length ? wordlist(remoteSearchIndices,mode==='Auto' ?
    (/[\u3400-\u9fff]/.test(query) ? 'Chinese' : 'Pinyin') : mode) :
    '<div class="card empty">No dictionary matches found.</div>';
}
function scheduleDictionarySearch() {
  clearTimeout(searchTimer);
  const ticket = ++searchRequest;
  remoteSearchIndices = null;
  remoteSearchError = '';
  const results = $('#results');
  if (!results) return;
  if (!query.trim()) {
    results.innerHTML = '<div class="card empty">Enter Chinese, pinyin, or English to search the dictionary.</div>';
    return;
  }
  results.innerHTML = '<div class="card empty">Searching dictionary…</div>';
  searchTimer = setTimeout(async () => {
    try {
      const entries = await searchDictionary(query, mode);
      if (ticket !== searchRequest || page !== 'search') return;
      const indices = entries.map(entry => {
        let index = dictionaryIdToIndex.get(entry.id);
        if (index === undefined) {
          index = words.length;
          dictionaryIdToIndex.set(entry.id, index);
          words.push({id:index, dbId:entry.id, ch:entry.simplified, tr:entry.traditional,
            py:entry.pinyin, en:entry.display_definition||(entry.definitions || []).join('; '), originalEn:(entry.definitions||[]).join('; '), notes:entry.personal_notes||null, hsk:entry.hsk_level,
            ex:'', translation:''});
        } else {words[index].originalEn=(entry.definitions||[]).join('; ');words[index].en=entry.display_definition||words[index].originalEn;words[index].notes=entry.personal_notes||null;}
        return index;
      });
      remoteSearchIndices = indices;
      $('#results').innerHTML = searchResults();
    } catch (error) {
      if (ticket !== searchRequest || page !== 'search') return;
      remoteSearchError = error.message || 'Could not search the dictionary.';
      $('#results').innerHTML = searchResults();
    }
  }, 250);
}
function tokens(text, origin = 'Chinese') {
  let out = '',
    i = 0,
    sorted = [...words].flatMap(w=>[w.ch,w.tr].filter(Boolean).map(text=>({w,text}))).sort((a,b)=>b.text.length-a.text.length);
  while(i < text.length) {
    let match = sorted.find(item => text.startsWith(item.text, i));
    if(match) {
      out+=`<button data-word="${match.w.id}" data-origin="${origin}">${esc(match.text)}</button>`;
      i+=match.text.length
    }else{
      out+=esc(text[i]);
      i++
    }
  }
  return `<div class="tokens">${out}</div>`
}
function openWordLegacy(id, origin = 'Chinese', nested = false) {
  if(!nested)detailStack = [];
  detailStack.push({id, origin});
  if(signedInUsername) {
    state.history = state.history.filter(x => x.id !== id);
    state.history.unshift({id, origin});
    persistHistory();
  }
  const w = words[id];
  const dbId=w.dbId ? String(w.dbId):null;
  const saved=dbId && state.saved.has(dbId);
  const isTraditional=preferences.characterScript==='traditional', alternate=isTraditional?w.ch:w.tr;
  modal(`${detailStack.length > 1 ? btn('← Back to previous word', 'detail-back', 'ghost small'):''}<div class="detailhan">${esc(ch(w))}</div><div class="row spread"><span class="pinyin" style="font-size:18px">${esc(w.py)}</span><span class="hsk">${w.hsk ? 'HSK ' + w.hsk : 'HSK level unavailable'}</span></div>${alternate && alternate!==ch(w)?`<div class="muted">${isTraditional?'Simplified':'Traditional'}: ${esc(alternate)}</div>`:''}<div class="detaildefs">${esc(w.en)}</div>${w.ex ? `<div class="eyebrow">IN CONTEXT</div><div class="example">${tokens(w.ex, origin)}<span class="muted">${esc(w.translation)}</span></div>` : ''}<div class="toolbar">${dbId ? btn(saved?'Manage saved word':'＋ Save word', 'save-panel:' + id, 'primary full'):''}</div>`)
}
function openWord(id, origin='Chinese', nested=false){
  if(!nested)detailStack=[];detailStack.push({id,origin});const w=words[id];if(!w)return;
  if(signedInUsername){state.history=state.history.filter(x=>x.id!==id);state.history.unshift({id,origin});recordSearch(query||w.ch||'',origin==='Chinese'?'Auto':origin,w.dbId||null).then(result=>{const item=state.history.find(entry=>entry.id===id);if(item&&result.historyId)item.historyId=result.historyId;}).catch(()=>{});}
  currentAnnotation=null;currentAnnotationWord=id;
  const dbId=w.dbId?String(w.dbId):null,saved=dbId&&state.saved.has(dbId),traditional=preferences.characterScript==='traditional',alternate=traditional?w.ch:w.tr;
  modal(`${detailStack.length>1?btn('Back to previous word','detail-back','ghost small'):''}<div class="detailhan">${esc(ch(w))}</div><div class="row spread"><span class="pinyin" style="font-size:18px">${esc(w.py)}</span><span class="hsk">${w.hsk?'HSK '+w.hsk:'HSK level unavailable'}</span></div>${alternate&&alternate!==ch(w)?`<div class="muted">${traditional?'Simplified':'Traditional'}: ${esc(alternate)}</div>`:''}<div class="detaildefs">${esc(w.en)}</div>${w.originalEn&&w.originalEn!==w.en?`<details><summary>View Original Definition</summary><div class="detaildefs">${esc(w.originalEn)}</div></details>`:''}${w.notes?`<section class="personal-notes"><strong>My notes</strong><div>${esc(w.notes)}</div></section>`:''}${dbId?btn('✎ Edit Definition & Notes','edit-annotation:'+id,'ghost small'):''}${w.ex?`<div class="eyebrow">IN CONTEXT</div><div class="example">${tokens(w.ex,origin)}<span class="muted">${esc(w.translation)}</span></div>`:''}<div class="toolbar">${dbId?btn(saved?'Manage saved word':'Save word','save-panel:'+id,'primary full'):''}</div>`);
}
function annotationEditor(id){const w=words[id];modal(`<h2>Edit Definition & Notes · ${esc(ch(w))}</h2><label>Original Definition (read-only)</label><div class="detaildefs readonly">${esc(w.originalEn||w.en)}</div><label for="my-definition">My Definition (optional)</label><textarea id="my-definition" class="full" maxlength="2000" rows="3">${esc(currentAnnotation?.custom_definition||'')}</textarea><label for="my-notes">My Notes (optional)</label><textarea id="my-notes" class="full" maxlength="10000" rows="5">${esc(currentAnnotation?.notes||'')}</textarea><div class="toolbar">${btn('Save Changes','save-annotation:'+id,'primary')}${btn('Cancel','close')}${currentAnnotation?.custom_definition?btn('Restore Original Definition','restore-annotation:'+id,'ghost'):''}${currentAnnotation?.notes?btn('Delete Notes','delete-annotation-notes:'+id,'danger ghost'):''}</div>`)}
function updatePersonalization(entryId,record){const key=String(entryId);for(const list of [savedEntries,folderContents,reviewDashboard?.activeCards||[],reviewDashboard?.completedCards||[]])for(const entry of list){if(String(entry.id)===key){entry.display_definition=record?.custom_definition||((entry.definitions||[]).join('; '));entry.personal_notes=record?.notes||null;}}for(const item of state.history){const word=words[item.id];if(String(word?.dbId)===key){word.originalEn=word.originalEn||word.en;word.en=record?.custom_definition||word.originalEn;word.notes=record?.notes||null;}}}
async function savePanel(id) {
  if(!signedInUsername) {
    pendingSave = id;
    return guestGate()
  }
  const w=words[id],dbId=String(w.dbId);
  const saved=state.saved.has(dbId);
  for(const folder of state.folders.filter(item=>!item.system&&!item.id.startsWith('hsk:'))){
    try {
      const contents=await getFolderContents(folder.id);
      folder.words=contents.entries.map(entry=>dictionaryIdToIndex.get(String(entry.id))).filter(index=>index!==undefined);
    } catch(error){folder.words=[];}
  }
  modal(`<h2>${saved?'Manage':'Save'} ${esc(ch(w))}</h2><p class="muted">Select folders for this word.</p>${state.folders.filter(f=>!f.system&&!f.id.startsWith('hsk:')).map(f => `<label class="check"><input type="checkbox" name="savefolder" value="${f.id}" ${f.words.includes(id) ? 'checked':''}>${esc(f.name)}</label>`).join('')}<label>New folder (optional)</label><input id="newfolder" class="full" placeholder="Folder name"><p class="muted">Words without a folder appear in Unorganized.</p>${btn(saved?'Update':'Save word', 'save-word:' + id, 'primary full')}${!state.review[id]?btn('Add to Spaced Review','enroll-word:'+id,'full'):''}${saved ? btn('Unsave permanent word', 'unsave-confirm:'+dbId, 'danger ghost full'):''}`)
}
function savedPageLegacy() {
  if(folder==='overview'){
    const items=state.folders;
    return heading('Saved Words')+(!signedInUsername?protectedPage():`<div class="toolbar">${btn(selecting?'Done selecting':'Select folders','select-folders')}${btn('＋ New folder','new-folder','primary')}</div><div class="grid compact-folders">${items.map(f=>`<div class="card folder-tile"><button class="folder-open" data-action="folder:${f.id}">${icon('folder')}<strong>${esc(f.name)}</strong><small>${Number(f.word_count||f.wordCount||0)} words</small></button>${selecting&&!f.id.startsWith('system:')&&!f.id.startsWith('hsk:')?`<button class="folder-select" data-action="select-one-folder:${f.id}" aria-label="Select ${esc(f.name)}">${selectedFolders.has(f.id)?'☑':'☐'}</button>`:''}<button class="folder-review" data-action="folder-review:${f.id}" aria-label="Add ${esc(f.name)} to Spaced Review" title="Add to Spaced Review">◷＋</button></div>`).join('')||'<div class="empty">No folders yet.</div>'}</div>${selecting?`<div class="toolbar">${btn('Add selected to review','bulk-review')}${btn('Quiz selected','bulk-quiz')}${btn('Delete selected folders','bulk-delete','danger')}</div>`:''}`);
  }
  if(folder!=='overview'){
    const current=state.folders.find(item=>item.id===folder),title=current?.name||'Saved Words',entries=folder==='system:all'?savedEntries:folderContents;
    const list=savedLoading?'<div class="empty">Loading saved words…</div>':entries.length?`<div class="card wordlist">${entries.map(entry=>{const index=dictionaryIdToIndex.get(String(entry.id));return `<div class="row"><button class="wordrow" data-word="${index}" data-origin="Saved"><span class="han">${esc(displayChinese(entry))}</span><span class="wordtext"><div class="pinyin">${esc(entry.pinyin)}</div><div class="meaning">${esc(entry.display_definition||(entry.definitions||[]).join('; '))}</div></span><span class="hsk">${entry.hsk_level?'HSK '+entry.hsk_level:''}</span></button>${!String(folder).startsWith('system:')&&!String(folder).startsWith('hsk:')?btn('Remove from folder','remove-from-folder:'+entry.id,'danger small'):''}</div>`}).join('')}</div>${folderContentsHasMore?btn('Load more words','load-folder-more','ghost full'):''}`:'<div class="card empty">This folder has no vocabulary yet.</div>';
    return heading('Saved Words')+(!signedInUsername?protectedPage():`${btn('← Back to Folders','folder:overview','ghost small')}<div class="sectiontitle"><h2>${esc(title)} · ${current?.word_count??current?.wordCount??entries.length} words</h2></div><div class="toolbar">${btn('Quiz this folder','folder-quiz','small')}${btn('Add to Spaced Review','folder-review:'+folder,'small')}</div>${list}`);
  }
  let title = folder === 'all' ? 'All saved words':folder === 'unorganized' ? 'Unorganized':state.folders.find(f => f.id === folder)?.name || 'All saved words';
  const allRows=savedEntries.map(entry=>{
    const index=dictionaryIdToIndex.get(String(entry.id));
    return index===undefined ? null : {entry,index};
  }).filter(Boolean);
  const body=savedLoading ? `<div class="card empty">Loading saved words…</div>` : savedError ? `<div class="card empty">${esc(savedError)}</div>` : !allRows.length ? `<div class="card empty">${icon('saved')}<h2>No saved words yet</h2><p>Save a dictionary result to see it here.</p></div>` : `<div class="card wordlist">${allRows.map(({entry,index})=>`<button class="wordrow" data-word="${index}" data-origin="Saved"><span class="han">${esc(displayChinese(entry))}</span><span class="wordtext"><div class="pinyin">${esc(entry.pinyin)}</div><div class="meaning">${esc(entry.display_definition||(entry.definitions||[]).join('; '))}</div></span><span class="hsk">${entry.hsk_level?'HSK '+entry.hsk_level:''}</span><span class="arrow">›</span></button>`).join('')}</div>`;
  const unorganizedRows=savedEntries.filter(entry=>!state.folders.some(f=>f.words.includes(dictionaryIdToIndex.get(String(entry.id)))));
  const unorganizedBody=!unorganizedRows.length?`<div class="card empty">No unorganized saved words.</div>`:`<div class="card wordlist">${unorganizedRows.map(entry=>{const index=dictionaryIdToIndex.get(String(entry.id));return `<button class="wordrow" data-word="${index}" data-origin="Saved"><span class="han">${esc(displayChinese(entry))}</span><span class="wordtext"><div class="pinyin">${esc(entry.pinyin)}</div><div class="meaning">${esc((entry.definitions||[]).join('; '))}</div></span><span class="hsk">${entry.hsk_level?'HSK '+entry.hsk_level:''}</span><span class="arrow">›</span></button>`}).join('')}</div>`;
  const folderBody=!folderContents.length?`<div class="card empty">This folder has no saved words.</div>`:`<div class="card wordlist">${folderContents.map(entry=>{let index=dictionaryIdToIndex.get(String(entry.id));return `<div class="row"><button class="wordrow" data-word="${index}" data-origin="Saved"><span class="han">${esc(displayChinese(entry))}</span><span class="wordtext"><div class="pinyin">${esc(entry.pinyin)}</div><div class="meaning">${esc((entry.definitions||[]).join('; '))}</div></span><span class="hsk">${entry.hsk_level?'HSK '+entry.hsk_level:''}</span><span class="arrow">›</span></button>${btn('Remove from folder','remove-from-folder:'+entry.id,'danger small')}</div>`}).join('')}</div>`;
  const viewBody=folder==='all'?body:folder==='unorganized'?unorganizedBody:folderBody;
  return heading('Saved Words') + (!signedInUsername ? protectedPage():`<div class="toolbar">${btn('All saved words · ' + savedEntries.length, 'folder:all', folder === 'all' ? 'primary':'')}${btn('Unorganized', 'folder:unorganized', folder === 'unorganized' ? 'primary':'')}<span style="flex:1"></span>${btn(selecting ? 'Done selecting':'Select folders', 'select-folders')}${btn('＋ New folder', 'new-folder')}</div><div class="grid">${state.folders.map(f => `<button class="card folder ${selectedFolders.has(f.id) ? 'primary':''}" data-action="folder:${f.id}">${icon('folder')} ${selecting ? (selectedFolders.has(f.id) ? '☑':'☐'):''}<strong>${esc(f.name)}</strong><small>${f.wordCount||0} words</small></button>`).join('')}</div>${selecting ? `<div class="toolbar"><span>${selectedFolders.size} selected</span>${btn('Add to review', 'bulk-review')}${btn('Quiz words', 'bulk-quiz')}${btn('Delete folders', 'bulk-delete', 'danger')}</div>`:''}<div class="sectiontitle space"><h2>${esc(title)} <span>· ${folder==='all'?savedEntries.length:folder==='unorganized'?unorganizedRows.length:folderContents.length} words</span></h2>${typeof folder==='string' && folder!=='all' && folder!=='unorganized'?`<div>${btn('Rename','rename-folder','small')}${btn('Delete','delete-folder','small danger')}</div>`:''}</div>${viewBody}`)
}
function savedPage(){
  if(!signedInUsername)return heading('Saved Words')+protectedPage();
  if(folder==='overview'){
    return heading('Saved Words')+`<div class="toolbar">${btn(selecting?'Done selecting':'Select folders','select-folders')}${btn('＋ New folder','new-folder','primary')}</div><div class="grid compact-folders">${state.folders.map(f=>`<div class="card folder-tile"><button class="folder-open" data-action="folder:${f.id}">${icon('folder')}<strong>${esc(f.name)}</strong><small>${Number(f.word_count||f.wordCount||0)} words</small></button>${selecting&&!f.id.startsWith('system:')&&!f.id.startsWith('hsk:')?`<button class="folder-select" data-action="select-one-folder:${f.id}" aria-label="Select ${esc(f.name)}">${selectedFolders.has(f.id)?'☑':'☐'}</button>`:''}<button class="folder-review" data-action="folder-review:${f.id}" aria-label="Add ${esc(f.name)} to Spaced Review" title="Add to Spaced Review">◷＋</button></div>`).join('')||'<div class="empty">No folders yet.</div>'}</div>${selecting?`<div class="toolbar">${btn('Add selected to review','bulk-review')}${btn('Quiz selected','bulk-quiz')}${btn('Delete selected folders','bulk-delete','danger')}</div>`:''}`;
  }
  const current=state.folders.find(item=>item.id===folder),title=folderContentsName||current?.name||'Saved Words',all=folder==='system:all',entries=all?savedEntries:folderContents,total=all?savedEntries.length:Number(current?.word_count??current?.wordCount??entries.length);
  let list;
  if(folderContentsLoading||all&&savedLoading)list='<div class="card empty" role="status">Loading folder vocabulary…</div>';
  else if(folderContentsError||all&&savedError)list=`<div class="card empty" role="alert"><p>${esc(folderContentsError||savedError)}</p>${btn('Retry loading folder','retry-folder','primary')}</div>`;
  else if(!entries.length)list='<div class="card empty">This folder has no vocabulary yet.</div>';
  else list=`<div class="card wordlist">${entries.map(entry=>{const index=dictionaryIdToIndex.get(String(entry.id));return `<div class="row"><button class="wordrow" data-word="${index}" data-origin="Saved"><span class="han">${esc(displayChinese(entry))}</span><span class="wordtext"><div class="pinyin">${esc(entry.pinyin)}</div><div class="meaning">${esc(entry.display_definition||(entry.definitions||[]).join('; '))}</div></span><span class="hsk">${entry.hsk_level?'HSK '+entry.hsk_level:''}</span><span class="arrow">›</span></button>${btn('Edit definition & notes','edit-annotation:'+index,'small')}${!String(folder).startsWith('system:')&&!String(folder).startsWith('hsk:')?btn('Remove from folder','remove-from-folder:'+entry.id,'danger small'):''}</div>`}).join('')}</div>`;
  return heading('Saved Words')+`${btn('← Back to Folders','folder:overview','ghost small')}<div class="sectiontitle"><h2>${esc(title)} · ${total} words</h2><span>${entries.length} loaded</span></div><div class="toolbar">${btn('Quiz this folder','folder-quiz','small')}${btn('Add to Spaced Review','folder-review:'+folder,'small')}</div>${list}${folderContentsHasMore?btn('Load more words','load-folder-more','ghost full'):''}`;
}
function liveReviewPage() {
  if(!signedInUsername)return heading('Spaced Review')+protectedPage();
  const d=reviewDashboard||{due:0,active:0,completed:0,levels:[0,0,0,0,0,0],nextReview:null};
  const next=d.nextReview?(schedule==='days'?`Next scheduled: ${esc(d.nextReview)}`:`Next scheduled session: ${d.nextReview.session}`):'No future reviews scheduled.';
  return heading('Spaced Review')+`<div class="card study"><div class="row spread"><div><h2>${d.due} ${schedule==='days'?'words due today':'words due this session'}</h2><p>Overdue words stay eligible. ${next}</p></div><div><label for="review-count">Words this time</label><input id="review-count" type="number" min="1" max="${Math.max(1,d.due)}" value="${Math.max(1,d.due)}" style="width:85px"></div></div>${btn(d.due?'Start review':'Practice early', 'start-review', 'primary')}${d.due===0&&schedule==='sessions'&&d.active?btn('Advance empty pass','advance-empty-review','small'):''}</div><div class="toolbar">${btn('Add words or folders', 'add-backlog')}${btn('All backlog', 'manage-backlog')}${btn('Completed Backlog: '+d.completed, 'completed')}${btn('Review settings','account')}</div><div class="sectiontitle"><h2>Review levels</h2><span>${schedule==='days'?'Calendar days':'Review sessions'}</span></div><div class="levels">${intervals.map((n,i)=>`<div class="card level"><small>LEVEL ${i+1}</small><strong>${d.levels?.[i]||0}</strong><small>${n} ${schedule}</small></div>`).join('')}</div><div class="notice">Wrong resets to Level 1. Right repeats the current level. Easy advances one level. Easy on an eligible Level 6 card graduates it.</div><label for="review-layout">Flashcard layout</label>${layoutSelect('review-layout')}<div class="stats"><div><strong>${d.active}</strong><small>active words</small></div><div><strong>${d.completed}</strong><small>completed backlog</small></div><div><strong>${d.completedSessions||0}</strong><small>completed passes</small></div></div>`
}
function layoutSelect(id) {
  const selected=id.includes('review')?preferences.defaultReviewLayout:preferences.defaultQuizLayout;
  return `<select id="${id}" class="full">${layouts.map((l, i) => `<option value="${i}" ${i===selected?'selected':''}>${l[0]} → ${l[2].map(x => ({ch:'Chinese', py:'Pinyin', en:'English'}[x])).join(' + ')}</option>`).join('')}</select>`
}
function quizSetupLegacy() {
  return heading('Quiz') + `<div class="card wide">${paused && signedInUsername ? `<div class="notice row spread">You have an unfinished quiz. ${btn('Resume', 'resume', 'small primary')}${btn('Discard', 'discard-quiz', 'small danger')}</div>`:''}<div class="form-grid"><div><label for="quiz-source">Choose your vocabulary</label><select id="quiz-source" class="full"><option value="random">Random HSK words</option><option value="folders" ${signedInUsername ? '':'disabled'}>Selected saved folders</option></select><div id="source-options"><label>HSK levels</label><div class="chips">${[1, 2, 3, 4, 5, 6].map(n => `<label class="check"><input type="checkbox" name="hsk" value="${n}" ${n < 4 ? 'checked':''}>${n}</label>`).join('')}</div></div><p id="quiz-available" class="muted" role="status">Counting available words…</p><label for="quiz-length">Number of words</label><select id="quiz-length" class="full">${[10, 20, 30, 50, 'All', 'Custom'].map(n => `<option>${n}</option>`).join('')}</select><input id="custom-length" class="full space" type="number" min="1" step="1" placeholder="Custom word count" hidden></div><div><label for="quiz-layout">Flashcard layout</label>${layoutSelect('quiz-layout')}<label for="quiz-script">Character display</label><select id="quiz-script" class="full"><option value="default">Use my preference</option><option value="simplified">Simplified 简体</option><option value="traditional">Traditional 繁體</option></select><div class="notice">Reveal answers optionally, then grade Wrong, Right, or Easy. Quiz grades never change spaced review levels.</div></div></div><div class="toolbar">${btn('Start quiz ' + icon('arrow'), 'start-quiz', 'primary')}<span class="muted">${signedInUsername ? 'Unfinished quizzes can be resumed.':'Guest quizzes are temporary. Refreshing discards progress.'}</span></div><small class="muted">If fewer words are available, the quiz uses all matching words.</small></div>`
}
function quizSetup(){return heading('Quiz','Select one or more folders to begin.')+`<div class="card wide quiz-setup">${paused&&signedInUsername?`<div class="notice row spread">You have an unfinished quiz. ${btn('Resume','resume','small primary')}${btn('Discard','discard-quiz','small danger')}</div>`:''}<div class="toolbar">${btn('Clear selection','clear-quiz-sources','ghost small')}<strong id="quiz-available">Select a folder to begin.</strong></div><div class="quiz-folder-grid">${state.folders.map(f=>`<label class="quiz-folder-option"><input type="checkbox" name="quizfolder" value="${esc(f.id)}"><span>${esc(f.name)}</span></label>`).join('')}</div>${!signedInUsername?'<p class="muted">Sign in to unlock your personal folders.</p>':''}<div class="form-grid"><div><label for="quiz-length">Number of words</label><select id="quiz-length" class="full">${[10,20,30,50,'All','Custom'].map(n=>`<option>${n}</option>`).join('')}</select><input id="custom-length" class="full space" type="number" min="1" step="1" placeholder="Custom word count" hidden></div><div><label for="quiz-layout">Flashcard layout</label>${layoutSelect('quiz-layout')}<label for="quiz-script">Character display</label><select id="quiz-script" class="full"><option value="default">Use my preference</option><option value="simplified">Simplified</option><option value="traditional">Traditional</option></select></div></div><div class="toolbar">${btn('Start quiz','start-quiz','primary')}</div></div>`}
function quizView() {
  if(quiz.done)return resultsView();
  let w = words[quiz.ids[quiz.index]],
    layout = layouts[quiz.layout],
    character = displayChinese(w,quiz.script==='default'?preferences.characterScript:quiz.script);
  const field = f => `<div class="${{ch:'han', py:'pinyin', en:'meaning'}[f]}">${esc(f === 'ch' ? character:w[f])}${f==='en'&&quiz.revealed.includes('en')&&w.notes?`<section class="personal-notes"><strong>My notes</strong><div>${esc(w.notes)}</div></section>`:''}</div>`;
  return heading(quiz.practice ? 'Practice':quiz.review ? 'Spaced Review':'Quiz', 'You can grade without revealing the answer.') + `<div class="flash"><div class="row spread"><span>Card ${quiz.index + 1} of ${quiz.ids.length}</span>${btn(signedInUsername && !quiz.review ? 'Pause quiz':'Exit session', 'exit-quiz', 'small ghost')}</div><div class="progress"><div style="width:${quiz.index/quiz.ids.length*100}%"></div></div><div class="card flashcard">${layout[1].map(field).join('')}<div style="width:65%;border-top:1px solid var(--line);margin:12px"></div>${layout[2].map(f => quiz.revealed.includes(f) ? field(f):btn('Reveal ' + ({ch:'Chinese', py:'pinyin', en:'meaning'}[f]), 'reveal:' + f, 'full')).join('')}</div><div class="grades">${btn('↺ Wrong', 'grade:Wrong', 'danger')}${btn('✓ Right', 'grade:Right')}${btn('✧ Easy', 'grade:Easy', 'primary')}</div><p class="muted">${quiz.review && !quiz.practice ? 'Wrong: reset · Right: repeat · Easy: advance':'Scheduled progress stays unchanged.'}</p></div>`
}
function resultsViewLegacy() {
  const counts = g => quiz.results.filter(r => r.grade === g).length;
  return heading(quiz.practice?'Practice Results':quiz.review ? 'Review Results':'Quiz Results') + `<div class="card"><div class="row spread"><div><span class="eyebrow">ACCURACY · ${quiz.results.length} QUESTIONS</span><div class="study-count">${Math.round((counts('Right') + counts('Easy'))/quiz.results.length*100)}%</div></div><div class="stats">${['Wrong', 'Right', 'Easy'].map(g => `<div><strong>${counts(g)}</strong><small>${g}</small></div>`).join('')}</div></div><div class="toolbar">${btn('Quiz again', 'again', 'primary')}${btn('Quiz missed', 'missed')}${btn('Save all', 'save-results:all')}<button data-action="save-results:missed" ${counts('Wrong')?'':'disabled'}>Save missed</button>${btn('Done', 'done')}</div><div class="notice">${quiz.practice?'Practice grades did not change review scheduling.':quiz.review?'Each review grade was saved immediately.':'Quiz results do not change your spaced review schedule.'} Completed quiz reports are not retained after you leave.</div>${quiz.results.map(r => `<div class="row">${row(words[r.id])}<span class="resultgrade">${r.grade}</span></div>`).join('')}</div>`
}
function resultsViewCurrent(){const counts=g=>quiz.results.filter(r=>r.grade===g).length,missed=[...new Set(quiz.results.filter(r=>r.grade==='Wrong').map(r=>words[r.id]?.dbId).filter(Boolean))],quizActions=!quiz.review?`${btn('Save all','save-results:all')}${btn('Save missed','save-results:missed')}${btn('Add all to Spaced Review','review-results:all')}<button data-action="review-results:missed" ${missed.length?'':'disabled'}>Add missed to Spaced Review</button>`:'';return heading(quiz.practice?'Practice Results':quiz.review?'Review Results':'Quiz Results')+`<div class="card"><div class="row spread"><div><span class="eyebrow">ACCURACY · ${quiz.results.length} QUESTIONS</span><div class="study-count">${Math.round((counts('Right')+counts('Easy'))/Math.max(1,quiz.results.length)*100)}%</div></div><div class="stats">${['Wrong','Right','Easy'].map(g=>`<div><strong>${counts(g)}</strong><small>${g}</small></div>`).join('')}</div></div><div class="toolbar result-actions">${btn('Quiz again','again','primary')}${btn('Quiz missed','missed')}${quizActions}${btn('Done','done')}</div>${quiz.results.map(r=>`<div class="row">${row(words[r.id])}<span class="resultgrade">${r.grade}</span></div>`).join('')}</div>`}
function resultsView(){return resultsViewCurrent();}
function scanPage() {
  return heading('Scan') + `<div class="wide"><div class="scanbox">${imageURL ? `<img class="scanpreview" src="${imageURL}" alt="Selected image preview">`:icon('scan')}<p class="muted">Upload an image or take a photo.</p><div class="toolbar" style="justify-content:center">${btn('Choose image', 'upload', 'primary')}${btn('Take photo', 'camera')}</div><input type="file" id="upload" accept="image/*" hidden><input type="file" id="camera" accept="image/*" capture="environment" hidden></div><div class="notice">Image preview is available. OCR will be connected in a backend slice. For now, try the sample passage or type your own Chinese below.</div><div class="sectiontitle"><h2>Recognized text</h2>${btn('Use sample passage', 'sample-scan', 'small')}</div><textarea id="scan-text" class="full" placeholder="Paste or correct Chinese text here…">${esc(scanText)}</textarea><div class="toolbar">${btn('Look up words', 'segment', 'primary')}${btn('Clear', 'clear-scan', 'ghost')}</div><div id="scan-result">${scanText ? `<div class="card">${tokens(scanText, 'Scan')}</div>`:''}</div></div>`
}
function historyPage() {
  return heading('Search History', 'Opened entries, most recent first.') + (!signedInUsername ? protectedPage():`<div class="toolbar"><input id="history-search" placeholder="Search your history" aria-label="Search history" value="${esc(historyQuery)}"><select id="history-origin" aria-label="Lookup origin">${['All', 'Chinese', 'Pinyin', 'English', 'Scan'].map(s => `<option ${historyOrigin === s ? 'selected':''}>${s}</option>`).join('')}</select>${btn('Clear history', 'clear-history', 'danger small')}</div><div id="history-list">${historyList()}</div>`)
}
function historyList() {
  let entries = state.history.filter(x => (historyOrigin === 'All' || x.origin === historyOrigin) && normalize(words[x.id].ch + words[x.id].py + words[x.id].en).includes(normalize(historyQuery)));
 return `<div class="card wordlist">${entries.map(x => `<div class="row">${row(words[x.id], x.origin)}${x.query?`<small class="muted">${esc(x.query)}</small>`:''}${btn('×', 'delete-history:' + (x.historyId||x.id), 'ghost small')}</div>`).join('') || '<div class="empty">No history yet. Only opened words appear here.</div>'}</div>`
}
function settingsPage() {
  return heading('Settings & Account') + `<div class="wide card"><h2>Language & display</h2><label for="script">Chinese characters</label><select id="script" class="full"><option value="simplified" ${preferences.characterScript==='simplified' ? 'selected':''}>Simplified 简体中文</option><option value="traditional" ${preferences.characterScript==='traditional' ? 'selected':''}>Traditional 繁體中文</option></select><p class="muted">Character display does not change saved words or progress. ${signedInUsername?'Changes save automatically.':'Guest preferences last for this visit.'}</p>
<h2 class="space">Quiz & flashcards</h2><label for="default-quiz-layout">Default quiz layout</label>${layoutSelect('default-quiz-layout')}<label for="default-review-layout">Default review layout</label>${layoutSelect('default-review-layout')}
<h2 class="space">Spaced review</h2><label for="schedule">Schedule by</label><select id="schedule" class="full"><option value="days" ${schedule === 'days' ? 'selected':''}>Calendar days</option><option value="sessions" ${schedule === 'sessions' ? 'selected':''}>Complete review sessions</option></select><label>Intervals, from Level 1 to Level 6</label><div class="intervals">${intervals.map((v, i) => `<input type="number" min="1" max="365" value="${v}" name="interval" aria-label="Level ${i + 1} interval">`).join('')}</div><p class="muted">Changing intervals preserves levels and recalculates future reviews. Session-mode completion requires a full pass through the current backlog.</p>${btn('Save review schedule', 'save-settings', 'primary')}
  
<h2 class="space">Account</h2>

${signedInUsername ? `
  <p>Signed in as <strong>${accountLabel()}</strong></p>
  <p class="muted">
    ${accountRecoveryEmail ? `Recovery email: ${esc(accountRecoveryEmail)}${accountRecoveryEmailVerified ? ' (verified)' : ' (unverified)'}` : 'No recovery email set.'}
  </p>
  <div class="toolbar">
    ${btn('Manage account', 'credentials', 'primary')}
    ${btn('Sign out', 'signout', 'primary')}
  </div>
` : `
  <div class="toolbar">
    ${btn('Sign in', 'auth-login')}
    ${btn('Create account', 'auth-signup')}
  </div>
  <p class="muted">
    Password recovery is not available yet.
  </p>
`}

</div>`;
}

function startQuiz(ids, review = false, practice = false, layout = 0, script = 'default') {
  if(!ids.length)return toast('Choose at least one matching word.');
  quiz = {ids:[...new Set(ids)], index:0, results:[], revealed:[], review, practice, layout, script, cohort:review ? Object.keys(state.review).map(Number):[]};
  close();
  render()
}

function cacheQuizEntries(entries) {
  return entries.map(entry=>{
    const id=String(entry.id);
    let index=dictionaryIdToIndex.get(id);
    if(index===undefined){
      index=words.length;
      dictionaryIdToIndex.set(id,index);
      words.push({id:index,dbId:id,ch:entry.simplified,tr:entry.traditional,py:entry.pinyin,
        en:entry.display_definition||(entry.definitions||[]).join('; '),originalEn:(entry.definitions||[]).join('; '),notes:entry.personal_notes||null,hsk:entry.hsk_level,ex:'',translation:''});
    }else{words[index].en=entry.display_definition||(entry.definitions||[]).join('; ');words[index].originalEn=(entry.definitions||[]).join('; ');words[index].notes=entry.personal_notes||null;}
    return index;
  });
}
function draftState(current) {
  return {ids:current.ids.map(id=>words[id].dbId),grades:current.results.map(result=>result.grade),
    index:current.index,layout:current.layout,script:current.script,revealed:current.revealed,source:current.source};
}
function quizFromDraft(draft) {
  const indices=cacheQuizEntries(draft.entries), data=draft.state;
  return {ids:indices,index:data.index,results:data.grades.map((grade,i)=>({id:indices[i],grade})),
    revealed:data.revealed,layout:data.layout,script:data.script,source:data.source,
    quizId:draft.quizId,version:draft.version,review:false};
}
async function writeQuizDraft(current) {
  const result=await saveQuizDraft(current.quizId ?? null,current.version ?? null,draftState(current));
  current.quizId=result.quizId;
  current.version=result.version;
}
async function beginRealQuiz(indices,source,layout,script) {
  if(!indices.length) return toast('No matching words are available.');
  const next={ids:indices,index:0,results:[],revealed:[],review:false,practice:false,
    layout,script,source};
  if(signedInUsername) {
    if(!quizDraftKnown) throw new Error('Could not verify the unfinished quiz. Refresh and try again.');
    await writeQuizDraft(next);
  }
  lastQuizGradeAt=0;
  quiz=next;paused=null;close();render();
}
function quizSource() {
  return {type:'folders',folderIds:[...document.querySelectorAll('[name=quizfolder]:checked')].map(x=>x.value)};
}
async function updateQuizCount() {
  const target=$('#quiz-available');
  if(!target) return;
  const source=quizSource(),ticket=++quizCountRequest;
  const start=$('[data-action="start-quiz"]');
  if(!(source.levels || source.folderIds).length){target.textContent='Select a folder to begin.';if(start)start.disabled=true;return;}
  if(start)start.disabled=true;
  target.textContent='Counting available words…';
  try {
    const result=await countQuiz(source);
    if(ticket===quizCountRequest && target.isConnected){target.textContent=`${result.available} unique words available.`;if(start)start.disabled=!result.available;}
  } catch(error) {
    if(ticket===quizCountRequest && target.isConnected){target.textContent=error.message;if(start)start.disabled=true;}
  }
}
async function prepareQuiz(options) {
  if(quizBusy) return;
  if(signedInUsername && !quizDraftKnown) return toast('Could not verify the unfinished quiz. Refresh and try again.');
  if(paused) {
    pendingQuizStart=options;
    return confirmBox('Replace unfinished quiz?','Your unfinished quiz will be discarded.','confirm-replace-quiz');
  }
  await runQuizStart(options);
}
async function runQuizStart(options) {
  if(quizBusy) return;
  quizBusy=true;
  try {
    let indices=options.indices;
    if(!indices) {
      const result=await generateQuiz(options.source,options.length);
      if(!result.entries.length) return toast('No matching words are available.');
      if(options.length!==null && result.entries.length<options.length)
        toast(`Only ${result.entries.length} unique words are available; using all of them.`);
      indices=cacheQuizEntries(result.entries);
    }
    if(paused) {
      await deleteQuizDraft(paused.quizId,paused.version);
      paused=null;
    }
    await beginRealQuiz(indices,options.source,options.layout,options.script);
  } finally { quizBusy=false; }
}

function applyPreferences(next) {
  preferences={...next};
}
function setPreference(key,value) {
  const epoch=preferenceEpoch;
  const revision=preferenceRevision[key]=(preferenceRevision[key]||0)+1;
  applyPreferences({...preferences,[key]:value});
  const label=$('.topright .muted');
  if(label)label.textContent=preferences.characterScript==='traditional'?'繁體中文':'简体中文';
  if(!signedInUsername)return;
  preferenceQueue=preferenceQueue.then(async()=>{
    if(epoch!==preferenceEpoch)return;
    try {
      await updatePreferences({[key]:value});
      if(epoch===preferenceEpoch)savedPreferences[key]=value;
      if(epoch===preferenceEpoch && preferenceRevision[key]===revision)toast('Preference saved.');
    } catch(error) {
      if(epoch!==preferenceEpoch)return;
      if(preferenceRevision[key]===revision) {
        applyPreferences({...preferences,[key]:savedPreferences[key]});
        render();
      }
      toast(error.message||'Could not save preference.');
    }
  });
}
function persistHistory() {
  if(!signedInUsername || !legacyHistoryAvailable)return;
  const epoch=preferenceEpoch;
  clearTimeout(historySaveTimer);
  historySaveTimer=setTimeout(()=>{
    if(epoch!==preferenceEpoch)return;
    saveAccountState({history:state.history}).catch(error=>toast(error.message||'Could not save search history.'));
  },250);
}
async function loadSavedWords() {
  if(!signedInUsername){savedEntries=[];state.saved=new Set();return;}
  const epoch=preferenceEpoch;
  savedLoading=true;savedError='';
  try {
    const entries=[];
    let result;
    do {
      result=await getSavedWords(100,entries.length);
      if(epoch!==preferenceEpoch)return;
      entries.push(...result.entries);
    } while(result.entries.length===100 && entries.length<result.total);
    savedEntries=entries;
    state.saved=new Set(savedEntries.map(entry=>String(entry.id)));
    for(const entry of savedEntries){
      let index=dictionaryIdToIndex.get(String(entry.id));
      if(index===undefined){
        index=words.length;
        dictionaryIdToIndex.set(String(entry.id),index);
        words.push({id:index,dbId:String(entry.id),ch:entry.simplified,tr:entry.traditional,
          py:entry.pinyin,en:entry.display_definition||(entry.definitions||[]).join('; '),originalEn:(entry.definitions||[]).join('; '),notes:entry.personal_notes||null,hsk:entry.hsk_level,ex:'',translation:''});
      }
    }
  } catch(error){if(epoch===preferenceEpoch)savedError=error.message || 'Could not load saved words.';}
  finally {if(epoch===preferenceEpoch){savedLoading=false;render();}}
}
async function loadFolders() {
  const epoch=preferenceEpoch;
  try {
    const folders=await listFolders();
    if(epoch!==preferenceEpoch)return;
    state.folders=folders.map(folder=>({id:folder.folderId,name:folder.name,wordCount:folder.word_count,words:[],system:!!folder.system}));
    for(const folder of state.folders){
      if(folder.id.startsWith('hsk:')||folder.id.startsWith('system:'))continue;
      const contents=await getFolderContents(folder.id);
      if(epoch!==preferenceEpoch)return;
      folder.words=contents.entries.map(entry=>dictionaryIdToIndex.get(String(entry.id))).filter(index=>index!==undefined);
    }
  } catch(error){if(epoch===preferenceEpoch)toast(error.message||'Could not load folders.');}
}
async function loadCompleteHskFolder(id){let entries=[],offset=0,hasMore=true,metadata={folderId:id,name:'',offset:0};while(hasMore){const page=await getFolderContents(id,{limit:500,offset});if(page.folderId)metadata.folderId=page.folderId;if(page.name)metadata.name=page.name;metadata.offset=Number(page.offset||0);const pageEntries=Array.isArray(page.entries)?page.entries:[];cacheQuizEntries(pageEntries);entries.push(...pageEntries);offset=metadata.offset+pageEntries.length;hasMore=!!page.hasMore;if(!pageEntries.length)break;}return {...metadata,entries,hasMore:false};}
async function loadSearchHistory(epoch=preferenceEpoch){if(!signedInUsername){state.history=[];return;}const ticket=++historyRequest;const entries=await getSearchHistory();if(ticket!==historyRequest||epoch!==preferenceEpoch||!signedInUsername)return;state.history=entries.filter(item=>item.entry_id&&item.simplified).map(item=>{let index=dictionaryIdToIndex.get(String(item.entry_id));if(index===undefined){index=words.length;dictionaryIdToIndex.set(String(item.entry_id),index);words.push({id:index,dbId:String(item.entry_id),ch:item.simplified,tr:item.traditional,py:item.pinyin,en:item.custom_definition||(item.definitions||[]).join('; '),originalEn:(item.definitions||[]).join('; '),notes:item.notes||null,hsk:null});}else{words[index].en=item.custom_definition||words[index].en;words[index].notes=item.notes||null;}return {id:index,origin:item.search_mode==='Scan'?'Scan':item.search_mode==='English'?'English':item.search_mode==='Pinyin'?'Pinyin':'Chinese',historyId:item.history_id,query:item.query};});}
async function applyAccountSession(session) {
  const guestSave=pendingGuestResultSave;
  const epoch=++preferenceEpoch;
  signedInUsername=session.username;
  preferenceError='';
  accountRecoveryEmail=session.recoveryEmail || '';
  accountRecoveryEmailVerified=!!session.recoveryEmailVerified;
  paused=null;
  quiz=guestSave?.quiz || (quiz?.done?quiz:null);
  pendingSave=null;
  state=freshState();
  reviewDashboard=null;
  savedEntries=[];
  try {
    const restored=await getPreferences();
    if(epoch!==preferenceEpoch)return;
    applyPreferences(restored);
    savedPreferences={...preferences};
  } catch (error) {
    if(epoch!==preferenceEpoch)return;
    applyPreferences(defaultPreferences());
    savedPreferences={...preferences};
    preferenceError=error.message || 'Could not restore preferences.';
    render();
    return;
  }
  try {
    const legacy=await getAccountState();
      if(epoch!==preferenceEpoch)return;
      legacyHistoryAvailable=false;
      state.history=[];
  } catch(error) {
    if(epoch!==preferenceEpoch)return;
    toast(error.message||'Could not restore search history.');
  }
  await loadSavedWords();
  if(epoch!==preferenceEpoch)return;
  await loadFolders();
  if(epoch!==preferenceEpoch)return;
  try{await loadSearchHistory(epoch);}catch(error){if(epoch===preferenceEpoch)toast(error.message||'Could not restore search history.');}
  try{await refreshReviewState();}catch(error){toast(error.message||'Could not load spaced review.');}
  if(epoch!==preferenceEpoch)return;
  quizDraftKnown=false;
  try {
    const draft=await getQuizDraft();
    if(epoch!==preferenceEpoch)return;
    paused=draft ? quizFromDraft(draft) : null;
    quizDraftKnown=true;
  } catch(error) { toast(error.message || 'Could not restore the unfinished quiz.'); }
  close();
  if(guestSave){page='quiz';pendingGuestResultSave=null;await showResultSaveModal(guestSave.kind);}
  render();
}
async function refreshReviewState(){
  if(!signedInUsername)return;
  const epoch=preferenceEpoch, dashboard=await getReviewDashboard();
  if(epoch!==preferenceEpoch)return;
  reviewDashboard=dashboard;schedule=reviewDashboard.mode;intervals=reviewDashboard.intervals;sessionNumber=reviewDashboard.completedSessions;
  state.review={};state.completed=[];
  for(const entry of [...(reviewDashboard.activeCards||[]),...(reviewDashboard.completedCards||[])]){
    const id=String(entry.id);let index=dictionaryIdToIndex.get(id);
    if(index===undefined){index=words.length;dictionaryIdToIndex.set(id,index);words.push({id:index,dbId:id,ch:entry.simplified,tr:entry.traditional,py:entry.pinyin,en:entry.display_definition||(entry.definitions||[]).join('; '),originalEn:(entry.definitions||[]).join('; '),notes:entry.personal_notes||null,hsk:entry.hsk_level,ex:'',translation:''});}
    if(entry.completed_at)state.completed.push(index);else state.review[index]={level:Number(entry.level)-1,due:entry.due_date||entry.due_session||0,version:entry.version,dbId:id};
  }
}
function auth(type) {
  modal(
    accountForm(type) +
    `<div class="toolbar">
      ${btn(
        type === 'login' ? 'Create account' : 'Sign in',
        type === 'login' ? 'auth-signup' : 'auth-login',
        'ghost small'
      )}
    </div>`
  );

  const checkPasswords=()=>{
    if(type!=='signup')return true;
    const confirmation=$('#confirm-password'), error=$('#confirm-password-error');
    const mismatch=confirmation.value!==$('#account-password').value;
    error.hidden=!mismatch;
    confirmation.setAttribute('aria-invalid',String(mismatch));
    return !mismatch;
  };
  if(type==='signup'){
    $('#confirm-password').oninput=checkPasswords;
    $('#account-password').oninput=()=>{if($('#confirm-password').value)checkPasswords();};
  }
  $('#auth-form').onsubmit = async e => {
    e.preventDefault();

    const form = e.currentTarget;
    const submit = form.querySelector('[type="submit"]');
    const errorBox = $('#auth-error');

    const username = $('#account-username').value.trim();
    const password = $('#account-password').value;
    const recoveryEmail = $('#recovery-email')?.value || '';

    if(submit.disabled || !checkPasswords())return;
    submit.disabled = true;
    errorBox.hidden = true;

    try {
      if (type === 'signup') {
        const session = await registerAccount(username, password, recoveryEmail);
        await applyAccountSession(session);
        toast('Account created and signed in.');

      } else {
        const session = await loginAccount(username, password);
        await applyAccountSession(session);
        toast('Signed in successfully.');
      }

    } catch (err) {
      errorBox.textContent = err.message || 'Authentication failed.';
      errorBox.hidden = false;

    } finally {
      if (submit.isConnected) submit.disabled = false;
    }
  };
}

function bindInputs() {
  if($('#script'))$('#script').onchange=e=>setPreference('characterScript',e.target.value);
  if($('#default-quiz-layout'))$('#default-quiz-layout').onchange=e=>setPreference('defaultQuizLayout',Number(e.target.value));
  if($('#default-review-layout'))$('#default-review-layout').onchange=e=>setPreference('defaultReviewLayout',Number(e.target.value));
  if($('#search'))$('#search').oninput = e => {
    query = e.target.value;
    scheduleDictionarySearch();
    $('#results-title').textContent = query ? 'Search results':'Dictionary'
  };
  if($('#mode'))$('#mode').onchange = e => {
    mode = e.target.value;
    scheduleDictionarySearch()
  };
  if($('#quiz-source'))$('#quiz-source').onchange = e => {
    $('#source-options').innerHTML = e.target.value === 'folders' ? `<label>Choose one or more folders</label>${state.folders.map(f => `<label class="check"><input type="checkbox" name="quizfolder" value="${f.id}">${esc(f.name)}</label>`).join('')}`:`<label>HSK levels</label><div class="chips">${[1, 2, 3, 4, 5, 6].map(n => `<label class="check"><input type="checkbox" name="hsk" value="${n}" checked>${n}</label>`).join('')}</div>`;
    updateQuizCount();
  };
  document.querySelectorAll('[name=quizfolder]').forEach(input=>input.onchange=updateQuizCount);
  if($('#source-options')) {
    $('#source-options').onchange=updateQuizCount;
    updateQuizCount();
  }
  if($('#quiz-length'))$('#quiz-length').onchange = e => $('#custom-length').hidden = e.target.value !== 'Custom';
  if($('#scan-text'))$('#scan-text').oninput = e => scanText = e.target.value;
  ['upload', 'camera'].forEach(id => {
    if($('#' + id))$('#' + id).onchange = e => {
      const f = e.target.files[0];
      if(!f)return;
      if(!f.type.startsWith('image/'))return toast('Please choose an image.');
      if(imageURL)URL.revokeObjectURL(imageURL);
      imageURL = URL.createObjectURL(f);
      render();
      toast('Image ready. OCR is not connected yet.')
    }
  });
  if($('#history-search'))$('#history-search').oninput = e => {
    historyQuery = e.target.value;
    $('#history-list').innerHTML = historyList()
  };
  if($('#history-origin'))$('#history-origin').onchange = e => {
    historyOrigin = e.target.value;
    $('#history-list').innerHTML = historyList()
  }
}
function askName(title, action, value = '') {
  modal(`<h2>${title}</h2><label for="folder-name">Folder name</label><input id="folder-name" maxlength="70" class="full" value="${esc(value)}"><div class="toolbar">${btn('Save', action, 'primary')}${btn('Cancel', 'close')}</div>`)
}
function confirmBox(title, text, action) {
  modal(`<h2>${title}</h2><p class="muted">${text}</p><div class="toolbar">${btn('Confirm', action, 'primary')}${btn('Cancel', 'close')}</div>`)
}
async function showResultSaveModal(kind) {
  const epoch=preferenceEpoch;
  const ids=[...new Set(quiz.results.filter(r=>kind==='all'||r.grade==='Wrong').map(r=>words[r.id]?.dbId).filter(Boolean))];
  if(!ids.length)return toast('No missed words to save.');
  storeResultIds=ids;
  modal('<h2>Save Quiz Words</h2><p class="muted">Loading folders…</p>');
  const loadingDialog=$('#modal .modal');
  let folders;
  try { folders=await listFolders(); }
  catch(error) {
    if(epoch!==preferenceEpoch || !loadingDialog.isConnected)return;
    modal(`<h2>Save Quiz Words</h2><p class="danger" role="alert">${esc(error.message||'Could not load folders.')}</p>${btn('Close','close')}`);
    return;
  }
  folders=folders.filter(folder=>!folder.system&&!String(folder.folderId).startsWith('system:')&&!String(folder.folderId).startsWith('hsk:'));
  if(epoch!==preferenceEpoch || !loadingDialog.isConnected)return;
  folders.sort((a,b)=>a.name.localeCompare(b.name));
  modal(`<h2>Save Quiz Words</h2><p class="muted">Save ${ids.length} ${ids.length===1?'word':'words'} to a folder.</p>
    <label for="result-folder">Folder</label><select id="result-folder" class="full">
    ${folders.length?'<option value="">Select a folder</option>':''}
    ${folders.map(f=>`<option value="${esc(f.folderId)}">${esc(f.name)}</option>`).join('')}
    <option value="new" ${folders.length?'':'selected'}>+ Create New Folder</option></select>
    <div id="result-new-folder" ${folders.length?'hidden':''}><label for="result-folder-name">New folder name</label>
    <input id="result-folder-name" class="full" maxlength="80"></div>
    <p id="result-save-error" class="danger" role="alert" hidden></p>
    <div class="toolbar">${btn('Cancel','close')}<button class="primary" data-action="commit-results" disabled>Save Words</button></div>`);
  const validate=()=>{
    const select=$('#result-folder'), name=$('#result-folder-name').value.trim(), creating=select.value==='new';
    $('#result-new-folder').hidden=!creating;
    const duplicate=creating && folders.some(f=>f.name.toLowerCase()===name.toLowerCase());
    const error=$('#result-save-error');
    error.hidden=!duplicate;
    error.textContent=duplicate?'A folder with that name already exists.':'';
    $('[data-action="commit-results"]').disabled=resultSaveBusy || !select.value || (creating && (!name || name.length>80 || duplicate));
  };
  $('#result-folder').onchange=validate;
  $('#result-folder-name').oninput=validate;
  validate();
}
function clearAccountData() {
  preferenceEpoch++;
  preferenceError='';
  clearTimeout(historySaveTimer);
  legacyHistoryAvailable=false;
  historyRequest++;annotationCache.clear();currentAnnotation=null;
  applyPreferences(defaultPreferences());
  savedPreferences=defaultPreferences();
  preferenceRevision={};
  signedInUsername=null;
  accountRecoveryEmail='';
  accountRecoveryEmailVerified=false;
  state=freshState();
  savedEntries=[];savedLoading=false;savedError='';
  folder='overview';folderContents=[];selectedFolders.clear();selecting=false;
  reviewDashboard=null;pendingReviewSettings=null;
  schedule='days';intervals=[1,2,3,5,7,10];sessionNumber=0;activeLayout=0;
  paused=null;quiz=null;pendingQuizStart=null;quizDraftKnown=false;pendingSave=null;
  pendingGuestResultSave=null;storeResultIds=[];detailStack=[];
}
window.addEventListener('kan:session-expired',()=>{
  if(!signedInUsername)return;
  clearAccountData();
  close();
  render();
});
async function action(a) {
  const separator=a.indexOf(':'),key=separator<0?a:a.slice(0,separator),v=separator<0?'':a.slice(separator+1);
  switch(key) {
    case 'signout':
      try { await logoutAccount(); } catch (error) { return toast(error.message || 'Sign-out failed. Please try again.'); }
      clearAccountData();
      close();
      render();
      toast('Signed out.');
      break;
    case'menu':
      $('.sidebar').classList.toggle('open');
      break;
    case'close':
      if(resultSaveBusy)return;
      pendingGuestResultSave=null;
      close();
      break;
    case'account':
      page = 'settings';
      render();
      break;
    case'retry-preferences':
      await applyAccountSession({username:signedInUsername,recoveryEmail:accountRecoveryEmail,recoveryEmailVerified:accountRecoveryEmailVerified});
      break;
    case'auth-login':
      auth('login');
      break;
    case'auth-signup':
      auth('signup');
      break;
    case 'auth-recovery':
      toast('Password recovery is not available yet.');
      break;
    case'detail-back':
      detailStack.pop();
      {
        let prev = detailStack.pop();
        openWord(prev.id, prev.origin, true)
      }
      break;
    case'edit-annotation':
      if(!signedInUsername)return guestGate();
      try{const w=words[+v],rows=await getAnnotations([w.dbId]);currentAnnotation=rows[0]||null;annotationEditor(+v);}catch(error){toast(error.message||'Could not load annotations.');}break;
    case'save-annotation':
      if(annotationBusy)return;annotationBusy=true;$('#modal [data-action^="save-annotation:"]')?.setAttribute('disabled','');
      try{const w=words[+v];currentAnnotation=await saveAnnotation(w.dbId,$('#my-definition')?.value,$('#my-notes')?.value);updatePersonalization(w.dbId,currentAnnotation);w.notes=currentAnnotation.notes||null;if(currentAnnotation.custom_definition){w.originalEn=w.originalEn||w.en;w.en=currentAnnotation.custom_definition;}else if(w.originalEn)w.en=w.originalEn;close();openWord(+v,detailStack.at(-1)?.origin||'Chinese',true);toast('Personal definition and notes saved.');}catch(error){toast(error.message||'Could not save annotation.');}finally{annotationBusy=false;}break;
    case'restore-annotation':
      if(annotationBusy)return;annotationBusy=true;$('#modal [data-action^="restore-annotation:"]')?.setAttribute('disabled','');
      try{const w=words[+v],key=String(w.dbId);currentAnnotation=await restoreDefinition(key);updatePersonalization(key,currentAnnotation);const source=[...savedEntries,...folderContents,...(reviewDashboard?.activeCards||[]),...(reviewDashboard?.completedCards||[])].find(entry=>String(entry.id)===key);w.originalEn=w.originalEn||(source?.original_definitions||source?.definitions||[]).join('; ');w.notes=currentAnnotation.notes||null;if(w.originalEn)w.en=w.originalEn;close();openWord(+v,detailStack.at(-1)?.origin||'Chinese',true);toast('Original definition restored.');}catch(error){toast(error.message||'Could not restore definition.');}finally{annotationBusy=false;}break;
    case'delete-annotation-notes':
      try{const w=words[+v];currentAnnotation=await saveAnnotation(w.dbId,currentAnnotation?.custom_definition,null);updatePersonalization(w.dbId,currentAnnotation);w.notes=null;close();openWord(+v,detailStack.at(-1)?.origin||'Chinese',true);toast('Personal notes deleted.');}catch(error){toast(error.message||'Could not delete notes.');}break;
    case'save-panel':
      await savePanel(+v);
      break;
    case'save-word':
      {
        let id = + v;
        const dbId=words[id]?.dbId;
        if(!dbId)return toast('This word is not linked to a dictionary entry.');
        try{
      await addSavedWord(dbId);
          state.saved.add(String(dbId));
          let chosen=[...document.querySelectorAll('[name=savefolder]:checked')].map(x=>x.value);
          const name=$('#newfolder')?.value.trim();
          if(name){
            const created=await createFolder(name);
            chosen=[...new Set([...chosen,String(created.folderId)])];
          }
          await updateFolderMemberships(dbId,chosen);
          await loadSavedWords();
          await loadFolders();
        }catch(error){return toast(error.message||'Could not save word.');}
        close();
        render();
        toast('Saved word updated.');
        break
      }
    case'unsave-confirm':
      modal(`<h2>Unsave this word?</h2><p class="muted">It will be removed permanently from your saved vocabulary${state.review[v]?' and any review progress':''}.</p><div class="toolbar">${btn('Cancel','close')}${btn('Unsave','unsave:'+v,'danger')}</div>`);
      break;
    case'unsave':
      try{
        await removeSavedWord(v);
        state.saved.delete(String(v));
        savedEntries=savedEntries.filter(entry=>String(entry.id)!==String(v));
        close();render();toast('Word removed from saved vocabulary.');
      }catch(error){toast(error.message||'Could not unsave word.');}
      break;
    case'remove-from-folder':
      try{
        await removeFolderMembership(folder,v);
        await loadFolders();
        const contents=await getFolderContents(folder);
        folderContents=contents.entries;
        render();
        toast('Removed from folder. The word remains saved.');
      }catch(error){toast(error.message||'Could not remove word from folder.');}
      break;
    case'remove-word':
      action('unsave-confirm:'+String(words[+v]?.dbId || v));
      break;
    case'folder':
      {
        let id=v;
        if(selecting && state.folders.some(f=>f.id===id)) {
          selectedFolders.has(id) ? selectedFolders.delete(id):selectedFolders.add(id)
        }else {
          folder=id;
          folderContents=[];folderContentsError='';folderContentsLoading=false;folderContentsHasMore=false;folderContentsOffset=0;folderContentsName='';
          if(state.folders.some(f=>f.id===id)){
            if(id!=='system:all'){folderContentsLoading=true;render();}
            try{if(id==='system:all'){folderContents=savedEntries;folderContentsHasMore=false;folderContentsOffset=savedEntries.length;folderContentsName=state.folders.find(item=>item.id===id)?.name||'All Saved Words';}else{const contents=id.startsWith('hsk:')?await loadCompleteHskFolder(id):await getFolderContents(id);if(contents.folderId)folder=contents.folderId;folderContentsName=contents.name||state.folders.find(item=>item.id===folder)?.name||'';folderContents=Array.isArray(contents.entries)?contents.entries:[];cacheQuizEntries(folderContents);folderContentsHasMore=!!contents.hasMore;folderContentsOffset=Number(contents.offset||0)+folderContents.length;}}catch(error){folderContentsError=error.message||'Could not load folder.'}finally{folderContentsLoading=false;}
          }
        }
        render();
        break
      }
    case'load-folder-more':
      folderContentsLoading=true;folderContentsError='';render();try{const result=await getFolderContents(folder,{limit:500,offset:folderContentsOffset});const entries=Array.isArray(result.entries)?result.entries:[];if(result.folderId)folder=result.folderId;folderContentsName=result.name||folderContentsName;cacheQuizEntries(entries);folderContents.push(...entries);folderContentsOffset=Number(result.offset||folderContentsOffset)+entries.length;folderContentsHasMore=!!result.hasMore;}catch(error){folderContentsError=error.message||'Could not load more words.';}finally{folderContentsLoading=false;render();}break;
    case'retry-folder':
      await action('folder:'+folder);break;
    case'select-one-folder':
      selectedFolders.has(v)?selectedFolders.delete(v):selectedFolders.add(v);render();break;
    case'folder-review':
      if(!signedInUsername)return guestGate();
      if(reviewActionBusy)return;
      pendingReviewSource=[v];
      try{const summary=await previewReviewSources(pendingReviewSource);const name=state.folders.find(item=>item.id===v)?.name||'folder';modal(`<h2>Add ${esc(name)} to Spaced Review?</h2><p>${summary.total} vocabulary words</p><p class="muted">${summary.new} new · ${summary.active} already active · ${summary.completed} completed</p><label class="check"><input id="restart-completed" type="checkbox"> Restart completed words at Level 1</label><div class="toolbar">${btn('Cancel','close')}${btn(`Add ${summary.new} Words`,'confirm-source-review','primary')}</div>`);}catch(error){toast(error.message||'Could not preview enrollment.');}break;
    case'clear-quiz-sources':
      document.querySelectorAll('[name=quizfolder]').forEach(input=>input.checked=false);updateQuizCount();break;
    case'confirm-source-review':
      if(reviewActionBusy||!pendingReviewSource?.length)return;reviewActionBusy=true;
      try{const result=await enrollReviewSources(pendingReviewSource,$('#restart-completed')?.checked===true);await refreshReviewState();close();render();toast(`${result.added} words added. ${result.active} were already active. ${result.completed} completed words were left unchanged.`);}catch(error){toast(error.message||'Could not enroll words.');}finally{reviewActionBusy=false;pendingReviewSource=null;}break;
    case'review-results':
      if(!signedInUsername)return guestGate();
      {const ids=[...new Set((v==='all'?quiz.ids:quiz.results.filter(result=>result.grade==='Wrong').map(result=>result.id)).map(index=>words[index]?.dbId).filter(Boolean))];if(!ids.length)return toast('There are no missed words to add.');const active=new Set((reviewDashboard?.activeCards||[]).map(card=>String(card.id))),completed=new Set((reviewDashboard?.completedCards||[]).map(card=>String(card.id))),newCount=ids.filter(id=>!active.has(String(id))&&!completed.has(String(id))).length,activeCount=ids.filter(id=>active.has(String(id))).length,completedCount=ids.filter(id=>completed.has(String(id))).length;pendingReviewSource=ids;modal(`<h2>Add to Spaced Review</h2><p>${ids.length} words selected</p><p class="muted">${newCount} new · ${activeCount} already active · ${completedCount} previously completed</p><label class="check"><input id="restart-completed" type="checkbox"> Restart completed words at Level 1</label><div class="toolbar">${btn('Cancel','close')}${btn('Add Words','confirm-quiz-review','primary')}</div>`);}
      break;
    case'confirm-quiz-review':
      if(reviewActionBusy||!pendingReviewSource?.length)return;reviewActionBusy=true;try{const result=await enrollReviewWords(pendingReviewSource,$('#restart-completed')?.checked===true);await refreshReviewState();close();render();toast(`${result.added} words added. ${result.active||0} were already active. ${result.completed||0} completed words were left unchanged.`);}catch(error){toast(error.message||'Could not add quiz words.');}finally{reviewActionBusy=false;pendingReviewSource=null;}break;
    case'select-folders':
      selecting = !selecting;
      selectedFolders.clear();
      render();
      break;
    case'new-folder':
      askName('New folder', 'create-folder');
      break;
    case'create-folder':
    case'rename-commit':
      {
        let name = $('#folder-name').value.trim();
        if(!name)return toast('Enter a folder name.');
        try{
          if(key==='create-folder')await createFolder(name);else await renameFolder(folder,name);
          await loadFolders();close();render();
        }catch(error){toast(error.message||'Could not update folder.');}
        break
      }
    case'rename-folder':
      askName('Rename folder', 'rename-commit', state.folders.find(f => f.id === folder).name);
      break;
    case'delete-folder':
      selectedFolders = new Set([folder]);
    case'bulk-delete':
      if(!selectedFolders.size)return toast('Select a folder first.');
      confirmBox('Delete selected folders?', 'The words stay saved. Words with no other folder move to Unorganized.', 'confirm-folders');
      break;
    case'confirm-folders':
      try{
        await deleteFolders([...selectedFolders]);
        selectedFolders.clear();folder='overview';folderContents=[];await loadFolders();close();render();
      }catch(error){toast(error.message||'Could not delete folders.');}
      break;
    case'bulk-review':
    case'bulk-quiz':
    case'folder-quiz':
      {
        let fs = key === 'folder-quiz' ? [folder]:[...selectedFolders];
        if(key === 'bulk-review') {
          if(!fs.length)return toast('Choose a folder first.');
          await enrollReviewFolders(fs);await refreshReviewState();
          render();
          toast('Words added. Existing review levels were preserved.')
        }else{
          if(!fs.length)return toast('Choose at least one folder.');
          page = 'quiz';
          await prepareQuiz({source:{type:'folders',folderIds:fs},length:null,layout:preferences.defaultQuizLayout,script:'default'});
        }
        break
      }
    case'add-backlog':
      modal(`<h2>Add to review</h2><label>Saved words</label>${savedEntries.map(entry=>{const ix=dictionaryIdToIndex.get(String(entry.id));return `<label class="check"><input name="backlog-word" value="${ix}" type="checkbox" ${state.review[ix]?'disabled':''}>${esc(displayChinese(entry))} - ${esc((entry.definitions||[]).join('; '))} ${state.review[ix]?'(already active)':''}</label>`}).join('')}<label>Or whole folders</label>${state.folders.map(f => `<label class="check"><input name="backlog-folder" value="${f.id}" type="checkbox">${esc(f.name)}</label>`).join('')}${btn('Add selected', 'commit-backlog', 'primary full space')}`);
      break;
    case'commit-backlog':
      {
        let ids = [...document.querySelectorAll('[name=backlog-word]:checked')].map(x => words[+x.value]?.dbId).filter(Boolean), fs = [...document.querySelectorAll('[name=backlog-folder]:checked')].map(x => x.value);
        if(ids.length)await enrollReviewWords(ids);if(fs.length)await enrollReviewFolders(fs);await refreshReviewState();
        close();
        render();
        toast('Review backlog updated.');
        break
      }
    case'manage-backlog':
      {const ids=Object.keys(state.review);modal(`<h2>All backlog · ${ids.length}</h2>${ids.map(id=>{const w=words[id];return `<div class="row spread backlog-row"><span class="backlog-word"><strong>${esc(ch(w))}</strong><small class="muted">${esc(w?.en||'')}</small></span><span class="backlog-actions">${btn('Edit notes','edit-annotation:'+id,'small')}${btn('Remove','remove-backlog:'+id,'small danger')}</span></div>`}).join('')||'<p class="muted">No words in the backlog.</p>'}`);}
      break;
    case'enroll-word':
      try{await enrollReviewWords([words[+v].dbId]);await refreshReviewState();close();render();toast('Added to spaced review.');}catch(error){toast(error.message||'Could not add word to spaced review.');}break;
    case'remove-backlog':
      await removeReviewWord(state.review[v]?.dbId||words[+v]?.dbId);await refreshReviewState();
      render();
      action('manage-backlog');
      break;
    case'completed':
      modal(`<h2>Completed backlog</h2>${state.completed.map(id => `<div class="row">${row(words[id])}${btn('Re-add', 'readd:' + id, 'small')}</div>`).join('') || '<p class="muted">No completed words yet.</p>'}`);
      break;
    case'readd':
      await enrollReviewWords([words[+v].dbId],true);await refreshReviewState();
      close();
      render();
      break;
    case'start-review':
      if(!signedInUsername)return guestGate();
      activeLayout = + ($('#review-layout')?.value ?? preferences.defaultReviewLayout);
      if(!dueIds().length) {
        if(!Object.keys(state.review).length)return toast('Add some words to your backlog first.');
        confirmBox('No words due', 'Use Quiz for practice, or continue without changing review levels.', 'early-review');
        break
      }
      {
        let count = + ($('#review-count')?.value || dueIds().length);
        if(!Number.isInteger(count) || count < 1)return toast('Choose at least one word.');
        const dueEntries=await getDueReviewCards(Math.min(count,500));
        if(!dueEntries.length){confirmBox('No words due','Use Quiz for extra practice. Practice cards never change review scheduling.','early-review');break;}
        const ids=cacheQuizEntries(dueEntries).slice(0,count);
        page = 'review';
        startQuiz(ids, true, false, activeLayout)
      }
      break;
    case'early-review':
      {const ids=cacheQuizEntries((reviewDashboard?.activeCards||[]).slice(0,100));startQuiz(ids,true,true,activeLayout);}
      break;
    case'advance-empty-review':
      try{await advanceEmptyReviewSession();await refreshReviewState();render();}catch(error){toast(error.message||'Could not advance empty pass.');}
      break;
    case'start-quiz':
      {
        const source=quizSource();
        if(!(source.levels || source.folderIds).length)return toast('Select at least one source.');
        const choice=$('#quiz-length').value;
        const n=choice==='All'?null:choice==='Custom'?Number($('#custom-length').value):Number(choice);
        if(n!==null && (!Number.isSafeInteger(n) || n<1))return toast('Enter a positive whole number.');
        await prepareQuiz({source,length:n,layout:Number($('#quiz-layout').value),script:$('#quiz-script').value});
        break
      }
    case'confirm-replace-quiz':
      if(pendingQuizStart) {const next=pendingQuizStart;pendingQuizStart=null;await runQuizStart(next);}
      break;
    case'discard-quiz':
      confirmBox('Discard unfinished quiz?','Your quiz progress will be permanently removed.','confirm-discard-quiz');
      break;
    case'confirm-discard-quiz':
      if(quizBusy || !paused)return;
      quizBusy=true;
      try {await deleteQuizDraft(paused.quizId,paused.version);paused=null;close();render();}
      finally {quizBusy=false;}
      break;
    case'reveal':
      if(quizBusy || !quiz || quiz.done || !layouts[quiz.layout][2].includes(v) || quiz.revealed.includes(v))return;
      quizBusy=true;
      try {
        const next={...quiz,revealed:[...quiz.revealed,v]};
        if(signedInUsername && !quiz.review) await writeQuizDraft(next);
        quiz=next;render();
      } finally {quizBusy=false;}
      break;
    case'grade':
      {
        if(quizBusy || !quiz || quiz.done || !['Wrong','Right','Easy'].includes(v))return;
        if(!quiz.review && Date.now()-lastQuizGradeAt<350)return;
        if(!quiz.review)lastQuizGradeAt=Date.now();
        quizBusy=true;
        try {
        if(!quiz.review) {
          const next={...quiz,index:quiz.index+1,revealed:[],
            results:[...quiz.results,{id:quiz.ids[quiz.index],grade:v}]};
          if(next.index===next.ids.length) {
            if(signedInUsername) await deleteQuizDraft(quiz.quizId,quiz.version);
            next.done=true;
          } else if(signedInUsername) await writeQuizDraft(next);
          quiz=next;
          render();
          break;
        }
        let id = quiz.ids[quiz.index];
        if(quiz.review&&!quiz.practice){const review=state.review[id];try{await gradeReviewWord(words[id].dbId,v.toLowerCase(),review.version);await refreshReviewState();}catch(error){toast(`${error.message||'Could not save grade.'} Retry the grade to continue.`);break;}}
        quiz.results.push({id, grade:v});
        quiz.index++;
        quiz.revealed = [];
        if(quiz.index === quiz.ids.length) {
          quiz.done = true;
        }
        render();
        } finally {quizBusy=false;}
        break
      }
    case'exit-quiz':
      if(signedInUsername && !quiz.review)paused = quiz;
      quiz = null;
      render();
      break;
    case'resume':
      quiz = paused;
      paused = null;
      render();
      break;
    case'again':
      if(quiz.review) { startQuiz(quiz.ids,true,true,quiz.layout,quiz.script); break; }
      {
        const shuffled=[...quiz.ids];
        for(let i=shuffled.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];}
        await prepareQuiz({indices:shuffled,source:quiz.source,layout:quiz.layout,script:quiz.script});
      }
      break;
    case'missed':
      {
        let ids = quiz.results.filter(x => x.grade === 'Wrong').map(x => x.id);
        if(!ids.length)return toast('No missed words.');
        if(quiz.review) {startQuiz(ids,true,true,quiz.layout,quiz.script);break;}
        for(let i=ids.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[ids[i],ids[j]]=[ids[j],ids[i]];}
        await prepareQuiz({indices:ids,source:quiz.source,layout:quiz.layout,script:quiz.script});
        break
      }
    case'done':
      pendingGuestResultSave=null;
      quiz = null;
      render();
      break;
    case'save-results':
      if(!signedInUsername){pendingGuestResultSave={quiz,kind:v};return guestGate();}
      await showResultSaveModal(v);
      break;
    case'commit-results':
      {
        if(resultSaveBusy)return;
        const selection=$('#result-folder').value;
        const name=$('#result-folder-name').value.trim();
        if(!selection || (selection==='new' && (!name || name.length>80)))return;
        const submit=$('[data-action="commit-results"]');
        resultSaveBusy=true;submit.disabled=true;submit.textContent='Saving…';
        try{
          const result=await saveQuizFolder(selection==='new'?{name}:{folderId:selection},storeResultIds);
          await loadSavedWords();await loadFolders();close();render();
          toast(`${result.added} ${result.added===1?'word':'words'} added to ${result.name}.${result.alreadyPresent?` ${result.alreadyPresent} already in this folder.`:''}`);
        }catch(error){
          const message=$('#result-save-error');
          if(message){message.textContent=error.message||'Could not save quiz words.';message.hidden=false;}
          else toast(error.message||'Could not save quiz words.');
        }finally{
          resultSaveBusy=false;
          if(submit.isConnected){submit.disabled=false;submit.textContent='Save Words';}
        }
        break
      }
    case'upload':
    case'camera':
      $('#' + key).click();
      break;
    case'sample-scan':
      scanText = '今天我们一起去学校。我们喜欢学习中文。';
      render();
      break;
    case'segment':
      scanText = $('#scan-text').value;
      $('#scan-result').innerHTML = `<div class="card">${tokens(scanText, 'Scan')}</div>`;
      break;
    case'clear-scan':
      scanText = '';
      if(imageURL)URL.revokeObjectURL(imageURL);
      imageURL = '';
      render();
      break;
    case'delete-history':
      try{await deleteSearchHistoryItem(v);state.history=state.history.filter(x=>x.historyId!==v);}catch(error){toast(error.message||'Could not remove history item.');}
      render();
      break;
    case'clear-history':
      confirmBox('Clear your history?', 'Your saved words and review progress will remain.', 'confirm-history');
      break;
    case'confirm-history':
      historyRequest++;try{await clearSearchHistory();state.history=[];}catch(error){toast(error.message||'Could not clear search history.');}
      close();
      render();
      break;
    case'save-settings':
      {
        if(!signedInUsername)return guestGate();
        let values = [...document.querySelectorAll('[name=interval]')].map(x => + x.value);
        if(values.some(x => !Number.isInteger(x) || x < 1 || x > 365))return toast('Use whole-number intervals between 1 and 365.');
        pendingReviewSettings={values,mode:$('#schedule').value};
        confirmBox('Apply review schedule changes?','Future active card due dates will be recalculated from their last review anchors. Existing levels and completed cards stay unchanged.','confirm-review-settings');
        break
      }
    case'confirm-review-settings':
      if(!pendingReviewSettings)return;
      try{await saveReviewSettings(pendingReviewSettings.mode,pendingReviewSettings.values);pendingReviewSettings=null;await refreshReviewState();close();render();toast('Review settings updated.');}catch(error){toast(error.message||'Could not update review settings.');}
      break;
    case'credentials':
      modal(`<h2>Manage account</h2>
        <label for="settings-username">Username</label><input id="settings-username" class="full" minlength="3" maxlength="30" pattern="[A-Za-z0-9_]{3,30}" value="${esc(signedInUsername || '')}">
        <label for="settings-email">Recovery email</label><input id="settings-email" class="full" type="email" value="${esc(accountRecoveryEmail)}" placeholder="Leave blank to remove">
        ${btn('Save profile', 'credential-profile', 'primary full space')}
        <hr>
        <label for="current-password">Current password</label>${passwordInput('current-password','current-password','maxlength="128"')}
        <label for="new-password">New password</label>${passwordInput('new-password','new-password','minlength="8" maxlength="128"')}
        <label for="confirm-new-password">Confirm new password</label>${passwordInput('confirm-new-password','new-password','maxlength="128" aria-describedby="new-password-error"')}
        <p id="new-password-error" class="danger" role="alert" hidden></p>
        ${btn('Change password', 'credential-password', 'primary full space')}
        <h3 class="space">Delete account</h3><p class="muted">Permanently remove your account and study data.</p>
        ${btn('Delete account', 'delete-account', 'danger ghost full')}`);
      $('#confirm-new-password').oninput=()=>{$('#new-password-error').hidden=true;};
      break;
    case'credential-profile':
      $('[data-action="credential-profile"]').disabled=true;
      try {
        const result=await updateAccountProfile($('#settings-username').value,$('#settings-email').value);
        signedInUsername=result.username;
        accountRecoveryEmail=result.recoveryEmail || '';
        accountRecoveryEmailVerified=!!result.recoveryEmailVerified;
        close();
        render();
        toast('Account profile updated.');
      } catch(error) { toast(error.message || 'Could not update account.'); }
      finally {if($('[data-action="credential-profile"]'))$('[data-action="credential-profile"]').disabled=false;}
      break;
    case'credential-password':
      if($('#new-password').value!==$('#confirm-new-password').value){
        $('#new-password-error').textContent='Passwords do not match.';
        $('#new-password-error').hidden=false;
        break;
      }
      $('[data-action="credential-password"]').disabled=true;
      try {
        await updateAccountPassword($('#current-password').value,$('#new-password').value);
        close();
        toast('Password changed. Other sessions were revoked.');
      } catch(error) { const message=$('#new-password-error');if(message){message.textContent=error.message||'Could not change password.';message.hidden=false;}else toast(error.message||'Could not change password.'); }
      finally {if($('[data-action="credential-password"]'))$('[data-action="credential-password"]').disabled=false;}
      break;
    case'delete-account':
      modal(`<h2>Delete your account?</h2><p class="muted">This permanently removes your profile, saved words, folders, quiz drafts, reviews, history, and preferences.</p><label for="delete-confirm">Type DELETE to confirm</label><input id="delete-confirm" class="full" autocomplete="off"><label for="delete-password">Current password</label><input id="delete-password" class="full" type="password" autocomplete="current-password">${btn('Permanently delete account', 'confirm-account', 'danger full space')}`);
      break;
    case'confirm-account':
      if($('#delete-confirm').value !== 'DELETE')return toast('Type DELETE to confirm.');
      $('[data-action="confirm-account"]').disabled=true;
      try {
        await deleteAccount($('#delete-password').value);
        clearAccountData();
        close();
        render();
        toast('Account deleted.');
      } catch(error) { toast(error.message || 'Could not delete account.'); }
      finally {if($('[data-action="confirm-account"]'))$('[data-action="confirm-account"]').disabled=false;}
      break
  }
}
let storeResultIds = [];
document.addEventListener('click', e => {
  let t = e.target.closest('button');
  if(!t)return;
  if(t.dataset.passwordToggle){
    const input=document.getElementById(t.dataset.passwordToggle);
    if(!input)return;
    const show=input.type==='password';
    input.type=show?'text':'password';
    t.setAttribute('aria-label',show?'Hide password':'Show password');
    t.setAttribute('aria-pressed',String(show));
    return;
  }
  if(t.dataset.action?.startsWith('grade:') && e.detail>1)return;
  if(t.dataset.nav) {
    if(quizBusy || resultSaveBusy)return;
    let dest = t.dataset.nav;
    pendingGuestResultSave=null;
    page = dest;
    close();
    render();
    return
  }
  if(t.dataset.word !== undefined)return openWord( + t.dataset.word, t.dataset.origin || 'Chinese', !!$('#modal').children.length);
  if(t.dataset.query !== undefined) {
    query = t.dataset.query;
    remoteSearchIndices = null;
    remoteSearchError = '';
    render();
    scheduleDictionarySearch();
    $('#search').focus();
    return
  }
  if(t.dataset.action)action(t.dataset.action).catch(error => toast(error.message || 'Something went wrong.'))
});
document.addEventListener('keydown', e => {
  if(e.key === 'Escape') {
    if(!resultSaveBusy){pendingGuestResultSave=null;close();}
    $('.sidebar')?.classList.remove('open')
  }
  if(e.key === 'Tab' && $('#modal').children.length) {
    let els = [...$('#modal').querySelectorAll('button,input,select,textarea')].filter(x => !x.disabled && !x.hidden);
    let first = els[0], last = els.at( - 1);
    if(e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus()
    }else if(!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus()
    }
  }
});
render();

try { localStorage.removeItem('kan_auth_session_v1'); } catch {}
restoreAccount()
  .then(async session => {
    if (session?.username) await applyAccountSession(session);
    else {savedEntries=[];state.saved=new Set();await loadFolders();}
    authRestoring=false;
    render();
  })
  .catch(error => {
    authRestoring=false;
    console.error(error);
    render();
  });

if (query) scheduleDictionarySearch();

import React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {AppShell, SearchPage, LegacyPage} from './ui.jsx';
import './styles.css';
import { accountForm, optionalRecoveryEmail } from './account.js';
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
let searchRequest = 0, searchTimer = null, remoteSearchHTML = null;
let signedInUsername = null;
let authRestoring = true;
let savedEntries = [];
let savedLoading = false;
let savedError = '';
let folderContents=[];
let quizBusy=false, quizCountRequest=0, pendingQuizStart=null, quizDraftKnown=false, lastQuizGradeAt=0;
let accountRecoveryEmail = '';
let accountRecoveryEmailVerified = false;

const accountLabel = () =>
  signedInUsername ? esc(signedInUsername) : 'Guest';
const dictionaryIdToIndex = new Map();
let state = freshState(),
  page = 'search',
  query = '',
  mode = 'Auto',
  folder = 'all',
  selectedFolders = new Set(),
  selecting = false,
  traditional = false,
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
const ch = w => traditional ? w.tr:w.ch, dueIds = () => Object.keys(state.review).map(Number).filter(id => state.review[id].due <= (schedule === 'days' ? Date.now():sessionNumber));
const btn = (text, action, cls = '') => `<button class="${cls}" data-action="${action}">${text}</button>`;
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
  const isSearch = !quiz && page === 'search';
  flushSync(() => root.render(
    <AppShell key={++renderNumber} page={page} navs={navs} paths={paths}
      authenticated={!!signedInUsername} username={signedInUsername} traditional={traditional} due={dueIds().length}>
      {isSearch
        ? <SearchPage query={query} mode={mode} results={remoteSearchHTML} paths={paths}
          authenticated={!!signedInUsername} due={dueIds().length} saved={state.saved.size} completed={state.completed.length}/>
        : <LegacyPage html={content()}/>}
    </AppShell>
  ));
  bindInputs();
  // If navigating back during an in-flight search, restart it against the
  // newly rendered results element.
  if (isSearch && query.trim() && remoteSearchHTML === null) scheduleDictionarySearch();
}

function content() {
  if(authRestoring && page !== 'search') return `<div class="card empty"><h2>Restoring account…</h2></div>`;
  if(quiz)return quizView();
  switch(page) {
    case'search':
      return '';
    case'saved':
      return savedPage();
    case'review':
      return reviewPage();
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
  return remoteSearchHTML ?? '<div class="card empty">Enter Chinese, pinyin, or English to search.</div>';
}
function scheduleDictionarySearch() {
  clearTimeout(searchTimer);
  const ticket = ++searchRequest;
  remoteSearchHTML = null;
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
            py:entry.pinyin, en:(entry.definitions || []).join('; '), hsk:entry.hsk_level,
            ex:'', translation:''});
        }
        return index;
      });
      remoteSearchHTML = indices.length ? wordlist(indices, mode === 'Auto' ?
        (/[\u3400-\u9fff]/.test(query) ? 'Chinese' : 'Pinyin') : mode) :
        '<div class="card empty">No dictionary matches found.</div>';
      $('#results').innerHTML = remoteSearchHTML;
    } catch (error) {
      if (ticket !== searchRequest || page !== 'search') return;
      remoteSearchHTML = `<div class="card empty">${esc(error.message)}</div>`;
      $('#results').innerHTML = remoteSearchHTML;
    }
  }, 250);
}
function tokens(text, origin = 'Chinese') {
  let out = '',
    i = 0,
    sorted = [...words].sort((a, b) => b.ch.length - a.ch.length);
  while(i < text.length) {
    let w = sorted.find(w => text.startsWith(w.ch, i) || text.startsWith(w.tr, i));
    if(w) {
      out+=`<button data-word="${w.id}" data-origin="${origin}">${esc(ch(w))}</button>`;
      i+=w.ch.length
    }else{
      out+=esc(text[i]);
      i++
    }
  }
  return `<div class="tokens">${out}</div>`
}
function openWord(id, origin = 'Chinese', nested = false) {
  if(!nested)detailStack = [];
  detailStack.push({id, origin});
  if(signedInUsername) {
    state.history = state.history.filter(x => x.id !== id);
    state.history.unshift({id, origin})
  }
  const w = words[id];
  const dbId=w.dbId ? String(w.dbId):null;
  const saved=dbId && state.saved.has(dbId);
  modal(`${detailStack.length > 1 ? btn('← Back to previous word', 'detail-back', 'ghost small'):''}<div class="detailhan">${esc(ch(w))}</div><div class="row spread"><span class="pinyin" style="font-size:18px">${esc(w.py)}</span><span class="hsk">${w.hsk ? 'HSK ' + w.hsk : 'HSK level unavailable'}</span></div><div class="muted">${traditional ? 'Simplified: ' + esc(w.ch):'Traditional: ' + esc(w.tr)}</div><div class="detaildefs">${esc(w.en)}</div>${w.ex ? `<div class="eyebrow">IN CONTEXT</div><div class="example">${tokens(w.ex, origin)}<span class="muted">${esc(w.translation)}</span></div>` : ''}<div class="toolbar">${dbId ? btn(saved?'Manage saved word':'＋ Save word', 'save-panel:' + id, 'primary full'):''}</div>`)
}
async function savePanel(id) {
  if(!signedInUsername) {
    pendingSave = id;
    return guestGate()
  }
  const w=words[id],dbId=String(w.dbId);
  const saved=state.saved.has(dbId);
  for(const folder of state.folders){
    try {
      const contents=await getFolderContents(folder.id);
      folder.words=contents.entries.map(entry=>dictionaryIdToIndex.get(String(entry.id))).filter(index=>index!==undefined);
    } catch(error){folder.words=[];}
  }
  modal(`<h2>${saved?'Manage':'Save'} ${esc(ch(w))}</h2><p class="muted">Select folders for this word.</p>${state.folders.map(f => `<label class="check"><input type="checkbox" name="savefolder" value="${f.id}" ${f.words.includes(id) ? 'checked':''}>${esc(f.name)}</label>`).join('')}<label>New folder (optional)</label><input id="newfolder" class="full" placeholder="Folder name"><label class="check"><input id="addreview" type="checkbox" ${state.review[id] ? 'checked':''}>Add to spaced review</label><p class="muted">Words without a folder appear in Unorganized.</p>${btn(saved?'Update':'Save word', 'save-word:' + id, 'primary full')}${saved ? btn('Unsave permanent word', 'unsave-confirm:'+dbId, 'danger ghost full'):''}`)
}
function savedPage() {
  let title = folder === 'all' ? 'All saved words':folder === 'unorganized' ? 'Unorganized':state.folders.find(f => f.id === folder)?.name || 'All saved words';
  const allRows=savedEntries.map(entry=>{
    const index=dictionaryIdToIndex.get(String(entry.id));
    return index===undefined ? null : {entry,index};
  }).filter(Boolean);
  const body=savedLoading ? `<div class="card empty">Loading saved words…</div>` : savedError ? `<div class="card empty">${esc(savedError)}</div>` : !allRows.length ? `<div class="card empty">${icon('saved')}<h2>No saved words yet</h2><p>Save a dictionary result to see it here.</p></div>` : `<div class="card wordlist">${allRows.map(({entry,index})=>`<button class="wordrow" data-word="${index}" data-origin="Saved"><span class="han">${esc(traditional?entry.traditional:entry.simplified)}</span><span class="wordtext"><div class="pinyin">${esc(entry.pinyin)}</div><div class="meaning">${esc((entry.definitions||[]).join('; '))}</div></span><span class="hsk">${entry.hsk_level?'HSK '+entry.hsk_level:''}</span><span class="arrow">›</span></button>`).join('')}</div>`;
  const unorganizedRows=savedEntries.filter(entry=>!state.folders.some(f=>f.words.includes(dictionaryIdToIndex.get(String(entry.id)))));
  const unorganizedBody=!unorganizedRows.length?`<div class="card empty">No unorganized saved words.</div>`:`<div class="card wordlist">${unorganizedRows.map(entry=>{const index=dictionaryIdToIndex.get(String(entry.id));return `<button class="wordrow" data-word="${index}" data-origin="Saved"><span class="han">${esc(traditional?entry.traditional:entry.simplified)}</span><span class="wordtext"><div class="pinyin">${esc(entry.pinyin)}</div><div class="meaning">${esc((entry.definitions||[]).join('; '))}</div></span><span class="hsk">${entry.hsk_level?'HSK '+entry.hsk_level:''}</span><span class="arrow">›</span></button>`}).join('')}</div>`;
  const folderBody=!folderContents.length?`<div class="card empty">This folder has no saved words.</div>`:`<div class="card wordlist">${folderContents.map(entry=>{let index=dictionaryIdToIndex.get(String(entry.id));return `<div class="row"><button class="wordrow" data-word="${index}" data-origin="Saved"><span class="han">${esc(traditional?entry.traditional:entry.simplified)}</span><span class="wordtext"><div class="pinyin">${esc(entry.pinyin)}</div><div class="meaning">${esc((entry.definitions||[]).join('; '))}</div></span><span class="hsk">${entry.hsk_level?'HSK '+entry.hsk_level:''}</span><span class="arrow">›</span></button>${btn('Remove from folder','remove-from-folder:'+entry.id,'danger small')}</div>`}).join('')}</div>`;
  const viewBody=folder==='all'?body:folder==='unorganized'?unorganizedBody:folderBody;
  return heading('Saved Words') + (!signedInUsername ? protectedPage():`<div class="toolbar">${btn('All saved words · ' + savedEntries.length, 'folder:all', folder === 'all' ? 'primary':'')}${btn('Unorganized', 'folder:unorganized', folder === 'unorganized' ? 'primary':'')}<span style="flex:1"></span>${btn(selecting ? 'Done selecting':'Select folders', 'select-folders')}${btn('＋ New folder', 'new-folder')}</div><div class="grid">${state.folders.map(f => `<button class="card folder ${selectedFolders.has(f.id) ? 'primary':''}" data-action="folder:${f.id}">${icon('folder')} ${selecting ? (selectedFolders.has(f.id) ? '☑':'☐'):''}<strong>${esc(f.name)}</strong><small>${f.wordCount||0} words</small></button>`).join('')}</div>${selecting ? `<div class="toolbar"><span>${selectedFolders.size} selected</span>${btn('Add to review', 'bulk-review')}${btn('Quiz words', 'bulk-quiz')}${btn('Delete folders', 'bulk-delete', 'danger')}</div>`:''}<div class="sectiontitle space"><h2>${esc(title)} <span>· ${folder==='all'?savedEntries.length:folder==='unorganized'?unorganizedRows.length:folderContents.length} words</span></h2>${typeof folder==='string' && folder!=='all' && folder!=='unorganized'?`<div>${btn('Rename','rename-folder','small')}${btn('Delete','delete-folder','small danger')}</div>`:''}</div>${viewBody}`)
}
function reviewPage() {
  return heading('Spaced Review') + (!signedInUsername ? protectedPage():`<div class="card study"><div class="row spread"><div><h2>${dueIds().length} words due for review</h2><p>Overdue words remain available for review.</p></div><div><label for="review-count">Words this time</label><input id="review-count" type="number" min="1" max="${Math.max(1, dueIds().length)}" value="${Math.max(1, dueIds().length)}" style="width:85px"></div></div>${btn(dueIds().length ? 'Start review →':'Review early', 'start-review', 'primary')}</div><div class="toolbar">${btn('＋ Add words or folders', 'add-backlog')}${btn('Manage backlog', 'manage-backlog')}${btn('Completed backlog · ' + state.completed.length, 'completed')}</div><div class="sectiontitle"><h2>Review levels</h2><span>${schedule === 'days' ? 'Calendar days':'Review sessions'}</span></div><div class="levels">${intervals.map((n, i) => `<div class="card level"><small>LEVEL ${i + 1}</small><strong>${Object.values(state.review).filter(x => x.level === i).length}</strong><small>${n} ${schedule}</small></div>`).join('')}</div><div class="notice">Wrong returns to Level 1. Right repeats the current interval. Easy advances a level. Graduation follows a successful final-interval review.</div><label for="review-layout">Flashcard layout</label>${layoutSelect('review-layout')}<div class="stats"><div><strong>${Object.keys(state.review).length}</strong><small>active words</small></div><div><strong>${state.completed.length}</strong><small>completed words</small></div></div>`)
}
function layoutSelect(id) {
  return `<select id="${id}" class="full">${layouts.map((l, i) => `<option value="${i}">${l[0]} → ${l[2].map(x => ({ch:'Chinese', py:'Pinyin', en:'English'}[x])).join(' + ')}</option>`).join('')}</select>`
}
function quizSetup() {
  return heading('Quiz') + `<div class="card wide">${paused && signedInUsername ? `<div class="notice row spread">You have an unfinished quiz. ${btn('Resume', 'resume', 'small primary')}${btn('Discard', 'discard-quiz', 'small danger')}</div>`:''}<div class="form-grid"><div><label for="quiz-source">Choose your vocabulary</label><select id="quiz-source" class="full"><option value="random">Random HSK words</option><option value="folders" ${signedInUsername ? '':'disabled'}>Selected saved folders</option></select><div id="source-options"><label>HSK levels</label><div class="chips">${[1, 2, 3, 4, 5, 6].map(n => `<label class="check"><input type="checkbox" name="hsk" value="${n}" ${n < 4 ? 'checked':''}>${n}</label>`).join('')}</div></div><p id="quiz-available" class="muted" role="status">Counting available words…</p><label for="quiz-length">Number of words</label><select id="quiz-length" class="full">${[10, 20, 30, 50, 'All', 'Custom'].map(n => `<option>${n}</option>`).join('')}</select><input id="custom-length" class="full space" type="number" min="1" step="1" placeholder="Custom word count" hidden></div><div><label for="quiz-layout">Flashcard layout</label>${layoutSelect('quiz-layout')}<label for="quiz-script">Character display</label><select id="quiz-script" class="full"><option value="default">Use my preference</option><option value="simplified">Simplified 简体</option><option value="traditional">Traditional 繁體</option></select><div class="notice">Reveal answers optionally, then grade Wrong, Right, or Easy. Quiz grades never change spaced review levels.</div></div></div><div class="toolbar">${btn('Start quiz ' + icon('arrow'), 'start-quiz', 'primary')}<span class="muted">${signedInUsername ? 'Unfinished quizzes can be resumed.':'Guest quizzes are temporary. Refreshing discards progress.'}</span></div><small class="muted">If fewer words are available, the quiz uses all matching words.</small></div>`
}
function quizView() {
  if(quiz.done)return resultsView();
  let w = words[quiz.ids[quiz.index]],
    layout = layouts[quiz.layout],
    character = quiz.script === 'traditional' ? w.tr:quiz.script === 'simplified' ? w.ch:ch(w);
  const field = f => `<div class="${{ch:'han', py:'pinyin', en:'meaning'}[f]}">${esc(f === 'ch' ? character:w[f])}</div>`;
  return heading(quiz.practice ? 'Practice':quiz.review ? 'Spaced Review':'Quiz', 'You can grade without revealing the answer.') + `<div class="flash"><div class="row spread"><span>Card ${quiz.index + 1} of ${quiz.ids.length}</span>${btn(signedInUsername && !quiz.review ? 'Pause quiz':'Exit session', 'exit-quiz', 'small ghost')}</div><div class="progress"><div style="width:${quiz.index/quiz.ids.length*100}%"></div></div><div class="card flashcard">${layout[1].map(field).join('')}<div style="width:65%;border-top:1px solid var(--line);margin:12px"></div>${layout[2].map(f => quiz.revealed.includes(f) ? field(f):btn('Reveal ' + ({ch:'Chinese', py:'pinyin', en:'meaning'}[f]), 'reveal:' + f, 'full')).join('')}</div><div class="grades">${btn('↺ Wrong', 'grade:Wrong', 'danger')}${btn('✓ Right', 'grade:Right')}${btn('✧ Easy', 'grade:Easy', 'primary')}</div><p class="muted">${quiz.review && !quiz.practice ? 'Wrong: reset · Right: repeat · Easy: advance':'Scheduled progress stays unchanged.'}</p></div>`
}
function resultsView() {
  const counts = g => quiz.results.filter(r => r.grade === g).length;
  return heading(quiz.review ? 'Review Results':'Quiz Results') + `<div class="card"><div class="row spread"><div><span class="eyebrow">ACCURACY · ${quiz.results.length} QUESTIONS</span><div class="study-count">${Math.round((counts('Right') + counts('Easy'))/quiz.results.length*100)}%</div></div><div class="stats">${['Wrong', 'Right', 'Easy'].map(g => `<div><strong>${counts(g)}</strong><small>${g}</small></div>`).join('')}</div></div><div class="toolbar">${btn('Quiz again', 'again', 'primary')}${btn('Quiz missed', 'missed')}${btn('Save all', 'save-results:all')}${btn('Save missed', 'save-results:missed')}${btn('Done', 'done')}</div><div class="notice">${quiz.review ? 'Review grades update this account when progress is saved.':'Quiz results do not change your spaced review schedule.'} Completed quiz reports are not retained after you leave.</div>${quiz.results.map(r => `<div class="row">${row(words[r.id])}<span class="resultgrade">${r.grade}</span></div>`).join('')}</div>`
}
function scanPage() {
  return heading('Scan') + `<div class="wide"><div class="scanbox">${imageURL ? `<img class="scanpreview" src="${imageURL}" alt="Selected image preview">`:icon('scan')}<p class="muted">Upload an image or take a photo.</p><div class="toolbar" style="justify-content:center">${btn('Choose image', 'upload', 'primary')}${btn('Take photo', 'camera')}</div><input type="file" id="upload" accept="image/*" hidden><input type="file" id="camera" accept="image/*" capture="environment" hidden></div><div class="notice">Image preview is available. OCR will be connected in a backend slice. For now, try the sample passage or type your own Chinese below.</div><div class="sectiontitle"><h2>Recognized text</h2>${btn('Use sample passage', 'sample-scan', 'small')}</div><textarea id="scan-text" class="full" placeholder="Paste or correct Chinese text here…">${esc(scanText)}</textarea><div class="toolbar">${btn('Look up words', 'segment', 'primary')}${btn('Clear', 'clear-scan', 'ghost')}</div><div id="scan-result">${scanText ? `<div class="card">${tokens(scanText, 'Scan')}</div>`:''}</div></div>`
}
function historyPage() {
  return heading('Search History', 'Opened entries, most recent first.') + (!signedInUsername ? protectedPage():`<div class="toolbar"><input id="history-search" placeholder="Search your history" aria-label="Search history" value="${esc(historyQuery)}"><select id="history-origin" aria-label="Lookup origin">${['All', 'Chinese', 'Pinyin', 'English', 'Scan'].map(s => `<option ${historyOrigin === s ? 'selected':''}>${s}</option>`).join('')}</select>${btn('Clear history', 'clear-history', 'danger small')}</div><div id="history-list">${historyList()}</div>`)
}
function historyList() {
  let entries = state.history.filter(x => (historyOrigin === 'All' || x.origin === historyOrigin) && normalize(words[x.id].ch + words[x.id].py + words[x.id].en).includes(normalize(historyQuery)));
  return `<div class="card wordlist">${entries.map(x => `<div class="row">${row(words[x.id], x.origin)}${btn('×', 'delete-history:' + x.id, 'ghost small')}</div>`).join('') || '<div class="empty">No history yet. Only opened words appear here.</div>'}</div>`
}
function settingsPage() {
  return heading('Settings & Account') + `<div class="wide card"><h2>Language & display</h2><label for="script">Chinese characters</label><select id="script" class="full"><option value="simplified" ${traditional ? '':'selected'}>Simplified 简体中文</option><option value="traditional" ${traditional ? 'selected':''}>Traditional 繁體中文</option></select><p class="muted">Character display does not change saved words or progress.</p><h2 class="space">Spaced review</h2><label for="schedule">Schedule by</label><select id="schedule" class="full"><option value="days" ${schedule === 'days' ? 'selected':''}>Calendar days</option><option value="sessions" ${schedule === 'sessions' ? 'selected':''}>Complete review sessions</option></select><label>Intervals, from Level 1 to Level 6</label><div class="intervals">${intervals.map((v, i) => `<input type="number" min="1" max="365" value="${v}" name="interval" aria-label="Level ${i + 1} interval">`).join('')}</div><p class="muted">Changing intervals preserves levels and recalculates future reviews. Session-mode completion requires a full pass through the current backlog.</p>${btn('Save preferences', 'save-settings', 'primary')}
  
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

function addReview(ids) {
  ids.forEach(id => {
    state.saved.add(id);
    if(!state.review[id]) {
      state.review[id] = {level:0, due:0};
      state.completed = state.completed.filter(x => x !== id)
    }
  })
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
        en:entry.definitions.join('; '),hsk:entry.hsk_level,ex:'',translation:''});
    }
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
    layout,script:script==='default' ? (traditional?'traditional':'simplified') : script,source};
  if(signedInUsername) {
    if(!quizDraftKnown) throw new Error('Could not verify the unfinished quiz. Refresh and try again.');
    await writeQuizDraft(next);
  }
  lastQuizGradeAt=0;
  quiz=next;paused=null;close();render();
}
function quizSource() {
  if($('#quiz-source').value==='folders')
    return {type:'folders',folderIds:[...document.querySelectorAll('[name=quizfolder]:checked')].map(x=>x.value)};
  return {type:'hsk',levels:[...document.querySelectorAll('[name=hsk]:checked')].map(x=>Number(x.value))};
}
async function updateQuizCount() {
  const target=$('#quiz-available');
  if(!target) return;
  const source=quizSource(),ticket=++quizCountRequest;
  if(!(source.levels || source.folderIds).length){target.textContent='Select at least one source.';return;}
  target.textContent='Counting available words…';
  try {
    const result=await countQuiz(source);
    if(ticket===quizCountRequest && target.isConnected) target.textContent=`${result.available} unique words available.`;
  } catch(error) {
    if(ticket===quizCountRequest && target.isConnected) target.textContent=error.message;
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

function serializedState() {
  return {
    saved:[...state.saved],
    review:state.review,
    completed:state.completed,
    history:state.history,
    preferences:{traditional,schedule,intervals}
  };
}
let stateSaveTimer;
async function loadSavedWords() {
  if(!signedInUsername){savedEntries=[];state.saved=new Set();return;}
  savedLoading=true;savedError='';
  try {
    const page=await getSavedWords();
    savedEntries=page.entries || [];
    state.saved=new Set(savedEntries.map(entry=>String(entry.id)));
    for(const entry of savedEntries){
      let index=dictionaryIdToIndex.get(String(entry.id));
      if(index===undefined){
        index=words.length;
        dictionaryIdToIndex.set(String(entry.id),index);
        words.push({id:index,dbId:String(entry.id),ch:entry.simplified,tr:entry.traditional,
          py:entry.pinyin,en:(entry.definitions||[]).join('; '),hsk:entry.hsk_level,ex:'',translation:''});
      }
    }
  } catch(error){savedError=error.message || 'Could not load saved words.';}
  finally {savedLoading=false;render();}
}
async function loadFolders() {
  if(!signedInUsername){state.folders=[];return;}
  try {
    const folders=await listFolders();
    state.folders=folders.map(folder=>({id:folder.folderId,name:folder.name,wordCount:folder.word_count,words:[]}));
    for(const folder of state.folders){
      const contents=await getFolderContents(folder.id);
      folder.words=contents.entries.map(entry=>dictionaryIdToIndex.get(String(entry.id))).filter(index=>index!==undefined);
    }
  } catch(error){toast(error.message||'Could not load folders.');}
}
function persistAccountState() {
  if(!signedInUsername) return;
  clearTimeout(stateSaveTimer);
  stateSaveTimer=setTimeout(()=>{
    saveAccountState(serializedState()).catch(error=>toast(error.message || 'Could not save account state.'));
  },250);
}
async function applyAccountSession(session) {
  signedInUsername=session.username;
  accountRecoveryEmail=session.recoveryEmail || '';
  accountRecoveryEmailVerified=!!session.recoveryEmailVerified;
  paused=null;
  quiz=null;
  pendingSave=null;
  state=freshState();
  savedEntries=[];
  try {
    const remote=await getAccountState();
    state.review=remote.review || {};
    state.completed=remote.completed || [];
    state.history=remote.history || [];
    if(remote.preferences){
      traditional=!!remote.preferences.traditional;
      schedule=remote.preferences.schedule || 'days';
      intervals=remote.preferences.intervals || intervals;
    }
  } catch (error) {
    toast(error.message || 'Could not restore account state.');
  }
  await loadSavedWords();
  await loadFolders();
  quizDraftKnown=false;
  try {
    const draft=await getQuizDraft();
    paused=draft ? quizFromDraft(draft) : null;
    quizDraftKnown=true;
  } catch(error) { toast(error.message || 'Could not restore the unfinished quiz.'); }
  close();
  render();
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

  $('#auth-form').onsubmit = async e => {
    e.preventDefault();

    const form = e.currentTarget;
    const submit = form.querySelector('[type="submit"]');
    const errorBox = $('#auth-error');

    const username = $('#account-username').value.trim();
    const password = $('#account-password').value;
    const recoveryEmail = $('#recovery-email')?.value || '';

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
async function action(a) {
  const [key, v] = a.split(':');
  switch(key) {
    case 'signout':
      try { await logoutAccount(); } catch (error) { return toast(error.message || 'Sign-out failed. Please try again.'); }
      signedInUsername = null;
      paused = null;
      quiz = null;
      pendingSave = null;
      state = freshState();
      savedEntries=[];savedLoading=false;savedError='';
      close();
      render();
      toast('Signed out.');
      break;
    case'menu':
      $('.sidebar').classList.toggle('open');
      break;
    case'close':
      close();
      break;
    case'account':
      page = 'settings';
      render();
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
        if($('#addreview').checked)addReview([id]);else delete state.review[id];
        close();
        render();
        persistAccountState();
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
          if(state.folders.some(f=>f.id===id)){
            try{const contents=await getFolderContents(id);folderContents=contents.entries}catch(error){savedError=error.message||'Could not load folder.'}
          }
        }
        render();
        break
      }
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
        selectedFolders.clear();folder='all';folderContents=[];await loadFolders();close();render();
      }catch(error){toast(error.message||'Could not delete folders.');}
      break;
    case'bulk-review':
    case'bulk-quiz':
    case'folder-quiz':
      {
        let fs = key === 'folder-quiz' ? [folder]:[...selectedFolders];
        if(key === 'bulk-review') {
          let ids = [...new Set(state.folders.filter(f => fs.includes(f.id)).flatMap(f => f.words))];
          if(!ids.length)return toast('Choose a folder containing words.');
          addReview(ids);
          render();
          toast('Words added. Existing review levels were preserved.')
        }else{
          if(!fs.length)return toast('Choose at least one folder.');
          page = 'quiz';
          await prepareQuiz({source:{type:'folders',folderIds:fs},length:null,layout:0,script:'default'});
        }
        break
      }
    case'add-backlog':
      modal(`<h2>Add to review</h2><label>Saved words</label>${[...state.saved].map(id => `<label class="check"><input name="backlog-word" value="${id}" type="checkbox" ${state.review[id] ? 'disabled':''}>${esc(ch(words[id]))} · ${esc(words[id].en)} ${state.review[id] ? '(already active)':''}</label>`).join('')}<label>Or whole folders</label>${state.folders.map(f => `<label class="check"><input name="backlog-folder" value="${f.id}" type="checkbox">${esc(f.name)}</label>`).join('')}${btn('Add selected', 'commit-backlog', 'primary full space')}`);
      break;
    case'commit-backlog':
      {
        let ids = [...document.querySelectorAll('[name=backlog-word]:checked')].map(x => + x.value), fs = [...document.querySelectorAll('[name=backlog-folder]:checked')].map(x => + x.value);
        ids.push(...state.folders.filter(f => fs.includes(f.id)).flatMap(f => f.words));
        addReview(ids);
        close();
        render();
        toast('Review backlog updated.');
        break
      }
    case'manage-backlog':
      modal(`<h2>Active backlog</h2>${intervals.map((_, i) => `<h3>Level ${i + 1}</h3>${Object.keys(state.review).filter(id => state.review[id].level === i).map(id => `<div class="row spread"><span>${esc(ch(words[id]))}</span>${btn('Remove', 'remove-backlog:' + id, 'small danger')}</div>`).join('') || '<p class="muted">No words at this level.</p>'}`).join('')}`);
      break;
    case'remove-backlog':
      delete state.review[v];
      render();
      action('manage-backlog');
      break;
    case'completed':
      modal(`<h2>Completed backlog</h2>${state.completed.map(id => `<div class="row">${row(words[id])}${btn('Re-add', 'readd:' + id, 'small')}</div>`).join('') || '<p class="muted">No completed words yet.</p>'}`);
      break;
    case'readd':
      addReview([ + v]);
      close();
      render();
      break;
    case'start-review':
      if(!signedInUsername)return guestGate();
      activeLayout = + ($('#review-layout')?.value || 0);
      if(!dueIds().length) {
        if(!Object.keys(state.review).length)return toast('Add some words to your backlog first.');
        confirmBox('No words due', 'Use Quiz for practice, or continue without changing review levels.', 'early-review');
        break
      }
      {
        let count = + ($('#review-count')?.value || dueIds().length);
        if(!Number.isInteger(count) || count < 1)return toast('Choose at least one word.');
        page = 'review';
        startQuiz(dueIds().slice(0, count), true, false, activeLayout)
      }
      break;
    case'early-review':
      startQuiz(Object.keys(state.review).map(Number), true, true, activeLayout);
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
        quiz.results.push({id, grade:v});
        if(quiz.review && !quiz.practice) {
          let r = state.review[id];
          if(v === 'Wrong')r.level = 0;else if(v === 'Easy') {
            if(r.level === 5) {
              state.completed.push(id);
              delete state.review[id]
            }else r.level++
          }
          if(state.review[id])r.due = schedule === 'days' ? Date.now() + intervals[r.level]*86400000:sessionNumber + intervals[r.level] + 1
        }
        quiz.index++;
        quiz.revealed = [];
        if(quiz.index === quiz.ids.length) {
          quiz.done = true;
          if(quiz.review && !quiz.practice && quiz.cohort.every(id => quiz.results.some(r => r.id === id)))sessionNumber++
        }
        render();
        persistAccountState();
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
      quiz = null;
      render();
      break;
    case'save-results':
      if(!signedInUsername)return guestGate();
      {
        let ids = quiz.results.filter(x => v === 'all' || x.grade === 'Wrong').map(x => x.id);
        if(!ids.length)return toast('No missed words to save.');
        storeResultIds = ids;
        askName('Save quiz words', 'commit-results', v === 'all' ? 'Quiz collection':'Words to revisit');
        break
      }
    case'commit-results':
      {
        let name = $('#folder-name').value.trim();
        if(!name)return toast('Enter a folder name.');
        try{
          const entryIds=[...new Set(storeResultIds.map(id=>words[id]?.dbId).filter(Boolean))];
          if(!entryIds.length)return toast('These quiz words are not linked to dictionary entries.');
          await saveQuizFolder(name,entryIds);
          await loadSavedWords();await loadFolders();close();toast('Quiz words saved to a new folder.');
        }catch(error){toast(error.message||'Could not save quiz words.');}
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
      state.history = state.history.filter(x => x.id !== + v);
      render();
      break;
    case'clear-history':
      confirmBox('Clear your history?', 'Your saved words and review progress will remain.', 'confirm-history');
      break;
    case'confirm-history':
      state.history = [];
      close();
      render();
      break;
    case'save-settings':
      {
        let values = [...document.querySelectorAll('[name=interval]')].map(x => + x.value);
        if(values.some(x => !Number.isInteger(x) || x < 1 || x > 365))return toast('Use whole-number intervals between 1 and 365.');
        traditional = $('#script').value === 'traditional';
        remoteSearchHTML = null;
        let newSchedule = $('#schedule').value, changed = newSchedule !== schedule || values.some((x, i) => x !== intervals[i]);
        schedule = newSchedule;
        intervals = values;
        if(changed)Object.values(state.review).forEach(r => r.due = schedule === 'days' ? Date.now() + values[r.level]*86400000:sessionNumber + values[r.level]);
        render();
        toast('Preferences updated for this session.');
        break
      }
    case'credentials':
      modal(`<h2>Manage account</h2>
        <label for="settings-username">Username</label><input id="settings-username" class="full" minlength="3" maxlength="30" pattern="[A-Za-z0-9_]{3,30}" value="${esc(signedInUsername || '')}">
        <label for="settings-email">Recovery email</label><input id="settings-email" class="full" type="email" value="${esc(accountRecoveryEmail)}" placeholder="Leave blank to remove">
        ${btn('Save profile', 'credential-profile', 'primary full space')}
        <hr>
        <label for="current-password">Current password</label><input id="current-password" class="full" type="password" autocomplete="current-password">
        <label for="new-password">New password</label><input id="new-password" class="full" type="password" minlength="8" maxlength="128" autocomplete="new-password">
        ${btn('Change password', 'credential-password', 'primary full space')}
        ${btn('Delete account', 'delete-account', 'danger ghost full')}`);
      break;
    case'credential-profile':
      try {
        const result=await updateAccountProfile($('#settings-username').value,$('#settings-email').value);
        signedInUsername=result.username;
        accountRecoveryEmail=result.recoveryEmail || '';
        accountRecoveryEmailVerified=!!result.recoveryEmailVerified;
        close();
        render();
        toast('Account profile updated.');
      } catch(error) { toast(error.message || 'Could not update account.'); }
      break;
    case'credential-password':
      try {
        await updateAccountPassword($('#current-password').value,$('#new-password').value);
        close();
        toast('Password changed. Other sessions were revoked.');
      } catch(error) { toast(error.message || 'Could not change password.'); }
      break;
    case'delete-account':
      modal(`<h2>Delete your account?</h2><p class="muted">This permanently removes your profile, saved words, folders, reviews, history, and preferences.</p><label for="delete-confirm">Type DELETE to confirm</label><input id="delete-confirm" class="full" autocomplete="off"><label for="delete-password">Current password</label><input id="delete-password" class="full" type="password" autocomplete="current-password">${btn('Permanently delete account', 'confirm-account', 'danger full space')}`);
      break;
    case'confirm-account':
      if($('#delete-confirm').value !== 'DELETE')return toast('Type DELETE to confirm.');
      try {
        await deleteAccount($('#delete-password').value);
        signedInUsername=null;
        accountRecoveryEmail='';
        accountRecoveryEmailVerified=false;
        state=freshState();
        paused=null;
        quiz=null;
        close();
        render();
        toast('Account deleted.');
      } catch(error) { toast(error.message || 'Could not delete account.'); }
      break
  }
}
let storeResultIds = [];
document.addEventListener('click', e => {
  let t = e.target.closest('button');
  if(!t)return;
  if(t.dataset.action?.startsWith('grade:') && e.detail>1)return;
  if(t.dataset.nav) {
    if(quizBusy)return;
    let dest = t.dataset.nav;
    if(quiz && !quiz.done && signedInUsername && !quiz.review)paused = quiz;
    quiz = null;
    page = dest;
    close();
    render();
    return
  }
  if(t.dataset.word !== undefined)return openWord( + t.dataset.word, t.dataset.origin || 'Chinese', !!$('#modal').children.length);
  if(t.dataset.query !== undefined) {
    query = t.dataset.query;
    remoteSearchHTML = null;
    render();
    scheduleDictionarySearch();
    $('#search').focus();
    return
  }
  if(t.dataset.action)action(t.dataset.action).catch(error => toast(error.message || 'Something went wrong.'))
});
document.addEventListener('keydown', e => {
  if(e.key === 'Escape') {
    close();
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
    else {savedEntries=[];state.saved=new Set();}
    authRestoring=false;
    render();
  })
  .catch(error => {
    authRestoring=false;
    console.error(error);
    render();
  });

if (query) scheduleDictionarySearch();

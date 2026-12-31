import {api} from './api-client.js';

export function getSavedWords(limit=50,offset=0) {
  return api(`/saved?limit=${encodeURIComponent(limit)}&offset=${encodeURIComponent(offset)}`);
}
export function addSavedWord(entryId) {
  return api('/saved/add',{method:'POST',body:{entryId:String(entryId)}});
}
export function removeSavedWord(entryId) {
  return api('/saved/remove',{method:'POST',body:{entryId:String(entryId)}});
}

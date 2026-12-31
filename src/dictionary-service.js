import {api} from './api-client.js';
export function searchDictionary(query,mode='Auto') {
  return api('/dictionary/search',{method:'POST',body:{query:query.trim(),mode}});
}

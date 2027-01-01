import {api} from './api-client.js';
export const getSearchHistory=()=>api('/history');
export const recordSearch=(query,mode,entryId=null)=>api('/history',{method:'POST',body:{query,mode,entryId}});
export const deleteSearchHistoryItem=historyId=>api('/history/item',{method:'DELETE',body:{historyId}});
export const clearSearchHistory=()=>api('/history',{method:'DELETE',body:{}});

import {api} from './api-client.js';
export const getAnnotations=entryIds=>api('/annotations/batch',{method:'POST',body:{entryIds:entryIds.map(String)}});
export const saveAnnotation=(entryId,customDefinition,notes)=>api('/annotations/save',{method:'POST',body:{entryId:String(entryId),customDefinition,notes}});
export const restoreDefinition=entryId=>api('/annotations/restore',{method:'POST',body:{entryId:String(entryId)}});

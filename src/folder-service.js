import {api} from './api-client.js';
export const listFolders=()=>api('/folders');
export const createFolder=name=>api('/folders/create',{method:'POST',body:{name}});
export const renameFolder=(folderId,name)=>api('/folders/rename',{method:'POST',body:{folderId,name}});
export const deleteFolders=folderIds=>api('/folders/delete',{method:'POST',body:{folderIds}});
export const getFolderContents=(folderId,options={})=>api('/folders/contents',{method:'POST',body:{folderId,...options}});
export const updateFolderMemberships=(entryId,folderIds)=>api('/folders/memberships',{method:'POST',body:{entryId:String(entryId),folderIds}});
export const removeFolderMembership=(folderId,entryId)=>api('/folders/remove-membership',{method:'POST',body:{folderId,entryId:String(entryId)}});
export const getFolderUnion=folderIds=>api('/folders/union',{method:'POST',body:{folderIds}});

import {api} from './api-client.js';

export const getPreferences=()=>api('/preferences');
export const updatePreferences=updates=>api('/preferences/update',{method:'POST',body:updates});

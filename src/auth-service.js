import {api} from './api-client.js';
export function registerAccount(username,password,recoveryEmail='') {
  return api('/auth/signup',{method:'POST',body:{username,password,recoveryEmail}});
}
export function loginAccount(username,password) {
  return api('/auth/login',{method:'POST',body:{username,password}});
}
export function restoreAccount() { return api('/auth/me'); }
export function logoutAccount() { return api('/auth/logout',{method:'POST',body:{}}); }
export function getAccountState() { return api('/account/state'); }
export function saveAccountState(state) { return api('/account/state',{method:'PUT',body:{state}}); }
export function updateAccountProfile(username,recoveryEmail) { return api('/account/profile',{method:'PUT',body:{username,recoveryEmail}}); }
export function updateAccountPassword(currentPassword,newPassword) { return api('/account/password',{method:'PUT',body:{currentPassword,newPassword}}); }
export function deleteAccount(password) { return api('/account',{method:'DELETE',body:{confirmation:'DELETE',password}}); }

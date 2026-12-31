export async function api(path, { method='GET', body } = {}) {
  const response = await fetch('/api'+path, {
    method, credentials:'same-origin',
    ...(body === undefined ? {} : {headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  });
  const data=await response.json().catch(()=>null);
  if (!response.ok) {
    const message=data?.error || 'Request failed ('+response.status+').';
    if(response.status===401 && message==='Your session has expired. Please sign in again.' && typeof window!=='undefined')
      window.dispatchEvent(new Event('kan:session-expired'));
    throw new Error(message);
  }
  return data;
}

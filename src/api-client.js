export async function api(path, { method='GET', body } = {}) {
  const response = await fetch('/api'+path, {
    method, credentials:'same-origin',
    ...(body === undefined ? {} : {headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  });
  const data=await response.json().catch(()=>null);
  if (!response.ok) throw new Error(data?.error || 'Request failed ('+response.status+').');
  return data;
}

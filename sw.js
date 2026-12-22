const V='pr-v16';
self.addEventListener('install',e=>{self.skipWaiting()});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>clients.claim())));
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET')return;
 e.respondWith(caches.match(e.request).then(h=>h||(new URL(e.request.url).origin===location.origin?fetch(e.request.url,{cache:'no-cache'}):fetch(e.request)).then(r=>{
  if(r.ok&&(new URL(e.request.url).origin===location.origin||/fonts\.(googleapis|gstatic)\.com/.test(e.request.url))){const c=r.clone();caches.open(V).then(x=>x.put(e.request,c))}
  return r}).catch(()=>h)))});

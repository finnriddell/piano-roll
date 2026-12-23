// Works offline: everything the app needs is saved up front. A new version (raise V) is saved completely before it
// replaces the old one, so a failed update leaves the old one working. Add new files to FILES.
const V='pr-v20';
const FILES=['./','index.html','app.js','omr.js','manifest.webmanifest','apple-touch-icon.png','icon-192.png','icon-512.png','icon-maskable.png',
 ...['osmd.min.js','pdf.min.js','pdf.worker.min.js','font.woff2','font-ext.woff2'].map(f=>'lib/'+f),
 ...['ode-to-joy','minuet-in-g','fur-elise','gymnopedie-1','clementi-sonatina-36-1','bach-prelude-c'].map(f=>'scores/'+f+'.musicxml'),
 's/A0.mp3','s/C8.mp3',...[1,2,3,4,5,6,7].flatMap(o=>['C','Ds','Fs','A'].map(n=>'s/'+n+o+'.mp3'))];
self.addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'no-cache'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>clients.claim())));
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin)return;
 e.respondWith(caches.open(V).then(c=>c.match(e.request,{ignoreSearch:true})).then(h=>h||fetch(e.request)))});

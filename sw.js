const CACHE='paletes-v2';
const FILES=['./','index.html','config.js','manifest.webmanifest','icon-192.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.hostname.endsWith('supabase.co'))return;
  const put=r=>{if(r.ok||r.type==='opaque'){const c=r.clone();caches.open(CACHE).then(x=>x.put(e.request,c))}return r};
  // bibliotecas: cache primeiro; arquivos do app: internet primeiro
  e.respondWith(u.origin===location.origin
    ? fetch(e.request).then(put).catch(()=>caches.match(e.request))
    : caches.match(e.request).then(r=>r||fetch(e.request).then(put)));
});

// Uygulama kabuğunu önbelleğe alır; harita, rota, trafik ve radar verisi internetten gelir.
const C='navigasyon-v2',F=['./','index.html','style.css','app.js','geo.js','veri.js','vendor/maplibre-gl.js','vendor/maplibre-gl.css','manifest.json','icon-192.png','icon-512.png','apple-touch-icon.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(F)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C&&x.startsWith('navigasyon-')).map(x=>caches.delete(x)))));self.clients.claim()});
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(u.origin!==location.origin||e.request.method!=='GET')return;
  e.respondWith(fetch(e.request).then(r=>{if(r.ok){const cp=r.clone();caches.open(C).then(c=>c.put(u.pathname,cp))}return r}).catch(()=>caches.match(u.pathname)))});

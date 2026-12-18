const C='lc-v19',V='16',FILES=['./','index.html','app.js?v='+V,'manifest.json','icon.svg','icon-192.png','icon-512.png','icon-maskable-192.png','icon-maskable-512.png','rubik.woff2'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(FILES)))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>clients.claim())));
let slowUntil=0;
// Red primero, pero si tarda más de 3 s (mala cobertura) se usa la copia guardada, y durante 30 s se tira directamente de ella
self.addEventListener('fetch',e=>{const r=e.request,u=new URL(r.url);if(r.method!=='GET'||u.origin!==location.origin)return;
const net=fetch(r,{cache:'no-cache'}).then(res=>{if(res.ok){const cp=res.clone();caches.open(C).then(c=>c.put(r,cp))}return res});
const cached=()=>caches.match(r).then(m=>m||(r.mode==='navigate'?caches.match('./'):undefined));
e.respondWith(new Promise(ok=>{let done=false;const fin=x=>{if(x&&!done){done=true;ok(x)}};
const t=setTimeout(()=>{slowUntil=Date.now()+30000;cached().then(fin)},Date.now()<slowUntil?0:3000);
net.then(x=>{clearTimeout(t);fin(x)},()=>{clearTimeout(t);cached().then(m=>m?fin(m):(done=true,ok(Response.error())))});
}));
e.waitUntil(net.catch(()=>{}));});

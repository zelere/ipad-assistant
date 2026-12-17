// Service worker: push értesítések megjelenítése, akkor is, ha az oldal nincs nyitva.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',e=>{
  let d={};
  try{d=e.data?e.data.json():{}}catch{d={body:e.data?e.data.text():''}}
  e.waitUntil(self.registration.showNotification(d.title||'Otthoni emlékeztetők',{
    body:d.body||'',tag:d.tag||'otthon',renotify:true,requireInteraction:true,
    icon:'icon-192.png',badge:'icon-192.png',vibrate:[400,200,400,200,400],lang:'hu'
  }));
});
self.addEventListener('notificationclick',e=>{
  e.notification.close();
  const url=new URL('./#family',self.registration.scope).href;
  e.waitUntil((async()=>{
    const all=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    for(const c of all){if(c.url.startsWith(self.registration.scope)){await c.focus();try{await c.navigate(url)}catch{}return}}
    await self.clients.openWindow(url);
  })());
});


const CACHE='yoyo-v5';
const FILES=['/','/index.html','/login.html','/chat.html','/profile.html','/style.css','/script.js','/yoyo.png','/manifest.json'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES))));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
 if(e.request.url.includes('/api/'))return;
 e.respondWith(fetch(e.request).catch(()=>caches.match(e.request)));
});
self.addEventListener('push',e=>{
 const data=e.data?e.data.json():{title:'YoYo Chat',body:'Yo! new message'};
 e.waitUntil(self.registration.showNotification(data.title,{body:data.body,icon:'/yoyo.png',badge:'/yoyo.png',data:{url:data.url||'/chat.html'}}));
});
self.addEventListener('notificationclick',e=>{e.notification.close();const url=e.notification.data?.url||'/chat.html';e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{for(const client of list){if('focus' in client){client.navigate(url);return client.focus();}}return clients.openWindow(url);}));});

async function hash(password,salt){
 const data=new TextEncoder().encode(salt+password);
 const buf=await crypto.subtle.digest('SHA-256',data);
 return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}})}
function cleanUsername(value){
 return String(value||'').trim().toLowerCase().replace(/^@?yoyo_/,'').replace(/\s+/g,'_');
}
async function auth(req,env){
 const token=(req.headers.get('Authorization')||'').replace('Bearer ','')||new URL(req.url).searchParams.get('token')||'';
 if(!token)return null;
 return await env.DB.prepare('SELECT users.id,users.username,users.name,sessions.token FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.token=?').bind(token).first();
}
async function areFriends(env,userId,friendId){
 return await env.DB.prepare('SELECT 1 AS ok FROM friends WHERE user_id=? AND friend_id=?').bind(userId,friendId).first();
}

function b64url(bytes){
 const arr=new Uint8Array(bytes);
 let bin='';
 for(const b of arr)bin+=String.fromCharCode(b);
 return btoa(bin).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function b64urlDecode(str){
 const pad='='.repeat((4-str.length%4)%4);
 const bin=atob(String(str).replace(/-/g,'+').replace(/_/g,'/')+pad);
 return Uint8Array.from(bin,ch=>ch.charCodeAt(0));
}
function concatBytes(...parts){
 const total=parts.reduce((sum,p)=>sum+p.length,0);
 const out=new Uint8Array(total);
 let offset=0;
 for(const p of parts){out.set(p,offset);offset+=p.length;}
 return out;
}
async function hkdf(ikm,salt,info,length){
 const key=await crypto.subtle.importKey('raw',ikm,'HKDF',false,['deriveBits']);
 return new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},key,length*8));
}
async function getVapidKeys(env){
 await env.DB.prepare('CREATE TABLE IF NOT EXISTS app_settings(k TEXT PRIMARY KEY,v TEXT)').run();
 const row=await env.DB.prepare("SELECT v FROM app_settings WHERE k='vapid_keys'").first();
 if(row)return JSON.parse(row.v);
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const publicKey=b64url(await crypto.subtle.exportKey('raw',pair.publicKey));
 const privateJwk=await crypto.subtle.exportKey('jwk',pair.privateKey);
 const keys={publicKey,privateJwk};
 await env.DB.prepare("INSERT OR IGNORE INTO app_settings(k,v) VALUES('vapid_keys',?)").bind(JSON.stringify(keys)).run();
 const saved=await env.DB.prepare("SELECT v FROM app_settings WHERE k='vapid_keys'").first();
 return JSON.parse(saved.v);
}
async function vapidAuthorization(env,endpoint,subject){
 const keys=await getVapidKeys(env);
 const header=b64url(new TextEncoder().encode(JSON.stringify({typ:'JWT',alg:'ES256'})));
 const payload=b64url(new TextEncoder().encode(JSON.stringify({
  aud:new URL(endpoint).origin,
  exp:Math.floor(Date.now()/1000)+12*60*60,
  sub:subject
 })));
 const signingInput=header+'.'+payload;
 const privateKey=await crypto.subtle.importKey('jwk',keys.privateJwk,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
 const signature=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},privateKey,new TextEncoder().encode(signingInput));
 return 'vapid t='+signingInput+'.'+b64url(signature)+', k='+keys.publicKey;
}
async function encryptPush(subscription,payloadText){
 const uaPublic=b64urlDecode(subscription.p256dh);
 const authSecret=b64urlDecode(subscription.auth);
 const ephemeral=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
 const asPublic=new Uint8Array(await crypto.subtle.exportKey('raw',ephemeral.publicKey));
 const uaKey=await crypto.subtle.importKey('raw',uaPublic,{name:'ECDH',namedCurve:'P-256'},false,[]);
 const ecdhSecret=await crypto.subtle.deriveBits({name:'ECDH',public:uaKey},ephemeral.privateKey,256);
 const keyInfo=concatBytes(new TextEncoder().encode('WebPush: info\0'),uaPublic,asPublic);
 const ikm=await hkdf(ecdhSecret,authSecret,keyInfo,32);
 const salt=crypto.getRandomValues(new Uint8Array(16));
 const cek=await hkdf(ikm,salt,new TextEncoder().encode('Content-Encoding: aes128gcm\0'),16);
 const nonce=await hkdf(ikm,salt,new TextEncoder().encode('Content-Encoding: nonce\0'),12);
 const plaintext=concatBytes(new TextEncoder().encode(payloadText),new Uint8Array([2]));
 const cekKey=await crypto.subtle.importKey('raw',cek,'AES-GCM',false,['encrypt']);
 const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce},cekKey,plaintext));
 const header=concatBytes(salt,new Uint8Array([0,0,16,0,65]),asPublic);
 return concatBytes(header,ciphertext);
}
async function sendPush(env,userId,payload,subject){
 const {results}=await env.DB.prepare('SELECT endpoint,p256dh,auth FROM push_subscriptions WHERE user_id=?').bind(userId).all();
 for(const sub of results){
  try{
   const body=await encryptPush(sub,JSON.stringify(payload));
   const res=await fetch(sub.endpoint,{
    method:'POST',
    headers:{
     'Authorization':await vapidAuthorization(env,sub.endpoint,subject),
     'Content-Encoding':'aes128gcm',
     'Content-Type':'application/octet-stream',
     'TTL':'86400',
     'Urgency':'normal'
    },
    body
   });
   if(res.status===404||res.status===410){
    await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint=?').bind(sub.endpoint).run();
   }
  }catch(e){}
 }
}

export default{
 async fetch(req,env,ctx){
  const url=new URL(req.url),path=url.pathname;
  if(path.startsWith('/api/')){
   if(path==='/api/register'&&req.method==='POST'){
    const body=await req.json();
    const username=cleanUsername(body.username);
    const name=String(body.name||username).trim();
    const password=body.password;
    if(!username||!password)return json({error:'اسم المستخدم وكلمة السر مطلوبين'},400);
    if(!/^[a-z0-9_.-]+$/.test(username))return json({error:'اسم المستخدم يكون حروف إنجليزي وأرقام و _ بس'},400);
    const salt=crypto.randomUUID(),password_hash=await hash(password,salt);
    try{
     const r=await env.DB.prepare('INSERT INTO users(username,name,password_hash,salt) VALUES(?,?,?,?)').bind(username,name,password_hash,salt).run();
     return json({ok:true,id:r.meta.last_row_id,handle:'@yoyo_'+username});
    }catch(e){return json({error:'اسم المستخدم موجود أصلاً'},409)}
   }
   if(path==='/api/login'&&req.method==='POST'){
    const body=await req.json();
    const username=cleanUsername(body.username);
    const user=await env.DB.prepare('SELECT * FROM users WHERE lower(username)=?').bind(username).first();
    if(!user||await hash(body.password||'',user.salt)!==user.password_hash)return json({error:'اسم المستخدم أو كلمة السر غلط'},401);
    const token=crypto.randomUUID()+crypto.randomUUID();
    await env.DB.prepare('INSERT INTO sessions(token,user_id) VALUES(?,?)').bind(token,user.id).run();
    await env.DB.prepare('UPDATE users SET is_online=1 WHERE id=?').bind(user.id).run();
    return json({token,user:{id:user.id,username:user.username,name:user.name,avatar:user.avatar||null,handle:'@yoyo_'+user.username}});
   }
   const me=await auth(req,env);
   if(!me)return json({error:'سجل دخول الأول'},401);
   if(path==='/api/ws'){
    const other=Number(url.searchParams.get('with'));
    if(!other||!(await areFriends(env,me.id,other)))return json({error:'لازم تبقوا أصدقاء الأول'},403);
    if(req.headers.get('Upgrade')!=='websocket')return new Response('Expected websocket',{status:426});
    const roomId=env.CHAT_ROOM.idFromName(Math.min(me.id,other)+'_'+Math.max(me.id,other));
    return env.CHAT_ROOM.get(roomId).fetch(req);
   }
   if(path==='/api/me'){
    const user=await env.DB.prepare('SELECT id,username,name,avatar,is_online FROM users WHERE id=?').bind(me.id).first();
    return json({user:{...user,handle:'@yoyo_'+user.username}});
   }
   if(path==='/api/avatar'&&req.method==='POST'){
    const {avatar}=await req.json();
    if(avatar&&!String(avatar).startsWith('data:[STRIPPED] json({error:'دي مش صورة'},400);
    if(avatar&&avatar.length>300000)return json({error:'الصورة كبيرة أوي'},413);
    await env.DB.prepare('UPDATE users SET avatar=? WHERE id=?').bind(avatar||null,me.id).run();
    return json({ok:true});
   }
   if(path==='/api/search'){
    const q=cleanUsername(url.searchParams.get('q')||'');
    if(!q)return json({users:[]});
    const like='%'+q+'%';
    const {results}=await env.DB.prepare('SELECT id,username,name,avatar,is_online FROM users WHERE id<>? AND (lower(username) LIKE ? OR lower(name) LIKE ?) ORDER BY name LIMIT 20').bind(me.id,like,like).all();
    return json({users:results.map(u=>({...u,handle:'@yoyo_'+u.username}))});
   }
   if(path==='/api/friends'){
    const {results}=await env.DB.prepare('SELECT users.id,users.username,users.name,users.avatar,users.is_online,(SELECT COUNT(*) FROM messages WHERE messages.sender_id=users.id AND messages.receiver_id=friends.user_id AND messages.is_read=0) AS unread FROM friends JOIN users ON users.id=friends.friend_id WHERE friends.user_id=? ORDER BY users.name').bind(me.id).all();
    return json({friends:results.map(u=>({...u,handle:'@yoyo_'+u.username}))});
   }
   if(path==='/api/requests'&&req.method==='GET'){
    const {results}=await env.DB.prepare("SELECT friend_requests.id,users.id AS user_id,users.username,users.name,users.avatar FROM friend_requests JOIN users ON users.id=friend_requests.sender_id WHERE friend_requests.receiver_id=? AND friend_requests.status='pending' ORDER BY friend_requests.id DESC").bind(me.id).all();
    return json({requests:results.map(u=>({...u,handle:'@yoyo_'+u.username}))});
   }
   if(path==='/api/requests'&&req.method==='POST'){
    const {receiver_id}=await req.json();
    const receiverId=Number(receiver_id);
    if(!receiverId||receiverId===me.id)return json({error:'اختار مستخدم صح'},400);
    const receiver=await env.DB.prepare('SELECT id FROM users WHERE id=?').bind(receiverId).first();
    if(!receiver)return json({error:'المستخدم مش موجود'},404);
    if(await areFriends(env,me.id,receiverId))return json({error:'انتوا أصدقاء أصلاً'},409);
    const reverse=await env.DB.prepare("SELECT id FROM friend_requests WHERE sender_id=? AND receiver_id=? AND status='pending'").bind(receiverId,me.id).first();
    if(reverse)return json({error:'هو بعتلك طلب أصلاً، اقبله من طلبات الصداقة'},409);
    const existing=await env.DB.prepare('SELECT * FROM friend_requests WHERE sender_id=? AND receiver_id=?').bind(me.id,receiverId).first();
    if(existing&&existing.status==='pending')return json({error:'طلب الصداقة اتبعت قبل كده'},409);
    if(existing&&existing.status==='accepted')return json({error:'انتوا أصدقاء أصلاً'},409);
    if(existing){
     await env.DB.prepare("UPDATE friend_requests SET status='pending',created_at=CURRENT_TIMESTAMP WHERE id=?").bind(existing.id).run();
    }else{
     await env.DB.prepare('INSERT INTO friend_requests(sender_id,receiver_id) VALUES(?,?)').bind(me.id,receiverId).run();
    }
    return json({ok:true});
   }
   if(path==='/api/requests/accept'&&req.method==='POST'){
    const {id}=await req.json();
    const r=await env.DB.prepare("SELECT * FROM friend_requests WHERE id=? AND receiver_id=? AND status='pending'").bind(id,me.id).first();
    if(!r)return json({error:'طلب الصداقة مش موجود'},404);
    await env.DB.prepare("UPDATE friend_requests SET status='accepted' WHERE id=?").bind(id).run();
    await env.DB.prepare('INSERT OR IGNORE INTO friends(user_id,friend_id) VALUES(?,?),(?,?)').bind(me.id,r.sender_id,r.sender_id,me.id).run();
    return json({ok:true});
   }
   if(path==='/api/requests/reject'&&req.method==='POST'){
    const {id}=await req.json();
    await env.DB.prepare("UPDATE friend_requests SET status='rejected' WHERE id=? AND receiver_id=?").bind(id,me.id).run();
    return json({ok:true});
   }
   if(path==='/api/push/public-key'){
    const keys=await getVapidKeys(env);
    return json({publicKey:keys.publicKey});
   }
   if(path==='/api/push/subscribe'&&req.method==='POST'){
    const sub=await req.json();
    const endpoint=sub?.endpoint,p256dh=sub?.keys?.p256dh,auth=sub?.keys?.auth;
    if(!endpoint||!p256dh||!auth)return json({error:'اشتراك الإشعارات ناقص'},400);
    await env.DB.prepare('INSERT INTO push_subscriptions(user_id,endpoint,p256dh,auth) VALUES(?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth').bind(me.id,endpoint,p256dh,auth).run();
    return json({ok:true});
   }
   if(path==='/api/messages'&&req.method==='GET'){
    const other=Number(url.searchParams.get('with'));
    const after=Number(url.searchParams.get('after')||0);
    if(!other||!(await areFriends(env,me.id,other)))return json({error:'لازم تبقوا أصدقاء الأول'},403);
    let results;
    if(after>0){
     ({results}=await env.DB.prepare('SELECT * FROM messages WHERE id>? AND ((sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?)) ORDER BY id LIMIT 100').bind(after,me.id,other,other,me.id).all());
    }else{
     ({results}=await env.DB.prepare('SELECT * FROM messages WHERE (sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?) ORDER BY id DESC LIMIT 100').bind(me.id,other,other,me.id).all());
     results.reverse();
    }
    await env.DB.prepare('UPDATE messages SET is_read=1 WHERE sender_id=? AND receiver_id=? AND is_read=0').bind(other,me.id).run();
    return json({messages:results});
   }
   if(path==='/api/messages'&&req.method==='POST'){
    const {receiver_id,text}=await req.json();
    const receiverId=Number(receiver_id);
    if(!receiverId||!text?.trim())return json({error:'الرسالة فاضية'},400);
    if(!(await areFriends(env,me.id,receiverId)))return json({error:'لازم تبقوا أصدقاء الأول'},403);
    const r=await env.DB.prepare('INSERT INTO messages(sender_id,receiver_id,text) VALUES(?,?,?)').bind(me.id,receiverId,text.trim()).run();
    const message={id:r.meta.last_row_id,sender_id:me.id,receiver_id:receiverId,text:text.trim(),is_read:0};
    const roomId=env.CHAT_ROOM.idFromName(Math.min(me.id,receiverId)+'_'+Math.max(me.id,receiverId));
    const broadcastPromise=env.CHAT_ROOM.get(roomId).fetch('https://chat/broadcast',{method:'POST',body:JSON.stringify(message)}).catch(()=>{});
    const pushPromise=sendPush(env,receiverId,{title:me.name||me.username,body:text.trim(),url:'/chat.html'},url.origin);
    if(ctx&&ctx.waitUntil)ctx.waitUntil(Promise.all([pushPromise,broadcastPromise]));else await Promise.all([pushPromise,broadcastPromise]);
    return json({ok:true,id:r.meta.last_row_id});
   }
   if(path==='/api/logout'&&req.method==='POST'){
    await env.DB.prepare('DELETE FROM sessions WHERE token=?').bind(me.token).run();
    await env.DB.prepare('UPDATE users SET is_online=0,last_seen=CURRENT_TIMESTAMP WHERE id=?').bind(me.id).run();
    return json({ok:true});
   }
   return json({error:'مش موجود'},404);
  }
  return env.ASSETS.fetch(req);
 }
};

export class ChatRoom{
 constructor(state,env){
  this.state=state;
 }
 async fetch(req){
  const url=new URL(req.url);
  if(url.pathname==='/broadcast'&&req.method==='POST'){
   const message=await req.json();
   const data=JSON.stringify({type:'message',message});
   for(const ws of this.state.getWebSockets()){
    try{ws.send(data);}catch(e){}
   }
   return new Response('ok');
  }
  if(req.headers.get('Upgrade')!=='websocket')return new Response('Expected websocket',{status:426});
  const pair=new WebSocketPair();
  const client=pair[0],server=pair[1];
  this.state.acceptWebSocket(server);
  return new Response(null,{status:101,webSocket:client});
 }
 async webSocketMessage(ws,message){}
 async webSocketClose(ws){
  try{ws.close();}catch(e){}
 }
 async webSocketError(ws){
  try{ws.close();}catch(e){}
 }
}
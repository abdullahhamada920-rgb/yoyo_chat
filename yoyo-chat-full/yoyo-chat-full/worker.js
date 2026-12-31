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
 const token=(req.headers.get('Authorization')||'').replace('Bearer ','');
 if(!token)return null;
 return await env.DB.prepare('SELECT users.id,users.username,users.name,sessions.token FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.token=?').bind(token).first();
}
async function areFriends(env,userId,friendId){
 return await env.DB.prepare('SELECT 1 AS ok FROM friends WHERE user_id=? AND friend_id=?').bind(userId,friendId).first();
}
export default{
 async fetch(req,env){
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
   if(path==='/api/me'){
    const user=await env.DB.prepare('SELECT id,username,name,avatar,is_online FROM users WHERE id=?').bind(me.id).first();
    return json({user:{...user,handle:'@yoyo_'+user.username}});
   }
   if(path==='/api/avatar'&&req.method==='POST'){
    const {avatar}=await req.json();
    if(avatar&&!String(avatar).startsWith('data:image/'))return json({error:'دي مش صورة'},400);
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
    const {results}=await env.DB.prepare('SELECT users.id,users.username,users.name,users.avatar,users.is_online FROM friends JOIN users ON users.id=friends.friend_id WHERE friends.user_id=? ORDER BY users.name').bind(me.id).all();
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
   if(path==='/api/messages'&&req.method==='GET'){
    const other=Number(url.searchParams.get('with'));
    if(!other||!(await areFriends(env,me.id,other)))return json({error:'لازم تبقوا أصدقاء الأول'},403);
    const {results}=await env.DB.prepare('SELECT * FROM messages WHERE (sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?) ORDER BY id').bind(me.id,other,other,me.id).all();
    await env.DB.prepare('UPDATE messages SET is_read=1 WHERE sender_id=? AND receiver_id=?').bind(other,me.id).run();
    return json({messages:results});
   }
   if(path==='/api/messages'&&req.method==='POST'){
    const {receiver_id,text}=await req.json();
    const receiverId=Number(receiver_id);
    if(!receiverId||!text?.trim())return json({error:'الرسالة فاضية'},400);
    if(!(await areFriends(env,me.id,receiverId)))return json({error:'لازم تبقوا أصدقاء الأول'},403);
    const r=await env.DB.prepare('INSERT INTO messages(sender_id,receiver_id,text) VALUES(?,?,?)').bind(me.id,receiverId,text.trim()).run();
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

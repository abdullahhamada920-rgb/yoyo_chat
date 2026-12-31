
async function hash(password,salt){
 const data=new TextEncoder().encode(salt+password);
 const buf=await crypto.subtle.digest('SHA-256',data);
 return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}})}
async function auth(req,env){
 const token=(req.headers.get('Authorization')||'').replace('Bearer ','');
 if(!token)return null;
 return await env.DB.prepare('SELECT users.id,users.username,users.name FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.token=?').bind(token).first();
}
export default{
 async fetch(req,env){
  const url=new URL(req.url),path=url.pathname;
  if(path.startsWith('/api/')){
   if(path==='/api/register'&&req.method==='POST'){
    const {username,name,password}=await req.json();
    if(!username||!password)return json({error:'username and password required'},400);
    const salt=crypto.randomUUID(),password_hash=await hash(password,salt);
    try{
     const r=await env.DB.prepare('INSERT INTO users(username,name,password_hash,salt) VALUES(?,?,?,?)').bind(username,name||username,password_hash,salt).run();
     return json({ok:true,id:r.meta.last_row_id});
    }catch(e){return json({error:'username already exists'},409)}
   }
   if(path==='/api/login'&&req.method==='POST'){
    const {username,password}=await req.json();
    const user=await env.DB.prepare('SELECT * FROM users WHERE username=?').bind(username).first();
    if(!user||await hash(password,user.salt)!==user.password_hash)return json({error:'wrong username or password'},401);
    const token=crypto.randomUUID()+crypto.randomUUID();
    await env.DB.prepare('INSERT INTO sessions(token,user_id) VALUES(?,?)').bind(token,user.id).run();
    await env.DB.prepare('UPDATE users SET is_online=1 WHERE id=?').bind(user.id).run();
    return json({token,user:{id:user.id,username:user.username,name:user.name}});
   }
   const me=await auth(req,env);
   if(!me)return json({error:'login first'},401);
   if(path==='/api/users'){
    const {results}=await env.DB.prepare('SELECT id,username,name,is_online,last_seen FROM users WHERE id<>? ORDER BY name').bind(me.id).all();
    return json({me,users:results});
   }
   if(path==='/api/messages'&&req.method==='GET'){
    const other=Number(url.searchParams.get('with'));
    const {results}=await env.DB.prepare('SELECT * FROM messages WHERE (sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?) ORDER BY id').bind(me.id,other,other,me.id).all();
    await env.DB.prepare('UPDATE messages SET is_read=1 WHERE sender_id=? AND receiver_id=?').bind(other,me.id).run();
    return json({messages:results});
   }
   if(path==='/api/messages'&&req.method==='POST'){
    const {receiver_id,text}=await req.json();
    if(!receiver_id||!text?.trim())return json({error:'empty message'},400);
    const r=await env.DB.prepare('INSERT INTO messages(sender_id,receiver_id,text) VALUES(?,?,?)').bind(me.id,receiver_id,text.trim()).run();
    return json({ok:true,id:r.meta.last_row_id});
   }

   if(path==='/api/me'){
    const user=await env.DB.prepare('SELECT id,username,name,avatar,is_online FROM users WHERE id=?').bind(me.id).first();
    return json({user:{...user,handle:'@yoyo_'+user.username}});
   }
   if(path==='/api/avatar'&&req.method==='POST'){
    const {avatar}=await req.json();
    if(avatar&&avatar.length>300000)return json({error:'image too large'},413);
    await env.DB.prepare('UPDATE users SET avatar=? WHERE id=?').bind(avatar||null,me.id).run();
    return json({ok:true});
   }
   if(path==='/api/search'){
    const q='%'+(url.searchParams.get('q')||'').replace('@yoyo_','')+'%';
    const {results}=await env.DB.prepare("SELECT id,username,name,avatar,is_online FROM users WHERE id<>? AND (username LIKE ? OR name LIKE ?) ORDER BY name LIMIT 20").bind(me.id,q,q).all();
    return json({users:results.map(u=>({...u,handle:'@yoyo_'+u.username}))});
   }
   if(path==='/api/friends'){
    const {results}=await env.DB.prepare('SELECT users.id,users.username,users.name,users.avatar,users.is_online FROM friends JOIN users ON users.id=friends.friend_id WHERE friends.user_id=? ORDER BY users.name').bind(me.id).all();
    return json({friends:results.map(u=>({...u,handle:'@yoyo_'+u.username}))});
   }
   if(path==='/api/requests'&&req.method==='GET'){
    const {results}=await env.DB.prepare("SELECT friend_requests.id,users.id AS user_id,users.username,users.name,users.avatar FROM friend_requests JOIN users ON users.id=friend_requests.sender_id WHERE friend_requests.receiver_id=? AND friend_requests.status='pending'").bind(me.id).all();
    return json({requests:results});
   }
   if(path==='/api/requests'&&req.method==='POST'){
    const {receiver_id}=await req.json();
    if(!receiver_id||receiver_id===me.id)return json({error:'invalid user'},400);
    try{await env.DB.prepare('INSERT INTO friend_requests(sender_id,receiver_id) VALUES(?,?)').bind(me.id,receiver_id).run();}
    catch(e){return json({error:'request already sent'},409)}
    return json({ok:true});
   }
   if(path==='/api/requests/accept'&&req.method==='POST'){
    const {id}=await req.json();
    const r=await env.DB.prepare("SELECT * FROM friend_requests WHERE id=? AND receiver_id=? AND status='pending'").bind(id,me.id).first();
    if(!r)return json({error:'request not found'},404);
    await env.DB.prepare("UPDATE friend_requests SET status='accepted' WHERE id=?").bind(id).run();
    await env.DB.prepare('INSERT OR IGNORE INTO friends(user_id,friend_id) VALUES(?,?),(?,?)').bind(me.id,r.sender_id,r.sender_id,me.id).run();
    return json({ok:true});
   }
   if(path==='/api/requests/reject'&&req.method==='POST'){
    const {id}=await req.json();
    await env.DB.prepare("UPDATE friend_requests SET status='rejected' WHERE id=? AND receiver_id=?").bind(id,me.id).run();
    return json({ok:true});
   }
   if(path==='/api/logout'&&req.method==='POST'){
    await env.DB.prepare('UPDATE users SET is_online=0,last_seen=CURRENT_TIMESTAMP WHERE id=?').bind(me.id).run();
    return json({ok:true});
   }
   return json({error:'not found'},404);
  }
  return env.ASSETS.fetch(req);
 }
};

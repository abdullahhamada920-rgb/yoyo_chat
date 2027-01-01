const token=()=>localStorage.getItem('yoyo_token');
async function api(path,options={}){
 const r=await fetch(path,{...options,headers:{'Content-Type':'application/json','Authorization':'Bearer '+token(),...(options.headers||{})}});
 const data=await r.json().catch(()=>({}));
 if(!r.ok)throw new Error(data.error||'حصلت مشكلة');
 return data;
}
const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const cleanUsername=value=>String(value||'').trim().toLowerCase().replace(/^@?yoyo_/,'').replace(/\s+/g,'_');
async function sendRequestToUsername(username){
 const clean=cleanUsername(username);
 const me=JSON.parse(localStorage.getItem('yoyo_user')||'{}');
 if(!clean||clean===cleanUsername(me.username))return;
 const {users}=await api('/api/search?q='+encodeURIComponent(clean));
 const user=users.find(u=>cleanUsername(u.username)===clean);
 if(!user)throw new Error('المستخدم اللي في الـ QR مش موجود');
 await api('/api/requests',{method:'POST',body:JSON.stringify({receiver_id:user.id})});
}
function urlB64ToUint8Array(base64String){
 const padding='='.repeat((4-base64String.length%4)%4);
 const base64=(base64String+padding).replace(/-/g,'+').replace(/_/g,'/');
 const raw=atob(base64);
 return Uint8Array.from(raw,ch=>ch.charCodeAt(0));
}
async function subscribePush(showAlert=false){
 try{
  if(!token())return false;
  if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window)){
   if(showAlert)alert('المتصفح ده مش بيدعم الإشعارات، ثبّت YoYo على الشاشة الرئيسية وجرب تاني');
   return false;
  }
  let permission=Notification.permission;
  if(permission==='default'&&showAlert)permission=await Notification.requestPermission();
  if(permission!=='granted'){
   if(showAlert)alert('لازم تسمح بالإشعارات عشان توصلك الرسايل');
   return false;
  }
  const registration=await navigator.serviceWorker.ready;
  const {publicKey}=await api('/api/push/public-key');
  let subscription=await registration.pushManager.getSubscription();
  if(!subscription){
   subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlB64ToUint8Array(publicKey)});
  }
  await api('/api/push/subscribe',{method:'POST',body:JSON.stringify(subscription.toJSON())});
  if(showAlert)alert('اتفعلت الإشعارات !!');
  return true;
 }catch(err){
  if(showAlert)alert(err.message||'مش عارف أفعل الإشعارات');
  return false;
 }
}
const pushBtn=document.getElementById('pushBtn');
if(pushBtn)pushBtn.onclick=()=>subscribePush(true);
if(token()&&'Notification' in window&&Notification.permission==='granted')subscribePush(false);
const loginForm=document.getElementById('loginForm');
if(loginForm){
 const addUser=cleanUsername(new URLSearchParams(location.search).get('add')||'');
 const addNote=document.getElementById('addNote');
 if(addUser&&addNote)addNote.textContent='بعد ما تدخل هنبعت طلب صداقة لـ @yoyo_'+addUser;
 if(addUser&&token()){
  sendRequestToUsername(addUser).then(()=>{alert('اتبعت طلب الصداقة !!');location.href='chat.html';}).catch(err=>{
   if(err.message==='سجل دخول الأول'){localStorage.removeItem('yoyo_token');localStorage.removeItem('yoyo_user');}
   else{alert(err.message);location.href='chat.html';}
  });
 }
 loginForm.onsubmit=async e=>{
  e.preventDefault();
  const username=cleanUsername(document.getElementById('username').value);
  const password=document.getElementById('password').value;
  try{
   let data;
   try{data=await api('/api/login',{method:'POST',body:JSON.stringify({username,password})});}
   catch(_){
    await api('/api/register',{method:'POST',body:JSON.stringify({username,password})});
    data=await api('/api/login',{method:'POST',body:JSON.stringify({username,password})});
   }
   localStorage.setItem('yoyo_token',data.token);
   localStorage.setItem('yoyo_user',JSON.stringify(data.user));
   if(addUser){
    try{await sendRequestToUsername(addUser);alert('اتبعت طلب الصداقة !!');}
    catch(err){alert(err.message);}
   }
   location.href='chat.html';
  }catch(err){alert(err.message);}
 };
}
async function loadMe(){
 const {user}=await api('/api/me');
 document.getElementById('myName').textContent=user.name||user.username;
 document.getElementById('myHandle').textContent=user.handle;
 document.getElementById('myAvatar').src=user.avatar||'yoyo.png';
 const qr=document.getElementById('qr');
 qr.innerHTML='';
 new QRCode(qr,{text:location.origin+'/login.html?add='+encodeURIComponent(user.username),width:150,height:150,colorDark:'#023b67',colorLight:'#ffffff'});
}
const avatarInput=document.getElementById('avatarInput');
if(document.getElementById('qr')){
 if(!token())location.href='login.html';
 else loadMe().catch(err=>alert(err.message));
}
if(avatarInput){
 avatarInput.onchange=e=>{
  const file=e.target.files[0];
  if(!file)return;
  const img=new Image();
  const objectUrl=URL.createObjectURL(file);
  img.onload=async()=>{
   try{
    const size=256,canvas=document.createElement('canvas');
    canvas.width=size;canvas.height=size;
    const side=Math.min(img.width,img.height);
    const sx=(img.width-side)/2,sy=(img.height-side)/2;
    canvas.getContext('2d').drawImage(img,sx,sy,side,side,0,0,size,size);
    const avatar=canvas.toDataURL('image/jpeg',0.82);
    await api('/api/avatar',{method:'POST',body:JSON.stringify({avatar})});
    await loadMe();
    alert('اتغيرت صورة البروفايل !!');
   }catch(err){alert(err.message);}
   URL.revokeObjectURL(objectUrl);
  };
  img.onerror=()=>{URL.revokeObjectURL(objectUrl);alert('مش عارف أقرأ الصورة دي');};
  img.src=objectUrl;
 };
}
const form=document.getElementById('form');
if(form){
 if(!token())location.href='login.html';
 const input=document.getElementById('input'),messages=document.getElementById('messages');
 const me=JSON.parse(localStorage.getItem('yoyo_user')||'{}');
 let currentUser=null;
 let friendsCache=[];
 let lastMessageId=0;
 let loadingMessages=false;
 let socket=null;
 let renderedIds=new Set();
 const person=u=>`<div class="person"><img src="${esc(u.avatar||'yoyo.png')}"><div><b>${esc(u.name||u.username)}</b><br><small dir="ltr">@yoyo_${esc(u.username)}</small> ${u.is_online?'🟢':''}</div>${u.unread?`<span class="unread-badge">${u.unread}</span>`:''}`;
 document.getElementById('search').oninput=async e=>{
  const q=e.target.value.trim();
  const box=document.getElementById('results');
  if(!q){box.innerHTML='';return;}
  try{
   const {users}=await api('/api/search?q='+encodeURIComponent(q));
   box.innerHTML=users.length?users.map(u=>person(u)+`<button onclick="sendRequest(${u.id})">إضافة +</button></div>`).join(''):'<p>مفيش حد بالاسم ده</p>';
  }catch(err){box.innerHTML='<p>'+esc(err.message)+'</p>';}
 };
 window.sendRequest=async id=>{
  try{
   await api('/api/requests',{method:'POST',body:JSON.stringify({receiver_id:id})});
   alert('اتبعت طلب الصداقة !!');
   document.getElementById('search').value='';
   document.getElementById('results').innerHTML='';
  }catch(err){alert(err.message);}
 };
 async function loadRequests(){
  const {requests}=await api('/api/requests');
  document.getElementById('requests').innerHTML=requests.length?requests.map(r=>person(r)+`<button onclick="acceptReq(${r.id})">قبول</button><button onclick="rejectReq(${r.id})" style="background:#023b67">رفض</button></div>`).join(''):'<small>مفيش طلبات</small>';
 }
 window.acceptReq=async id=>{
  try{await api('/api/requests/accept',{method:'POST',body:JSON.stringify({id})});await loadRequests();await loadFriends();}
  catch(err){alert(err.message);}
 };
 window.rejectReq=async id=>{
  try{await api('/api/requests/reject',{method:'POST',body:JSON.stringify({id})});await loadRequests();}
  catch(err){alert(err.message);}
 };
 async function loadFriends(){
  const {friends}=await api('/api/friends');
  friendsCache=friends;
  document.getElementById('friends').innerHTML=friends.length?friends.map(u=>person(u)+`<button onclick="openChat(${u.id})">شات</button></div>`).join(''):'لسه معندكش أصدقاء، دور على حد وضيفه';
 }
 function appendMessage(m){
  if(renderedIds.has(m.id))return;
  renderedIds.add(m.id);
  if(m.id>lastMessageId)lastMessageId=m.id;
  messages.insertAdjacentHTML('beforeend',`<div class="msg ${m.sender_id===me.id?'me':''}">${esc(m.text)} ${m.sender_id===me.id?`<span class="${m.is_read?'read':'unread'}">!!</span>`:''}</div>`);
  messages.scrollTop=messages.scrollHeight;
 }
 function connectSocket(){
  if(socket){try{socket.close();}catch(e){} socket=null;}
  if(!currentUser)return;
  const proto=location.protocol==='https:'?'wss:':'ws:';
  const ws=new WebSocket(proto+'//'+location.host+'/api/ws?with='+currentUser+'&token='+encodeURIComponent(token()));
  socket=ws;
  ws.onmessage=e=>{
   try{
    const data=JSON.parse(e.data);
    if(data.type==='message'&&data.message&&(data.message.sender_id===currentUser||data.message.receiver_id===currentUser)){
     appendMessage(data.message);
    }
   }catch(err){}
  };
  ws.onclose=()=>{
   if(socket===ws)socket=null;
   if(currentUser){
    setTimeout(()=>{if(currentUser){loadMessages().catch(()=>{});connectSocket();}},3000);
   }
  };
 }
 window.openChat=async id=>{
  currentUser=id;
  lastMessageId=0;
  renderedIds=new Set();
  messages.innerHTML='';
  const friend=friendsCache.find(u=>u.id===id);
  document.getElementById('chatWith').textContent=friend?(friend.name||friend.username):'';
  document.body.classList.add('chat-open');
  await loadMessages();
  connectSocket();
 };
 document.getElementById('backBtn').onclick=()=>{
  document.body.classList.remove('chat-open');
  currentUser=null;
  if(socket){try{socket.close();}catch(e){} socket=null;}
 };
 async function loadMessages(){
  if(!currentUser||loadingMessages)return;
  loadingMessages=true;
  try{
   const data=await api('/api/messages?with='+currentUser+'&after='+lastMessageId);
   data.messages.forEach(appendMessage);
  }finally{
   loadingMessages=false;
  }
 }
 form.onsubmit=async e=>{
  e.preventDefault();
  if(!currentUser)return alert('اختار صديق من القايمة الأول');
  if(!input.value.trim())return;
  try{
   await api('/api/messages',{method:'POST',body:JSON.stringify({receiver_id:currentUser,text:input.value})});
   input.value='';
   await loadMessages();
  }catch(err){alert(err.message);}
 };
 loadRequests().catch(()=>{});
 loadFriends().catch(()=>{});
 setInterval(()=>{loadMessages().catch(()=>{});},30000);
 setInterval(()=>{loadRequests().catch(()=>{});loadFriends().catch(()=>{});},15000);
}
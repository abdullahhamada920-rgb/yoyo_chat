
const token=()=>localStorage.getItem('yoyo_token');
async function api(path,options={}){
 const r=await fetch(path,{...options,headers:{'Content-Type':'application/json','Authorization':'Bearer '+token(),...(options.headers||{})}});
 const data=await r.json().catch(()=>({}));
 if(!r.ok)throw new Error(data.error||'error');
 return data;
}
const loginForm=document.getElementById('loginForm');
if(loginForm){
 loginForm.onsubmit=async e=>{
  e.preventDefault();
  const username=document.getElementById('username').value.trim();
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
   location.href='chat.html';
  }catch(err){alert(err.message);}
 };
}

const form=document.getElementById('form');
if(form){
 if(!token())location.href='login.html';
 const input=document.getElementById('input'),messages=document.getElementById('messages');
 const me=JSON.parse(localStorage.getItem('yoyo_user')||'{}');
 let currentUser=null;
 const person=u=>`<div class="person"><img src="${u.avatar||'yoyo.png'}"><div><b>${u.name||u.username}</b><br><small>@yoyo_${u.username} ${u.is_online?'🟢':''}</small></div>`;
 async function loadMe(){
  const {user}=await api('/api/me');
  document.getElementById('myName').textContent=user.name||user.username;
  document.getElementById('myHandle').textContent=user.handle;
  if(user.avatar)document.getElementById('myAvatar').src=user.avatar;
  document.getElementById('qr').innerHTML='';
  new QRCode(document.getElementById('qr'),{text:location.origin+'/login.html?add='+user.username,width:150,height:150,colorDark:'#023b67',colorLight:'#ffffff'});
 }
 document.getElementById('avatarInput').onchange=e=>{
  const file=e.target.files[0];if(!file)return;
  const reader=new FileReader();
  reader.onload=async()=>{await api('/api/avatar',{method:'POST',body:JSON.stringify({avatar:reader.result})});loadMe();};
  reader.readAsDataURL(file);
 };
 document.getElementById('search').oninput=async e=>{
  const q=e.target.value.trim();
  const box=document.getElementById('results');
  if(!q){box.innerHTML='';return;}
  const {users}=await api('/api/search?q='+encodeURIComponent(q));
  box.innerHTML=users.length?users.map(u=>person(u)+`<button onclick="sendRequest(${u.id})">إضافة +</button></div>`).join(''):'<p>مفيش حد بالاسم ده</p>';
 };
 window.sendRequest=async id=>{try{await api('/api/requests',{method:'POST',body:JSON.stringify({receiver_id:id})});alert('اتبعت طلب الصداقة !!');}catch(e){alert(e.message);}};
 async function loadRequests(){
  const {requests}=await api('/api/requests');
  document.getElementById('requests').innerHTML=requests.length?requests.map(r=>person(r)+`<button onclick="acceptReq(${r.id})">قبول</button><button onclick="rejectReq(${r.id})" style="background:#023b67">رفض</button></div>`).join(''):'<small>مفيش طلبات</small>';
 }
 window.acceptReq=async id=>{await api('/api/requests/accept',{method:'POST',body:JSON.stringify({id})});loadRequests();loadFriends();};
 window.rejectReq=async id=>{await api('/api/requests/reject',{method:'POST',body:JSON.stringify({id})});loadRequests();};
 async function loadFriends(){
  const {friends}=await api('/api/friends');
  document.getElementById('friends').innerHTML=friends.length?friends.map(u=>person(u)+`<button onclick="openChat(${u.id})">شات</button></div>`).join(''):'لسه معندكش أصدقاء، دور على حد وضيفه';
 }
 window.openChat=async id=>{currentUser=id;await loadMessages();};
 async function loadMessages(){
  if(!currentUser)return;
  const data=await api('/api/messages?with='+currentUser);
  messages.innerHTML=data.messages.map(m=>`<div class="msg ${m.sender_id===me.id?'me':''}">${m.text} ${m.sender_id===me.id?'<span class="read">!!</span>':''}</div>`).join('');
  messages.scrollTop=messages.scrollHeight;
 }
 form.onsubmit=async e=>{
  e.preventDefault();
  if(!currentUser)return alert('اختار صديق من القايمة الأول');
  if(!input.value.trim())return;
  await api('/api/messages',{method:'POST',body:JSON.stringify({receiver_id:currentUser,text:input.value})});
  input.value='';await loadMessages();
 };
 loadMe().catch(e=>alert(e.message));loadRequests().catch(()=>{});loadFriends().catch(()=>{});
 setInterval(()=>{loadRequests().catch(()=>{});loadFriends().catch(()=>{});loadMessages().catch(()=>{});},3000);
}

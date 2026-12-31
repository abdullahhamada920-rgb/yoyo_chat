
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
 async function loadUsers(){
  const data=await api('/api/users');
  const box=document.querySelector('.empty');
  if(!data.users.length){box.innerHTML='لا يوجد مستخدمون بعد<br>ابعت اللينك لصحابك يسجلوا';return;}
  box.innerHTML=data.users.map(u=>`<button class="btn outline" style="display:block;width:100%;margin:8px 0" onclick="openChat(${u.id},'${u.username}')">${u.username} ${u.is_online?'🟢':''}</button>`).join('');
 }
 window.openChat=async(id,name)=>{currentUser=id;await loadMessages();};
 async function loadMessages(){
  if(!currentUser)return;
  const data=await api('/api/messages?with='+currentUser);
  messages.innerHTML=data.messages.map(m=>`<div class="msg ${m.sender_id===me.id?'me':''}">${m.text} ${m.sender_id===me.id?'<span class="read">!!</span>':''}</div>`).join('');
  messages.scrollTop=messages.scrollHeight;
 }
 form.onsubmit=async e=>{
  e.preventDefault();
  if(!currentUser)return alert('اختار حد من القايمة الأول');
  if(!input.value.trim())return;
  await api('/api/messages',{method:'POST',body:JSON.stringify({receiver_id:currentUser,text:input.value})});
  input.value='';await loadMessages();
 };
 loadUsers().catch(e=>alert(e.message));
 setInterval(()=>{loadUsers().catch(()=>{});loadMessages().catch(()=>{});},3000);
}

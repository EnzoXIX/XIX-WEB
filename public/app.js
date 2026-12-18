const chat=document.querySelector('#chat'), msg=document.querySelector('#msg'), send=document.querySelector('#send'), status=document.querySelector('#status'), reset=document.querySelector('#reset');
let history=[];
function show(role,content){const a=document.createElement('article');a.textContent=role+' :\\n'+content;chat.append(a);}
document.querySelector('#form').onsubmit=async e=>{
 e.preventDefault(); const message=msg.value.trim();if(!message)return;
 send.disabled=true;reset.disabled=true;show('Toi',message);msg.value='';status.textContent='Réponse en cours…';
 try{const r=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message,history})});const d=await r.json();if(!r.ok)throw Error(d.error);show('XIX',d.answer);history.push({role:'user',content:message},{role:'assistant',content:d.answer});history=history.slice(-8);status.textContent='Modèle : '+d.model;}
 catch(e){status.textContent=e.message;}finally{send.disabled=false;reset.disabled=false;}
};
reset.onclick=()=>{history=[];chat.replaceChildren();status.textContent='Nouvelle discussion';};

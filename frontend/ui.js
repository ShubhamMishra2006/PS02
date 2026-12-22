import {icons} from './icons.js';
export const $=(q,root=document)=>root.querySelector(q);
export const main=$('main'),modal=$('dialog');
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const icon=(n,s=18)=>`<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[n]}</svg>`;
export const initials=name=>esc(name.replace(/^Dr\. /,'').split(/\s+/).map(w=>w[0]).slice(0,2).join('').toUpperCase());
export const date=ms=>new Date(ms).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'});
export const select=(id,label,values,initial='')=>`<div class="select"><select aria-label="${esc(label)}" id="${id}">
  ${values.map(([v,t])=>`<option value="${esc(v)}" ${String(v)===String(initial)?'selected':''}>${esc(t)}</option>`).join('')}
  </select>${icon('ChevronDown',16)}</div>`;
export const search=(id,text,init='')=>`<div class="field">${icon('Search')}<input type="search" id="${id}" value="${esc(init)}" placeholder="${esc(text)}" aria-label="${esc(text)}"></div>`;
export const blank=(title,text,name='Inbox')=>`<div class="empty">${icon(name,30)}<h3>${esc(title)}</h3><p>${esc(text)}</p></div>`;
export const link=id=>'/api/judge/files/'+id;
export function dialog(title,html,wide=false) {
  modal.className=wide?'wide':'';
  modal.innerHTML=`<div class="row between"><h2 id="modal-title">${esc(title)}</h2><button class="plain square" aria-label="Close" id="close">${icon('X',22)}</button></div>`+html;
  $('#close').onclick=()=>modal.close();
  if(!modal.open)modal.showModal();
}
modal.addEventListener('close',()=>{modal.innerHTML='';modal.onkeydown=null});
let timer;
export function toast(text) {
  const box=$('#toast');
  box.textContent=text;box.hidden=false;
  clearTimeout(timer);timer=setTimeout(()=>box.hidden=true,4800);
}
export async function api(path,body) {
  const options=body?{method:'POST',headers:{'Content-Type':'application/json','X-Portal':'1'},body:JSON.stringify(body)}:{};
  let res;
  try {res=await fetch('/api/'+path,options);}
  catch {throw Error('Connection lost. Check the server and try again.');}
  if(res.status===401 && !path.startsWith('auth/')) {
    location.replace('/');throw Error('Session ended. Please sign in again.');
  }
  const data=await res.json();
  if(!res.ok)throw Error(data.error||'Request failed. Try again.');
  return data;
}
export async function busy(button,fn,target=null) {
  if(button.disabled)return;
  button.disabled=true;
  if(target)target.textContent='';
  try{await fn()}catch(e){if(target)target.textContent=e.message;else toast(e.message)}
  finally{button.disabled=false}
}

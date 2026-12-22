import {$,main,modal,dialog,esc,icon,blank,busy,toast} from './ui.js';
export const all=(q,root=main)=>[...root.querySelectorAll(q)];
export const time=(v,kind='full')=>new Date(v).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',
  ...({'full':{dateStyle:'medium',timeStyle:'short'},date:{weekday:'short',day:'numeric',month:'short'},clock:{timeStyle:'short'}}[kind])});
export const chip=s=>`<span class="chip ${['Scheduled','Completed','Submitted','sent','Synced','Frozen','Received'].includes(s)?'good':['Failed','failed','Discrepancy','Team absent','Cancelled'].includes(s)?'bad':['Pending sync','Draft','Pending','Reopened','Missing','pending'].includes(s)?'wait':''}">${esc(s)}</span>`;
export const stats=rows=>`<div class="stats">${rows.map(([title,n,i])=>`<div class="panel row"><span class="symbol">${icon(i,21)}</span><div><b>${esc(n)}</b><small>${title}</small></div></div>`).join('')}</div>`;
export const heading=(title,above,actions='')=>{
  document.title=title+' · TechFiesta ’27';
  return `<div class="heading row between"><div><div class="eyebrow"><i></i>${esc(above)}</div><h1>${esc(title)}</h1></div><div class="flex">${actions}</div></div>`;
};
export const table=(columns,body,empty='Nothing to show',hint='Try a different filter.')=>body?
  `<div class="tableBox panel"><table><thead><tr>${columns.map(c=>`<th>${c}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`:blank(empty,hint);
export const field=(name,title,type,value,more='')=>`<label class="label">${title}<input name="${name}" type="${type}" value="${esc(value)}" ${more}></label>`;
export function confirmBox(title,html,label,fn){
  dialog(title,html+`<div class="error" role="alert"></div><div class="flex end air"><button class="outline" id="back">Back</button><button class="primary" id="yes">${label}</button></div>`);
  $('#back').onclick=()=>modal.close();
  $('#yes').onclick=e=>busy(e.currentTarget,async()=>{await fn();if(modal.open)modal.close()},$('.error',modal));
}
export const action=(id,fn)=>{const el=$(id);if(el)el.onclick=()=>busy(el,fn)};
export function bind(q,fn,root=main){all(q,root).forEach(el=>el.onclick=()=>busy(el,()=>fn(el)))}
export const opt=values=>values.map(t=>[t,t]);

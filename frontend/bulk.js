import {$,modal,dialog,api,busy,esc,toast,select,icon} from './ui.js';
import {time,all} from './shared.js';

const count=n=>n+' meeting'+(n===1?'':'s');
export const selectable=m=>m.status==='Scheduled'&&['Simulated','Synced'].includes(m.sync_status)&&m.starts_at>Date.now();
export function meetingCheck(m){
  return selectable(m)?`<input type="checkbox" data-bulk-id="${m.id}" aria-label="Select ${esc(m.team)} at ${time(m.starts_at)} IST">`:'';
}
export function selectionBar(visible,reload){
  const bar=$('#bulkActions'),eligible=visible.filter(selectable);
  bar.hidden=!eligible.length;
  if(!eligible.length){bar.innerHTML='';return}
  bar.innerHTML=`<div class="flex between bulkBar">
    <div class="flex"><label class="row"><input type="checkbox" id="bulkAll">Select all (${eligible.length})</label>
    <small id="bulkCount" role="status">Upcoming meetings in this view</small></div>
    <div class="flex"><button type="button" class="outline" id="bulkMove" disabled>${icon('Clock3',16)}Reschedule</button>
    <button type="button" class="outline bulkDestructive" id="bulkCancel" disabled>Cancel bookings</button></div></div>`;
  const selectAll=$('#bulkAll'),move=$('#bulkMove'),cancel=$('#bulkCancel');
  const boxes=all('[data-bulk-id]'),selected=new Set();
  function update(){
    selectAll.indeterminate=selected.size>0&&selected.size<boxes.length;
    selectAll.checked=selected.size===boxes.length;
    move.disabled=cancel.disabled=!selected.size;
    $('#bulkCount').textContent=selected.size?selected.size+' selected':'Upcoming meetings in this view';
  }
  function toggle(box){
    const id=Number(box.dataset.bulkId);
    if(box.checked)selected.add(id);else selected.delete(id);
    box.closest('.srow,.weekBooking').classList.toggle('bulkSelected',box.checked);
  }
  selectAll.onchange=()=>{for(const box of boxes){box.checked=selectAll.checked;toggle(box)}update()};
  for(const box of boxes)box.onchange=()=>{toggle(box);update()};
  const open=action=>{
    const items=eligible.filter(m=>selected.has(m.id)).map(({id,revision})=>({id,revision}));
    if(items.length)configure({action,items},reload);
  };
  move.onclick=()=>open('move');cancel.onclick=()=>open('cancel');
}
function configure(request,reload){
  const moving=request.action==='move',unit=request.unit||'minutes';
  const firstDate=new Date(Date.now()+86400000+19800000).toISOString().slice(0,10);
  dialog((moving?'Reschedule ':'Cancel ')+count(request.items.length),`
    <p>${moving?'Shift every selected meeting by the same amount, or choose one new date. Times are in IST.':'The reason will appear in the affected calendars and cancellation emails.'}</p>
    <form id="bulkSetup" class="stack">
      ${moving?`<label class="label">Change by${select('bulkUnit','Change by',[['minutes','Minutes'],['hours','Hours'],['date','New date']],unit)}</label>
      <div class="bulkInputs" id="offsetFields">
        <label class="label">Direction${select('bulkDirection','Direction',[[1,'Later'],[-1,'Earlier']],Number(request.value)<0?-1:1)}</label>
        <label class="label"><span id="unitName">Minutes</span><input id="bulkValue" type="number" min="1" step="1" required value="${unit==='date'||!request.value?15:Math.abs(request.value)}"></label>
      </div>
      <div id="dateFields"><label class="label">New date in IST<input id="bulkDate" type="date" required value="${unit==='date'?esc(request.value):firstDate}"></label>
      <small>Each meeting keeps its original time of day and duration.</small></div>`:
      `<label class="label">Reason for cancellation<input type="text" id="bulkReason" maxlength="500" required placeholder="Why is the meeting cancelled?" value="${esc(request.reason)}"></label>`}
      <div class="error" role="alert" id="bulkError"></div>
      <div class="flex end"><button type="button" class="outline" id="bulkDismiss">Go back</button>
      <button class="primary" id="bulkPreview">Preview changes</button></div></form>`);
  const form=$('#bulkSetup');
  if(moving){
    const picker=$('#bulkUnit');
    function mode(){
      const date=picker.value==='date';
      $('#offsetFields').hidden=$('#bulkValue').disabled=date;
      $('#dateFields').hidden=$('#bulkDate').disabled=!date;
      $('#unitName').textContent=picker.value==='hours'?'Hours':'Minutes';
    }
    picker.onchange=()=>{$('#bulkValue').value=picker.value==='hours'?1:15;mode()};mode();
  }
  $('#bulkDismiss').onclick=()=>modal.close();
  form.onsubmit=e=>{
    e.preventDefault();
    const payload={action:request.action,items:request.items};
    if(moving){
      payload.unit=$('#bulkUnit').value;
      payload.value=payload.unit==='date'?$('#bulkDate').value:Number($('#bulkValue').value)*Number($('#bulkDirection').value);
    }else payload.reason=$('#bulkReason').value.trim();
    busy($('#bulkPreview'),async()=>{
      const result=await api('schedule/bulk-preview',payload);
      if(modal.open&&form.isConnected)preview(payload,result,reload);
    },$('#bulkError'));
  };
}
function preview(request,p,reload){
  const moving=request.action==='move',n=p.rows.length;
  const summary=moving?'Existing Meet links will be kept.':'All selected meetings will be cancelled.';
  const ordered=[...p.rows].sort((a,b)=>b.issues.length-a.issues.length||Number(!!b.manual)-Number(!!a.manual));
  const dateFormat=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'});
  const clock=new Intl.DateTimeFormat('en-IN',{timeStyle:'short',timeZone:'Asia/Kolkata'});
  const istDay=t=>Math.floor((t+19800000)/86400000);
  const range=(a,b)=>dateFormat.format(a)+' – '+(istDay(a)===istDay(b)?clock:dateFormat).format(b);
  dialog(moving?'Review new times':'Review cancellations',`
    <div class="bulkReview">
    <p><b>${count(n)}</b> · ${p.notices} email notifications · IST</p>
    ${p.reason?`<div class="bulkAlert"><b>Reason</b> · ${esc(p.reason)}</div>`:''}
    ${p.conflicts?`<div class="bulkAlert" role="alert">${count(p.conflicts)} blocked. Adjust the time or selection. Nothing will change until all conflicts are resolved.</div>`:''}
    <div class="bulkList" tabindex="0" aria-label="Meeting changes">
    <div class="bulkLine bulkHead"><span>Team and judges</span><span>Current time</span><span>${moving?'Proposed time':'Action'}</span></div>
    ${ordered.map(r=>`<div class="bulkLine"><div><b>${esc(r.team)}</b><small>#${r.id} · ${esc(r.round)} · ${esc(r.judges.join(', '))}</small></div>
      <div><small class="mobileLabel">Current time</small>${range(r.from,r.end)}</div>
      <div class="${moving?'bulkNew':'bulkRed'}"><small class="mobileLabel">${moving?'Proposed time':'Action'}</small>${moving?range(r.to,r.toEnd):'Cancel booking'}</div>
      ${r.issues.length?`<div class="bulkIssue">${esc(r.issues.join(' · '))}</div>`:r.manual?`<div class="bulkManual">${esc(r.manual)} · Direct confirmation required</div>`:''}</div>`).join('')}
    </div>
    ${!p.conflicts&&p.manual?`<label class="row bulkAttest"><input type="checkbox" id="bulkDirect">I confirmed the new times directly with the teams and judges for all ${p.manual} flagged bookings.</label>`:''}
    <small>${summary} Calendar updates and email delivery run in the background after confirmation.</small>
    <div class="error" role="alert" id="bulkError"></div>
    <div class="flex end air"><button type="button" class="outline" id="bulkBack">Edit changes</button>
      ${p.conflicts?'<button class="primary" id="bulkReturn">Return to selection</button>':`<button class="${moving?'primary':'danger'}" type="button" id="bulkConfirm" ${p.manual?'disabled':''}>${moving?'Confirm reschedule':'Confirm cancellation'} (${n})</button>`}</div></div>`,true);
  modal.scrollTop=0;
  $('#bulkBack').onclick=()=>configure(request,reload);
  if(p.conflicts){$('#bulkReturn').onclick=()=>modal.close();return}
  const confirm=$('#bulkConfirm'),direct=$('#bulkDirect'),back=$('#bulkBack'),close=$('#close');
  if(direct)direct.onchange=()=>confirm.disabled=!direct.checked;
  confirm.onclick=()=>busy(confirm,async()=>{
    back.disabled=close.disabled=true;modal.oncancel=e=>e.preventDefault();
    try{
      const r=await api('schedule/bulk-apply',{...request,stamp:p.stamp,confirm:true,manual:!!direct?.checked});
      if(confirm.isConnected)modal.close();
      toast(count(r.count)+(moving?' rescheduled.':' cancelled.')+' Check Calendar and Mail & activity for progress.');
      await reload();
    }finally{back.disabled=close.disabled=false;modal.oncancel=null}
  },$('#bulkError'));
}

import {$,main,modal,api,esc,icon,select,search,blank,toast,dialog,busy} from './ui.js';
import {all,time,chip,heading,table,confirmBox,action} from './shared.js';
const get=p=>api('schedule/'+p),post=(p,b)=>api('schedule/'+p,b);
const date=ms=>new Date(ms+19800000).toISOString().slice(0,10);
const block=s=>time(s.start_at,'clock')+' – '+time(s.end_at,'clock');
const slotRows=(list,judge)=>list.map((s,i)=>`<div class="choiceLine"><span class="num">${judge?icon('Check',15):i+1}</span><div><b>${time(s.start_at,'date')}</b><small>${block(s)} IST</small></div></div>`).join('')||'<p>No available slots.</p>';
const notesLine=v=>v?`<div class="slotNote"><small>Notes for the organizer</small><div>${esc(v)}</div></div>`:'';
export function receiptContent(r,kind){
  return `<p>${kind==='judge'?'Judge availability':'Team preferences in priority order'} · ${r.slots.length} slots</p>
    <div class="choiceList">${slotRows(r.slots,kind==='judge')}</div>${notesLine(r.notes)}<small class="air">Submitted ${time(r.submitted)} IST</small>`;
}
export async function received(window,kind,id,name){
  const here=location.hash;
  const r=await get('response?window='+window+'&kind='+kind+'&id='+id);
  if(location.hash===here)dialog(name,receiptContent(r,kind));
}
export function availability({window:w,context,mine,slots},judge,reload,active){
  if(!mine)return main.insertAdjacentHTML('beforeend',blank('Your team leader manages preferences','Open Calendar for your team’s bookings.'));
  const closed=()=>w.deadline<=Date.now();
  const state=mine.request?.state,approved=state==='Approved',waiting=state==='Pending';
  const locked=!!mine.submitted&&!approved;
  const selected=mine.slots.map(s=>s.id),byId=new Map(slots.map(s=>[s.id,s]));
  const current=()=>selected.map(id=>byId.get(id));
  const info=`<div class="callout flex between"><div><b>${esc(context)||'No assignments yet'}</b>
    <small>${closed()?'Closed':'Respond by'} · ${time(w.deadline)} IST · ${w.slot_minutes} min per meeting</small></div>
    ${chip(closed()?'Closed':waiting?'Pending':approved?'Approved':locked?'Submitted':'Open')}</div>`;
  main.insertAdjacentHTML('beforeend',info);
  if(locked||closed()){
    const explanation=closed()?'The deadline has passed.':waiting?'Your request is with the admin. This page will update when they decide.':
      state==='Rejected'?'The admin declined your request. Your submitted times are unchanged.':
      'Your response is locked. An admin can allow one more submission before the deadline.';
    main.insertAdjacentHTML('beforeend',`<div class="fill"><section class="panel section">
      <h2>${mine.submitted?'Submitted slots':'Form closed'}</h2>
      ${mine.submitted?receiptContent({...mine,slots:current()},judge?'judge':'team'):'<p>No response was submitted.</p>'}</section>
      <aside class="panel section"><h2>${!closed()&&waiting?'Request pending':'Slot updates'}</h2>
      <p>${explanation}</p>
      ${closed()?'':waiting?'<button id="reloadStatus" class="outline">Check status</button>':'<button class="primary full" id="updateSlots">Update slot booking</button>'}
      <p>Check your calendar for the confirmed meeting time.</p><a href="#calendar" class="text">View calendar</a></aside></div>`);
    action('#updateSlots',()=>confirmBox('Request a slot update?',`<p>Ask the admin to unlock this form once. Your current choices stay saved until you submit a replacement.</p>`,'Send request',async()=>{
      await post('request-update',{window:w.id});toast('Slot update requested.');await reload();
    }));
    action('#reloadStatus',reload);
    if(waiting&&!closed()){
      const watch=async()=>{
        if(!active())return;
        try{
          if(!document.hidden&&!modal.open){
            const next=await get('overview?window='+w.id);
            if(active()&&(next.mine?.request?.state!==state||closed()))return reload();
          }
        }catch{}
        if(active())setTimeout(watch,10000);
      };
      setTimeout(watch,7000);
    }
    return;
  }
  main.insertAdjacentHTML('beforeend',`<div class="fill"><section class="panel section"><h2>${judge?'Available slots':'Choose preferred slots'}</h2>
    <p>${judge?'Select all the times you can attend.':'Select times in priority order. Your first choice is ranked 1. Select a time again to remove it.'} The admin confirms the final booking.</p><div id="grid"></div></section>
    <aside class="panel section sticky"><h2>Your selection</h2>${approved?'<p class="grantNotice">Approved for one update. Your previous response stays saved until you submit.</p>':''}
    <div id="ranks" class="choiceList"></div><label class="label air">Notes for the organizer<textarea id="notes" maxlength="1000">${esc(mine.notes)}</textarea></label>
    <button class="primary full air" id="respond">Preview slots</button>
    <small class="air">${mine.submitted?'Last submitted '+time(mine.submitted)+' IST':'You can submit once. Further changes need admin approval.'}</small></aside></div>`);
  const groups=Map.groupBy(slots,s=>date(s.start_at));
  $('#grid').innerHTML=[...groups.values()].map(ss=>`<h3>${time(ss[0].start_at,'date')}</h3><div class="slotGrid">${ss.map(s=>`<button data-slot="${s.id}" aria-label="${time(s.start_at)} IST"></button>`).join('')}</div>`).join('');
  const buttons=all('[data-slot]');
  function draw(){
    for(const el of buttons){
      const id=Number(el.dataset.slot),i=selected.indexOf(id);
      el.setAttribute('aria-pressed',String(i>=0));
      el.textContent=time(byId.get(id).start_at,'clock')+' '+(i<0?'+':judge?'✓':'#'+(i+1));
    }
    $('#ranks').innerHTML=selected.length?slotRows(current(),judge):'<small>No times selected.</small>';
  }
  buttons.forEach(el=>el.onclick=()=>{
    const id=Number(el.dataset.slot),i=selected.indexOf(id);
    if(i<0)selected.push(id);else selected.splice(i,1);
    draw();
  });
  draw();
  action('#respond',()=>{
    if(closed())return reload();
    if(!selected.length&&!judge)return toast('Choose at least one preferred slot.');
    const notes=$('#notes').value.trim(),items=current();
    const body={window:w.id,notes,slots:items.map(s=>({id:s.id,preferred:false})),approval:approved?mine.request.id:undefined};
    confirmBox('Preview your slots',`<p>${esc(w.name)} · ${esc(w.round)} · IST</p>
      <div class="choiceList">${items.length?slotRows(items,judge):'<p class="warning">This will tell the organizer you cannot attend any slot.</p>'}</div>
      ${notesLine(notes)}<p>Submitting locks this response. You will need admin approval to change it again. Confirmed meetings stay unchanged.</p>`,
      approved?'Submit update':'Submit slots',async()=>{
        await post('respond',body);toast('Slots submitted. Check your calendar for confirmation.');await reload();
      });
  });
}

export async function requests(active,reload){
  const list=await get('requests');
  if(!active())return;
  let role=sessionStorage.getItem('tfSlotTab')==='team'?'team':'judge';
  const pending=k=>list.filter(r=>r.kind===k&&r.state==='Pending').length;
  if(!pending(role)&&pending(role==='team'?'judge':'team'))role=role==='team'?'judge':'team';
  main.innerHTML=heading('Slot update requests','Meeting desk · IST','<button class="outline" id="refresh">'+icon('RefreshCw')+' Refresh</button>')+
    `<div class="flex gap"><div class="switch" id="requestTabs">${['judge','team'].map(k=>`<button data-kind="${k}">${k==='team'?'Teams':'Judges'} · ${pending(k)}</button>`).join('')}</div>
    <div class="grow">${search('requestSearch','Search name, email or form')}</div>
    ${select('requestFilter','Review status',[['pending','Pending'],['history','Reviewed & expired'],['all','All requests']])}</div><div id="requestRows"></div>`;
  action('#refresh',reload);
  const draw=()=>{
    const query=$('#requestSearch').value.toLowerCase(),filter=$('#requestFilter').value;
    all('[data-kind]').forEach(el=>el.setAttribute('aria-pressed',String(role===el.dataset.kind)));
    const shown=list.filter(r=>r.kind===role&&(filter==='all'||(filter==='pending')===(r.state==='Pending'))&&
      [r.name,r.form,r.requested_by].join(' ').toLowerCase().includes(query));
    $('#requestRows').innerHTML=table(['Requested by','Preference form','Requested · IST','Status','Review'],shown.map(r=>
      `<tr><td><b>${esc(r.name)}</b><small>${esc(r.requested_by)}</small></td><td>${esc(r.form)} · ${esc(r.round)}<small>Deadline ${time(r.deadline)}</small></td>
      <td>${time(r.requested_at)}</td><td>${chip(r.state)}${r.decided_by?'<small>'+esc(r.decided_by)+'</small>':''}</td>
      <td>${r.state==='Pending'?'<button class="outline" data-review="'+r.id+'">Review</button>':'—'}</td></tr>`).join(''),
      'No matching requests','Try a different tab or refresh the list.');
    all('[data-review]').forEach(el=>el.onclick=()=>busy(el,async()=>{
      const r=shown.find(x=>x.id===Number(el.dataset.review));
      const saved=await get('response?window='+r.window_id+'&kind='+role+'&id='+r.participant);
      if(!active())return;
      dialog(r.name,`<p>${esc(r.form)} · ${esc(r.round)}<br>${esc(r.requested_by)}</p>
        ${receiptContent(saved,r.kind)}<p>Approval unlocks one submission before ${time(r.deadline)} IST. Existing meetings stay scheduled.</p>
        <div role="alert" class="error"></div><div class="flex end"><button class="outline" data-state="Rejected">Reject</button><button class="primary" data-state="Approved">Approve once</button></div>`);
      for(const btn of all('[data-state]',modal))btn.onclick=()=>busy(btn,async()=>{
        const other=all('[data-state]',modal).find(b=>b!==btn);other.disabled=true;
        try{
          await post('decide',{id:r.id,state:btn.dataset.state});
          modal.close();toast('Request '+btn.dataset.state.toLowerCase()+'.');await reload();
        }finally{other.disabled=false}
      },$('.error',modal));
    }));
  };
  for(const el of all('[data-kind]'))el.onclick=()=>{role=el.dataset.kind;sessionStorage.setItem('tfSlotTab',role);draw()};
  $('#requestFilter').onchange=$('#requestSearch').oninput=draw;draw();
}

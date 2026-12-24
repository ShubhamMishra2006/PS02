import {meetingCheck,selectionBar} from './bulk.js';
import {availability,requests,received} from './slots.js';
import {$,main,modal,api,esc,icon,select,search,blank,toast,dialog,busy} from './ui.js';
import {all,time,chip,stats,heading,table,field,confirmBox,action,bind,opt} from './shared.js';
const get=path=>api('schedule/'+path),post=(path,b)=>api('schedule/'+path,b);
const day=86400000;
const date=ms=>new Date(ms+19800000).toISOString().slice(0,10);
const block=s=>time(s.start_at,'clock')+' – '+time(s.end_at,'clock');
const join=m=>m.meet_url?`<a class="gold" href="${esc(m.meet_url)}" target="_blank" rel="noopener">Join Meet ${icon('ExternalLink',15)}</a>`:'';
const status=m=>m.sync_status==='Simulated'?'Local demo':m.sync_status;
const judges=m=>esc(m.judges.map(j=>j.name).join(', '));
let viewMode='List',focusDay='',filter='',query='',roundFilter='';
export async function schedulePage(me,path,active,reload) {
  const [page,windowId,edit]=path.split('/'),admin=me.user.role==='admin',judge=me.user.role==='judge';
  if(page==='requests'&&admin)return requests(active,reload);
  if(page==='notifications'&&admin)return log(active,reload);
  const data=await get('overview'+(windowId?'?window='+Number(windowId):''));
  if(!active())return;
  const w=data.window;
  if(page==='calendar'){
    calendar(data,admin,judge,reload);
    if(data.meetings.some(m=>m.sync_status==='Pending')){
      const refresh=()=>{
        if(!active())return;
        if(modal.open||document.hidden||main.contains(document.activeElement)||$('[data-bulk-id]:checked'))setTimeout(refresh,4500);
        else reload();
      };
      setTimeout(refresh,4500);
    }
    return data.pendingForms;
  }
  const picker=data.windows.length?select('window','Window',data.windows.map(x=>[x.id,x.name+' · '+x.round]),w.id):'';
  main.innerHTML=heading(page==='plan'?(edit?'Reschedule meeting':'Schedule review'):admin?'Availability responses':judge?'Slot booking':'Preferred slot',
    'Meeting desk · IST',picker+(admin?'<button class="primary" id="create">+ Preference form</button>':''));
  if(w)$('#window').onchange=e=>location.hash=page+'/'+e.target.value+(edit?'/'+edit:'');
  action('#create',()=>newWindow(reload));
  if(!w){main.insertAdjacentHTML('beforeend',blank('No scheduling window',admin?'Create a date range to begin.':'Check again after the admin opens a window.'));return data.pendingForms}
  if(page==='plan'&&admin)return plan(data,+edit||0,active,reload);
  if(admin)return responses(data,reload);
  availability(data,judge,reload,active);
  return data.pendingForms;
}
function newWindow(reload) {
  const inDays=n=>date(Date.now()+n*day);
  confirmBox('Preference form',`<p>All times use India Standard Time. The default is 10 minutes for presenting and 5 for questions.</p>
    <form class="stack" id="windowForm">
    ${field('name','Window name','text','Project review','maxlength="70" required')}
    ${select('newRound','Round',opt(['Online','Finale']))}
    <div class="pairgrid">
    ${field('first','First date','date',inDays(3))+field('last','Last date','date',inDays(3))}
    ${field('start','Daily start','time','10:00')+field('end','Daily end','time','13:00')}
    ${field('minutes','Duration in minutes','number',15,'min="5" max="180"')+field('buffer','Buffer in minutes','number',0,'min="0" max="60"')}
    </div>${field('deadline','Respond by · IST','datetime-local',inDays(2)+'T18:00')+field('reminder','Remind before meeting (minutes, 0 disables)','number',30,'min="0" max="10080"')}
    </form>`,'Create form',async()=>{
      if(!$('#windowForm').reportValidity())throw Error('Check the date, duration and reminder fields.');
      const b=Object.fromEntries(new FormData($('#windowForm')));
      for(const k of ['minutes','buffer','reminder'])b[k]=Number(b[k]);
      const r=await post('window',{...b,round:$('#newRound').value});toast(r.count+' slots created.');location.hash='availability/'+r.id;
    });
  $('#windowForm').onsubmit=e=>e.preventDefault();
}
function responses({window:w,people,slots},reload){
  const receivedCount=people.filter(p=>p.submitted).length;
  main.insertAdjacentHTML('beforeend',stats([['Recipients',people.length,'Users'],['Received',receivedCount,'CircleCheck'],['Missing',people.length-receivedCount,'Clock3'],['Available slots',slots.length,'LayoutGrid']])+
    `<div class="callout flex between"><div><b>Respond by ${time(w.deadline)} IST</b><small>${w.slot_minutes} minutes per team · ${w.buffer} minutes between calls</small></div>
    <div class="flex"><button class="outline" id="invite">Send forms</button><button class="outline" id="remind">Remind missing</button>
    <a class="gold" href="#plan/${w.id}">Build schedule</a></div></div>
    <div class="flex gap"><div class="grow">${search('person','Search judges and teams')}</div>${select('response','Response',[['','All responses'],...opt(['Received','Missing'])])}</div><div id="people"></div>`);
  const render=()=>{
    const q=$('#person').value.toLowerCase(),s=$('#response').value;
    $('#people').innerHTML=table(['Participant','Role','Response','Last submitted · IST','Notes'],people.filter(x=>(x.name+x.email+x.domain).toLowerCase().includes(q)&&(!s||s===(x.submitted?'Received':'Missing'))).map(x=>
      `<tr><td><b>${esc(x.name)}</b><small>${esc(x.email)}</small></td><td>${x.kind==='team'?'Team lead':'Judge'}<small>${esc(x.domain)}</small></td>
      <td>${x.submitted?`<button class="chip good received" data-receipt="${x.kind}-${x.id}" aria-label="Received · ${esc(x.name)}">Received</button>`:chip('Missing')}${x.submitted?`<small>${x.count} slots</small>`:''}</td><td>${x.submitted?time(x.submitted):'—'}</td><td>${esc(x.notes)||'—'}</td></tr>`).join(''));
  };
  $('#people').onclick=e=>{
    const btn=e.target.closest('[data-receipt]');
    if(!btn)return;
    const [kind,id]=btn.dataset.receipt.split('-');
    const p=people.find(x=>x.id===Number(id)&&x.kind===kind);
    busy(btn,()=>received(w.id,kind,p.id,p.name));
  };
  const counter=$('.stats').children[1];
  counter.setAttribute('role','button');counter.tabIndex=0;counter.classList.add('received');
  counter.onclick=()=>{$('#response').value='Received';$('#person').value='';render();$('#response').focus()};
  counter.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();counter.click()}};
  render();$('#person').oninput=$('#response').onchange=render;
  for(const k of ['invite','remind'])action('#'+k,()=>confirmBox(k==='invite'?'Send personal invitations?':'Remind missing participants?',
    '<p>Each recipient signs in to their own form. Invitations are sent once per window. Reminders are limited to one per day.</p>',
    'Queue emails',async()=>{const r=await post('invite',{action:k,window:w.id});toast(r.count+' emails queued. Check Mail & activity.');await reload()}));
}
async function plan({window:w,slots},edit,active,reload){
  const rows=await get('plan?window='+w.id+'&edit='+edit);
  if(!active())return;
  const suggestions=rows.filter(t=>t.suggested),slotMap=new Map(slots.map(s=>[s.id,s]));
  main.insertAdjacentHTML('beforeend',`<div class="callout"><b>${suggestions.length} suggested · ${rows.length-suggestions.length} need attention</b>
    <small>${w.slot_minutes} minutes · ${w.buffer} minute buffer · Times in IST. Select up to 100 per batch. Clear a selection to skip a team. Missing responses require explicit confirmation.</small></div>
    <div class="flex between gap"><div class="flex"><button class="outline" id="suggest">Use suggestions</button><button class="text" id="clear">Clear choices</button></div>
    <button class="primary" id="review">Review bookings</button></div>`+table(['Team','Judges','Proposed time · IST','Checks'],rows.map(t=>
      `<tr><td><b>${esc(t.name)}</b><small>${esc(t.domain)}</small></td><td>${judges(t)||'—'}</td>
      <td>${t.absent?`<button class="outline" data-restore="${t.id}">Restore team</button>`:
        select('slot'+t.id,'Slot for '+t.name,[['','Skip team'],...(edit?[]:[['absent','Team absent']]),...t.valid.map(v=>[v.id,time(slotMap.get(v.id).start_at)])],edit||suggestions.indexOf(t)>=100?'':t.suggested)}</td>
      <td>${t.reason?`<small class="warning">${esc(t.reason)}</small>`:chip('Ready')}
      ${t.missing&&t.valid.length?`<label class="flex"><input type="checkbox" id="manual${t.id}">Confirmed directly</label>`:''}</td></tr>`).join(''),
      'No teams need scheduling','All eligible teams have a booking in this round.'));
  bind('[data-restore]',el=>confirmBox('Restore team?','<p>Return this team to schedule review without booking a time.</p>','Restore team',async()=>{
    await post('restore-team',{window:w.id,team:Number(el.dataset.restore)});await reload();
  }));
  action('#clear',()=>rows.forEach(t=>{const e=$('#slot'+t.id);if(e)e.value=''}));
  action('#suggest',()=>rows.forEach(t=>{const e=$('#slot'+t.id);if(e)e.value=suggestions.indexOf(t)>=100?'':t.suggested||''}));
  action('#review',()=>{
    const selected=rows.filter(t=>$('#slot'+t.id)?.value).map(t=>($('#slot'+t.id).value==='absent'?{team:t.id,absent:true,stamp:t.stamp}:{team:t.id,slot:+$('#slot'+t.id).value,stamp:t.stamp,manual:!!$('#manual'+t.id)?.checked}));
    if(!selected.length||selected.length>100)return toast('Choose 1–100 teams.');
    const summary=selected.map(s=>{
      const t=rows.find(x=>x.id===s.team);
      if(s.absent)return `<div class="lined"><b>${esc(t.name)} · Team absent</b><small>No time reserved or invitation sent.</small></div>`;
      if(t.missing&&!s.manual)throw Error('Confirm missing availability for '+t.name+'.');
      return `<div class="lined"><b>${esc(t.name)} · ${time(slots.find(x=>x.id===s.slot).start_at)} IST</b><small>${judges(t)}</small></div>`;
    }).join('');
    const absences=selected.filter(s=>s.absent).length;
    confirmBox(edit?'Confirm reschedule':absences?'Review schedule changes':'Review '+selected.length+' bookings',summary+
      (absences?'<p>Absent teams stay in this form for review and can be restored. Only new bookings send invitations.</p>':'<p>All team members and assigned judges will be notified.</p>'),
      edit?'Reschedule':absences?'Confirm changes':'Confirm bookings',async()=>{
        await post('book',{window:w.id,edit,rows:selected,confirm:true});
        if(absences){toast('Saved · '+absences+' marked absent.');return reload()}
        viewMode='List';query=filter=roundFilter='';location.hash='calendar';toast('Saved. Check calendar synchronization.');
      });
  });
}
function calendar({meetings,google,window:w},admin,judge,reload){
  const upcoming=meetings.filter(m=>m.ends_at>Date.now()&&['Pending sync','Scheduled'].includes(m.status));
  const today=date(Date.now()),next=upcoming[0];
  const initial=next?.starts_at||w?.starts_at||Date.now();
  if(!focusDay)focusDay=date(initial);
  main.innerHTML=heading(admin?'Evaluation calendar':'My meetings','Calendar · India Standard Time',
    `<button class="outline" id="refresh">${icon('RefreshCw')}Refresh</button>${admin?'<a class="gold" href="#plan">Schedule meetings</a>':`<a class="gold" href="#availability">${judge?'Slot booking':'Preferred slot'}<span class="formBadge" hidden></span></a>`}`)
    +stats([['Today',meetings.filter(m=>date(m.starts_at)===today&&m.status!=='Cancelled').length,'Clock3'],
      ['Upcoming',upcoming.length,'Users'],['Completed',meetings.filter(m=>m.status==='Completed').length,'CircleCheck'],
      ['Sync issues',meetings.filter(m=>['Discrepancy','Failed'].includes(m.sync_status)).length,'CircleAlert']])+
    `<section class="calendarHero"><div class="grow"><div class="eyebrow"><i></i>${next?'Next meeting':w?'Evaluation window':'Get started'}</div>
    <strong>${esc(next?.team||w?.name||'Set up availability')}</strong><small>${next?time(next.starts_at)+' IST · '+judges(next):w?time(w.starts_at)+' – '+time(w.ends_at)+' IST':'No window has been created yet.'}</small></div>
    ${next?join(next)||chip(status(next)):admin?'<a class="outline" href="#availability">View responses</a>':'<span class="medal">'+icon('Clock3',32)+'</span>'}</section>
    ${admin?`<div class="flex between gap"><div class="flex">${icon('ShieldCheck')}<small>${google.demo?'Local simulator · Google Meet and emails are simulated':google.connected?'Organizer connected':'Organizer not connected'}</small></div>
    ${!google.demo?`<a class="text" href="#checks">Live checks</a><button class="text" id="connect">${google.connected?'Reconnect organizer':'Connect Google Calendar'}</button>`:''}</div>`:''}
    <div class="flex gap"><div class="grow">${search('term','Find team, judge or college',query)}</div>
    ${select('round','Round',[['','All rounds'],...opt(['Online','Finale'])],roundFilter)}
    ${select('state','Status',[['','All statuses'],...opt(['Today','Upcoming','Pending sync','Scheduled','Completed','Team absent','Cancelled','Sync issues'])],filter)}
    <div class="switch">${['List','Day','Week'].map(v=>`<button data-view="${v}">${v}</button>`).join('')}</div></div>
    <div id="dates"></div>${admin?'<div id="bulkActions" hidden></div>':''}<div id="calendar"></div>`;
  action('#refresh',reload);
  action('#connect',async()=>{const g=await post('connect',{});location.href=g.url});
  function detail(m){
    const editable=admin&&['Pending sync','Scheduled'].includes(m.status);
    dialog(m.team,`<p>${esc(m.college)} · ${m.round}</p><h3>${time(m.starts_at)} IST · ${(m.ends_at-m.starts_at)/60000} min</h3>
      <p>${judges(m)}</p><div class="flex">${chip(m.status)}${chip(status(m))}</div>
      ${m.cancellation_reason?`<p><b>Cancellation reason</b> · ${esc(m.cancellation_reason)}</p>`:''}
      ${m.error?`<p class="warning">${esc(m.error)}</p>`:''}
      <div class="flex air">${join(m)}${judge?`<a href="#team/${m.team_id}" class="outline">Team details</a>`:''}
      ${judge&&m.status==='Scheduled'&&['Synced','Simulated'].includes(m.sync_status)&&(m.sync_status==='Simulated'||m.starts_at<=Date.now())?'<button class="primary" data-op="Completed">Mark completed</button><button class="outline" data-op="Team absent">Team absent</button>':''}
      ${editable&&['Synced','Simulated'].includes(m.sync_status)?`<a class="outline" href="#plan/${m.window_id}/${m.id}">Reschedule</a>`:''}
      ${editable?'<button class="danger" data-op="cancel">Cancel booking</button>':''}
      ${admin&&['Failed','Discrepancy'].includes(m.sync_status)?'<button class="outline" data-op="retry">Retry sync</button>':''}
      ${editable&&m.sync_status==='Discrepancy'?'<button class="outline" data-op="restore">Restore Google event details</button>':''}
      ${editable&&m.sync_status==='Synced'?'<button data-op="check" class="text">Check Google sync</button>':''}</div><div class="error" role="alert"></div>`);
    for(const btn of all('[data-op]',modal))btn.onclick=()=>busy(btn,async()=>{
      if(!confirm('Confirm '+btn.textContent.toLowerCase()+' for '+m.team+'?'))return;
      await post('change',{id:m.id,revision:m.revision,action:btn.dataset.op});modal.close();toast('Meeting updated.');await reload();
    },$('.error',modal));
  }
  function render(){
    const start=Date.parse(focusDay+'T00:00:00+05:30');
    const offset=(new Date(start+19800000).getUTCDay()+6)%7;
    const weekStart=start-offset*day;
    all('[data-view]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.view===viewMode)));
    const visible=meetings.filter(m=>(!roundFilter||m.round===roundFilter)&&
      (!filter||m.status===filter||filter==='Upcoming'&&upcoming.includes(m)||filter==='Today'&&date(m.starts_at)===today||filter==='Sync issues'&&['Discrepancy','Failed'].includes(m.sync_status))&&
      [m.team,m.domain,m.college,...m.judges.map(j=>j.name)].join(' ').toLowerCase().includes(query.toLowerCase())&&(viewMode!=='Day'||date(m.starts_at)===focusDay));
    $('#dates').innerHTML=viewMode==='List'?'':`<div class="flex gap"><button class="outline" data-shift="-1" aria-label="Previous">${icon('ChevronLeft')}</button><label><input type="date" id="when" aria-label="Calendar date" value="${focusDay}"></label><button class="outline" data-shift="1" aria-label="Next">${icon('ChevronRight')}</button><button class="text" data-shift="0">Today</button></div>`;
    if($('#when'))$('#when').onchange=e=>{if(e.target.value)focusDay=e.target.value;render()};
    all('[data-shift]').forEach(el=>el.onclick=()=>{const n=+el.dataset.shift;focusDay=n?date(start+n*(viewMode==='Week'?7:1)*day):today;render()});
    const inView=viewMode==='Week'?visible.filter(m=>m.starts_at>=weekStart&&m.starts_at<weekStart+7*day):visible;
    let last='';
    $('#calendar').innerHTML=viewMode==='Week'?`<section class="panel gridweek">${Array.from({length:7},(_,i)=>{
      const ms=weekStart+i*day;
      return `<div class="daycol"><small>${time(ms,'date')}</small>${visible.filter(m=>date(m.starts_at)===date(ms)).map(m=>`${admin?'<div class="weekBooking">'+meetingCheck(m):''}<button data-meeting="${m.id}"><span class="emph">${time(m.starts_at,'clock')}</span><br>${esc(m.team)}<small>${m.round} · ${m.status}</small><small>${judges(m)}</small></button>${admin?'</div>':''}`).join('')||'<small>Free</small>'}</div>`;
    }).join('')}</section>`:visible.length?`<div class="panel tableBox">${visible.map(m=>{
      const d=date(m.starts_at),title=last===d?'':`<div class="datehead">${d===today?'Today · ':''}${time(m.starts_at,'date')} · IST</div>`;last=d;
      return title+`<div class="srow"><div>${admin?meetingCheck(m):''}<b class="time">${time(m.starts_at,'clock')}</b><small>${(m.ends_at-m.starts_at)/60000} min · ${m.round}</small></div>
      <div><b>${esc(m.team)}</b><small>${judges(m)}</small></div><div>${chip(m.status)}<small>${esc(status(m))}</small></div>
      <div class="flex end">${join(m)}<button class="outline" data-meeting="${m.id}">Details</button></div></div>`;
    }).join('')}</div>`:blank('No meetings here',meetings.length?'Change your filters or choose a different day.':admin?'Review shared availability and confirm a proposal.':'Your confirmed meetings will appear here.','Clock3');
    if(admin)selectionBar(inView,reload);
    bind('[data-meeting]',el=>detail(meetings.find(m=>m.id===+el.dataset.meeting)));
  }
  $('#term').oninput=e=>{query=e.target.value;render()};
  $('#round').onchange=e=>{roundFilter=e.target.value;render()};
  $('#state').onchange=e=>{filter=e.target.value;render()};
  all('[data-view]').forEach(el=>el.onclick=()=>{viewMode=el.dataset.view;render()});render();
}
async function log(active,reload,before=''){
  const {audit,jobs}=await get('log?before='+before);
  if(!active())return;
  main.innerHTML=heading('Mail & activity','Schedule history','<button id="refresh" class="outline">Refresh</button>')+
    table(['Recipient','Message','Status','Updated · IST',''],jobs.map(j=>`<tr><td>${esc(j.recipient)}</td><td>${esc(j.subject)}</td>
    <td>${chip(j.status)}<small>${j.attempts} attempts · ${esc(j.last_error)}</small></td><td>${time(j.updated_at)}</td>
    <td>${j.status==='failed'?`<button class="text" data-retry="${j.id}">Retry</button>`:''}</td></tr>`).join(''),'No notifications yet','Send preference forms or confirm a booking to start.')+
    (jobs.length===100?'<button class="text air" id="older">Earlier messages</button>':'')+
    `<h2 class="air gap">Recent activity</h2>`+table(['Activity','Details','Actor','Time · IST'],audit.map(a=>`<tr><td>${esc(a.action)}</td><td>${esc(a.detail)}</td><td>${esc(a.actor)}</td><td>${time(a.created_at)}</td></tr>`).join(''));
  bind('[data-retry]',async el=>{await post('retry',{id:+el.dataset.retry});toast('Queued for retry.');await reload()});
  action('#older',()=>log(active,reload,jobs.at(-1).id));action('#refresh',reload);
}

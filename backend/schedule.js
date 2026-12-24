import {makeBulk} from './bulk.js';
import {ensure,send,token,hash} from './common.js';
import {calendarClient} from './calendar.js';
const minute=60000,day=86400000,offset=330*minute;
const local=ts=>new Date(ts+offset).toISOString().slice(0,10);
const when=ts=>new Date(ts).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})+' IST';
const range=(x,a,z)=>Number.isSafeInteger(x)&&x>=a&&x<=z;
const unique=xs=>[...new Set(xs)];
function parse(s){
  ensure(typeof s==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s),400,'Use a valid IST date and time.');
  const t=Date.parse(s+':00+05:30');
  ensure(Number.isFinite(t)&&new Date(t+offset).toISOString().slice(0,16)===s,400,'Invalid local time.');
  return t;
}
export function makeSchedule(store,cfg,mail) {
  const {sql,tx}=store,google=calendarClient(store,cfg);
  const audit=(who,action,detail,id=null)=>sql('INSERT INTO schedule_audit(meeting_id,actor,action,detail,created_at) VALUES(?,?,?,?,?)')
    .run(id,who,action,detail,Date.now());
  const windowOf=id=>{
    const w=Number.isSafeInteger(id)&&sql('SELECT * FROM schedule_windows WHERE id=?').get(id);
    ensure(w,404,'Window not found.');return w;
  };
  const slots=w=>sql('SELECT id,window_id,start_at,end_at FROM slots WHERE window_id=? AND private_move=0 ORDER BY start_at').all(w.id);
  const people=()=>sql(`SELECT 'judge' kind,j.id,j.name,j.email,j.domain FROM judges j WHERE j.active=1
    UNION ALL SELECT 'team',t.id,t.name,m.email,t.domain FROM profiles t JOIN team_members m ON m.team_id=t.id WHERE m.role='Team lead'`).all();
  const response=(w,kind,id)=>sql('SELECT * FROM form_responses WHERE window_id=? AND kind=? AND participant=?').get(w.id,kind,id);
  const choices=r=>r?sql('SELECT slot_id AS id,rank,preferred FROM preferences WHERE response_id=? ORDER BY rank').all(r.id):[];
  function create(b,actor){
    ensure(typeof b.name==='string'&&!/[\r\n]/.test(b.name)&&b.name.trim()&&b.name.length<=70&&['Online','Finale'].includes(b.round),400,'Enter a name and round.');
    b={minutes:15,buffer:0,reminder:30,...b};
    const start=parse(b.first+'T'+b.start),finish=parse(b.first+'T'+b.end),end=parse(b.last+'T'+b.end),deadline=parse(b.deadline);
    ensure(range(b.minutes,5,180)&&range(b.buffer,0,60)&&range(b.reminder,0,10080),400,'Check duration, buffer and reminder.');
    ensure(start>Date.now()&&deadline>Date.now()&&deadline<start&&finish-start>=b.minutes*minute&&end>=finish&&end-finish<=30*day,400,'Choose up to 31 days, with a future deadline before the first available slot.');
    const times=[];
    for(let d=0;d<=end-finish;d+=day)
      for(let t=start+d;t+b.minutes*minute<=finish+d;t+=(b.minutes+b.buffer)*minute)times.push(t);
    ensure(times.length&&times.length<=500,400,'A window may contain 1 to 500 slots.');
    const id=sql(`INSERT INTO schedule_windows(name,round,starts_at,ends_at,slot_minutes,buffer,deadline,reminder)
       VALUES(?,?,?,?,?,?,?,?)`).run(b.name.trim(),b.round,start,end,b.minutes,b.buffer,deadline,b.reminder).lastInsertRowid;
    for(const t of times)sql('INSERT INTO slots(window_id,start_at,end_at) VALUES(?,?,?)').run(id,t,t+b.minutes*minute);
    audit(actor,'Created window',b.name.trim());return {id,count:times.length};
  }
  function save(w,kind,id,b) {
    ensure(Date.now()<w.deadline,409,'The response deadline has passed.');
    ensure(typeof b.notes==='string'&&b.notes.length<=1000&&Array.isArray(b.slots)&&b.slots.length<=500&&
      (kind==='judge'||b.slots.length>0),400,'Teams must rank at least one slot. Notes are limited to 1,000 characters.');
    const ids=new Set(slots(w).map(s=>s.id));
    ensure(b.slots.every(s=>s&&ids.has(s.id)&&typeof s.preferred==='boolean')&&unique(b.slots.map(s=>s.id)).length===b.slots.length,400,'Choose distinct slots from this window.');
    const r=sql(`INSERT INTO form_responses(window_id,kind,participant,notes,submitted_at) VALUES(?,?,?,?,?)
      ON CONFLICT(window_id,kind,participant) DO UPDATE SET notes=excluded.notes,submitted_at=excluded.submitted_at RETURNING *`)
      .get(w.id,kind,id,b.notes.trim(),Date.now());
    sql('DELETE FROM preferences WHERE response_id=?').run(r.id);
    b.slots.forEach((s,i)=>sql('INSERT INTO preferences VALUES(?,?,?,?)').run(r.id,s.id,i+1,0));
    return r;
  }
  const latest=r=>r&&sql('SELECT id,state FROM slot_requests WHERE response_id=? ORDER BY id DESC LIMIT 1').get(r.id);
  function submit(u,b){
    const w=windowOf(b.window),id=u.judge_id||u.team_id;
    ensure(Date.now()<w.deadline,409,'The response deadline has passed.');
    const existing=response(w,u.role,id);
    if(existing){
      const grant=latest(existing);
      ensure(grant?.state==='Approved'&&grant.id===b.approval,409,'This submission is locked. Request an update or refresh your form.');
      ensure(sql("UPDATE slot_requests SET state='Used',used_at=? WHERE id=? AND state='Approved'").run(Date.now(),grant.id).changes,409,'Approval already used.');
      audit(u.email,'Updated slots','Request #'+grant.id+' · '+w.name);
    }else ensure(b.approval==null,409,'Refresh this form.');
    // The grant and the validated response commit together. A failed save leaves it available.
    return save(w,u.role,id,b);
  }
  function ask(u,b){
    const w=windowOf(b.window),r=response(w,u.role,u.judge_id||u.team_id);
    ensure(w.deadline>Date.now(),409,'The response deadline has passed.');
    ensure(r,409,'Submit your slots first.');
    const id=sql("INSERT OR IGNORE INTO slot_requests(response_id,requested_at,requested_by,state) VALUES(?,?,?,'Pending') RETURNING id")
      .get(r.id,Date.now(),u.email)?.id;
    ensure(id,409,'An update is already pending or approved. Refresh the form.');
    audit(u.email,'Requested slot update','#'+id+' · '+w.name);
    return {id,state:'Pending'};
  }
  function decide(u,b){
    ensure(Number.isSafeInteger(b.id)&&['Approved','Rejected'].includes(b.state),400,'Choose approve or reject.');
    const now=Date.now();
    const result=sql(`UPDATE slot_requests SET state=?,decided_at=?,decided_by=? WHERE id=? AND state='Pending'
      AND response_id IN (SELECT r.id FROM form_responses r JOIN schedule_windows w ON w.id=r.window_id WHERE w.deadline>?)`)
      .run(b.state,now,u.email,b.id,now);
    ensure(result.changes,409,'Request already reviewed or expired. Refresh the list.');
    audit(u.email,b.state+' slot update','#'+b.id);
    return {id:b.id,state:b.state};
  }
  function requestCounts(){
    const counts={judge:0,team:0};
    for(const row of sql(`SELECT r.kind,count(*) n FROM slot_requests q JOIN form_responses r ON r.id=q.response_id
      JOIN schedule_windows w ON w.id=r.window_id WHERE q.state='Pending' AND w.deadline>? GROUP BY r.kind`).all(Date.now()))
      counts[row.kind]=row.n;
    return counts;
  }
  function inbox(){
    return sql(`SELECT q.id,q.requested_at,q.requested_by,q.decided_at,q.decided_by,
      CASE WHEN q.state IN ('Pending','Approved') AND w.deadline<=? THEN 'Expired' ELSE q.state END state,
      r.kind,r.participant,r.window_id,w.name form,w.round,w.deadline,coalesce(j.name,t.name) name
      FROM slot_requests q JOIN form_responses r ON r.id=q.response_id JOIN schedule_windows w ON r.window_id=w.id
      LEFT JOIN judges j ON r.kind='judge' AND j.id=r.participant
      LEFT JOIN teams t ON r.kind='team' AND t.id=r.participant ORDER BY q.id DESC`).all(Date.now());
  }
  function receipt(q){
    const w=windowOf(Number(q.get('window'))),kind=q.get('kind'),id=Number(q.get('id'));
    ensure(['judge','team'].includes(kind)&&Number.isSafeInteger(id),400,'Invalid response.');
    const r=response(w,kind,id);
    ensure(r,404,'No submission found.');
    const ss=new Map(slots(w).map(s=>[s.id,s]));
    return {submitted:r.submitted_at,notes:r.notes,slots:choices(r).map(x=>({...ss.get(x.id),rank:x.rank}))};
  }
  if(cfg.demo&&cfg.autoSeed&&!sql('SELECT 1 FROM schedule_seed').get()&&sql('SELECT count(*) n FROM judges').get().n===10){
    tx(()=>{
      const w=windowOf(create({name:'Online presentations',round:'Online',first:local(Date.now()+3*day),last:local(Date.now()+4*day),
        start:'10:00',end:'11:30',minutes:15,buffer:0,deadline:local(Date.now()+2*day)+'T18:00',reminder:30},'demo').id);
      const ss=slots(w);
      for(const p of people()){
        if(p.id>8 || (p.kind==='team'&&p.id===3))continue;
        const indices=p.kind==='judge'?[0,1,2,3,4,6,7,8]:p.id===7?[10,11]:[(p.id-1)%5,p.id%5,6];
        save(w,p.kind,p.id,{notes:'',slots:indices.map(i=>({id:ss[i].id,preferred:i<3}))});
      }
      sql('INSERT INTO schedule_seed VALUES(1)').run();
    });
  }
  const panel=team=>sql(`SELECT j.id,j.name,j.active,j.email FROM assignments a JOIN judges j ON j.id=a.judge_id WHERE a.team_id=? ORDER BY j.id`).all(team);
  const jury=id=>sql('SELECT j.id,j.name FROM meeting_judges mj JOIN judges j ON j.id=mj.judge_id WHERE meeting_id=? ORDER BY j.id').all(id);
  const selectMeeting='SELECT m.*,(SELECT window_id FROM slots WHERE id=m.slot_id) AS window_id,p.name AS team,p.college,p.domain,p.external_team_id FROM meetings m JOIN profiles p ON m.team_id=p.id ';
  const find=id=>sql(selectMeeting+'WHERE m.id=?').get(id);
  const impact=team=>sql("SELECT id,revision,status FROM meetings WHERE team_id=? AND status IN ('Pending sync','Scheduled')").all(team);
  function queue(category,ref,key,email,title,body){
    return sql(`INSERT OR IGNORE INTO email_jobs(recipient,subject,body,status,updated_at,dedupe_key,category,reference_id)
      VALUES(?,?,?,'pending',?,?,?,?)`).run(email,'TechFiesta · '+title,body,Date.now(),hash(key+'-'+email),category,ref).changes;
  }
  const home=()=>cfg.origin||'http://127.0.0.1:'+cfg.port;
  function invites(u,b){
    const w=windowOf(b.window);
    ensure(w.deadline>Date.now()&&['invite','remind'].includes(b.action),409,'This response window is closed.');
    let count=0;
    const key=b.action==='invite'?'invite':'remind-'+local(Date.now());
    for(const p of people()){
      if(b.action==='remind'&&response(w,p.kind,p.id))continue;
      count+=queue(b.action,w.id,key+'-'+w.id+'-'+p.kind+'-'+p.id,p.email,w.name+' availability',
        `Hello ${p.name},\n\nSign in as ${p.kind} with this email to share your availability by ${when(w.deadline)}.\n${home()}/#availability/${w.id}\n\nThese preferences are not a booking.`);
    }
    audit(u.email,b.action,count+' queued for '+w.name);
    return {count};
  }
  // A form is available in the portal as soon as its invitation is queued.
  // Team members see their team's outstanding forms, never the leader's choices.
  function pendingForms(u){
    const judge=u.role==='judge';
    const email=judge?u.email:sql("SELECT email FROM team_members WHERE team_id=? AND role='Team lead'").get(u.team_id)?.email;
    if(!email)return [];
    return sql(`SELECT DISTINCT w.id FROM email_jobs j JOIN schedule_windows w ON w.id=j.reference_id
      WHERE j.recipient=? COLLATE NOCASE AND j.category IN ('invite','remind') AND w.deadline>?
      AND NOT EXISTS (SELECT 1 FROM form_responses r WHERE r.window_id=w.id AND r.kind=? AND r.participant=?)
      ORDER BY w.deadline,w.id`).all(email,Date.now(),u.role,judge?u.judge_id:u.team_id).map(row=>row.id);
  }
  function notify(m,kind) {
    const title=({create:'Booking confirmed',patch:'Meeting rescheduled',cancel:'Meeting cancelled',reminder:'Meeting reminder'})[kind];
    const msg=`${m.team} · ${m.round}\n${when(m.starts_at)} · ${(m.ends_at-m.starts_at)/minute} minutes\n`+
      (kind==='cancel'?'This booking is cancelled.'+(m.cancellation_reason?'\nReason: '+m.cancellation_reason:''):(m.meet_url||'Simulated local meeting')+'\nPlease join five minutes early.')+'\n'+home()+'/#calendar';
    for(const email of JSON.parse(m.attendees))queue('meeting',m.id,[kind,m.id,m.revision,hash(m.meet_url||'')].join('-'),email,title,msg);
  }
  // Suggested slots are advisory. All restrictions are recomputed under BEGIN IMMEDIATE.
  function plan(w,edit=0){
    const current=edit?find(edit):null;
    ensure(!edit||(current&&['Pending sync','Scheduled'].includes(current.status)&&current.round===w.round),409,'This meeting cannot be changed.');
    const reserved=sql("SELECT * FROM meetings WHERE status!='Cancelled' AND id!=?").all(edit).map(m=>({...m,judges:jury(m.id).map(x=>x.id)}));
    const held=sql(`SELECT h.*,m.team_id FROM calendar_holds h JOIN meetings m ON m.id=h.meeting_id
      WHERE h.meeting_id!=?`).all(edit).map(h=>({...h,judges:jury(h.meeting_id).map(j=>j.id)}));
    reserved.push(...held);
    const absent=new Set(edit?[]:sql('SELECT team_id FROM planning_absences WHERE window_id=?').all(w.id).map(x=>x.team_id));
    const candidates=sql('SELECT id,name,external_team_id,domain FROM profiles WHERE registration_verified=1 AND payment_verified=1 ORDER BY id').all()
      .filter(t=>(!edit||t.id===current.team_id)&&!reserved.some(m=>m.team_id===t.id&&m.round===w.round));
    const available=slots(w).filter(s=>s.start_at>Date.now());
    const slotsById=new Map(available.map(s=>[s.id,s]));
    const byTeam=new Map(),byJudge=new Map();
    const group=(map,id)=>{if(!map.has(id))map.set(id,[]);return map.get(id)};
    function reserve(m){
      group(byTeam,m.team_id).push(m);
      for(const id of m.judges)group(byJudge,id).push(m);
    }
    reserved.forEach(reserve);
    const collision=(m,s)=>s.start_at<m.ends_at+m.buffer*minute&&m.starts_at<s.end_at+w.buffer*minute;
    const busy=(t,s)=>group(byTeam,t.id).some(m=>collision(m,s))||
      t.judges.some(j=>group(byJudge,j.id).some(m=>collision(m,s)));

    const rows=candidates.map(t=>{
      const judges=panel(t.id),members=[['team',t.id],...judges.map(j=>['judge',j.id])];
      const responses=members.map(([kind,id])=>response(w,kind,id)),prefs=responses.map(choices);
      const missing=responses.filter(r=>!r).length;
      const row={...t,judges:judges.map(({id,name})=>({id,name})),missing,valid:[],suggested:null,reason:'',revision:current?.revision};
      row.absent=absent.has(t.id);
      if(row.absent)row.reason='Team absent';
      else if(!judges.length)row.reason='No assigned judge';
      else if(judges.some(j=>!j.active))row.reason='Inactive judge';
      else{
        const lookup=prefs.map(p=>new Map(p.map(x=>[x.id,x])));
        const common=available.filter(s=>lookup.every((p,i)=>!responses[i]||p.has(s.id)));
        row.valid=common.filter(s=>!busy(row,s)).map(s=>{
          const preference=lookup.map(p=>p.get(s.id));
          return {id:s.id,cost:(preference[0]?.rank||1)*10+preference.slice(1).filter(x=>x&&!x.preferred).length*3};
        });
        if(!common.length)row.reason='No shared future slot';
        else if(!row.valid.length)row.reason='Team or judge already booked';
        else if(missing)row.reason=missing+' missing response(s) · confirm manually';
      }
      row.stamp=hash(JSON.stringify([row.id,row.judges,w.id,responses,prefs,row.revision,row.absent]));
      return row;
    });
    // Schedule constrained teams first. Favour rankings, preferred times and lighter days.
    for(const t of [...rows].sort((a,b)=>a.valid.length-b.valid.length)){
      if(t.reason)continue;
      const loads=new Map();
      for(const m of new Set(t.judges.flatMap(j=>group(byJudge,j.id)))){
        const date=local(m.starts_at);loads.set(date,(loads.get(date)||0)+1);
      }
      let best,weight=Infinity;
      for(const option of t.valid){
        const s=slotsById.get(option.id),cost=option.cost+(loads.get(local(s.start_at))||0);
        if(cost<weight&&!busy(t,s)){best=s;weight=cost}
      }
      if(!best){t.reason='Other proposals use these times';continue}
      t.suggested=best.id;
      reserve({starts_at:best.start_at,ends_at:best.end_at,team_id:t.id,judges:t.judges.map(j=>j.id),buffer:w.buffer});
    }
    return rows;
  }
  function hold(m){
    if(!cfg.demo)sql('INSERT OR IGNORE INTO calendar_holds VALUES(?,?,?,?,?)')
      .run(m.id,m.slot_id,m.starts_at,m.ends_at,m.buffer);
  }
  function cancel(m,actor,reason,publicReason=null){
    ensure(m&&['Scheduled','Pending sync'].includes(m.status),409,'Meeting cannot be cancelled.');
    hold(m);
    sql('DELETE FROM bulk_wait WHERE waiting=?').run(m.id);
    sql(`UPDATE meetings SET cancellation_reason=?,status='Cancelled',sync_status='Pending',operation='cancel',meet_url=NULL,error=NULL,
      revision=revision+1,last_check=0 WHERE id=?`).run(publicReason,m.id);
    sql("DELETE FROM email_jobs WHERE category='meeting' AND reference_id=? AND status IN ('pending','failed')").run(m.id);
    notify(find(m.id),'cancel');audit(actor,'Cancelled',reason,m.id);
  }
  function detach(team,actor){
    for(const m of impact(team))cancel(find(m.id),actor,'Panel changed in assignments');
  }
  function book(u,b){
    ensure(b.confirm===true && Array.isArray(b.rows)&&range(b.rows.length,1,100)&&b.rows.every(r=>r&&Number.isSafeInteger(r.team))&&
      unique(b.rows.map(r=>r.team)).length===b.rows.length,400,'Review and confirm 1–100 different teams.');
    const w=windowOf(b.window),edit=b.edit??0;
    ensure(Number.isSafeInteger(edit)&&edit>=0&&(!edit||b.rows.length===1),400,'Edit one booking at a time.');
    const proposal=plan(w,edit),ids=[],bySlot=new Map(slots(w).map(s=>[s.id,s]));
    for(const item of b.rows){
      const t=proposal.find(x=>x.id===item.team);
      ensure(t&&t.stamp===item.stamp,409,'Stale review. Refresh the plan.');
      if(item.absent===true){
        ensure(!edit&&!t.absent&&item.slot==null,409,'Refresh the plan before marking absent.');
        sql('INSERT INTO planning_absences VALUES(?,?,?,?)').run(w.id,t.id,u.email,Date.now());
        audit(u.email,'Team absent',t.name+' · '+w.name);
        continue;
      }
      ensure(!t.absent&&t.valid.some(x=>x.id===item.slot),409,'Conflicting booking or invalid slot. Refresh the plan.');
      ensure(!t.missing || item.manual===true,409,'Confirm missing availability explicitly.');
      const s=bySlot.get(item.slot);
      const judges=panel(t.id);
      const conflicts=sql(`SELECT id,team_id FROM meetings WHERE status!='Cancelled' AND id!=?
        AND starts_at<? AND ends_at+buffer*60000>?`).all(edit,s.end_at+w.buffer*minute,s.start_at);
      ensure(!conflicts.some(m=>m.team_id===t.id||jury(m.id).some(j=>judges.some(k=>k.id===j.id))),409,'The selected rows overlap. No meetings saved.');
      const emails=unique([...judges,...sql('SELECT email FROM team_members WHERE team_id=?').all(t.id)].map(j=>j.email.toLowerCase()));
      const fields=[s.id,s.start_at,s.end_at,w.buffer,JSON.stringify(emails)];
      let id=edit;
      if(edit){
        const old=find(edit);
        ensure(old.sync_status==='Synced'||old.sync_status==='Simulated',409,'Resolve synchronization before rescheduling.');
        ensure(old.starts_at!==s.start_at||old.ends_at!==s.end_at||old.slot_id!==s.id,409,'Select a different slot.');
        hold(old);
        sql(`UPDATE meetings SET slot_id=?,starts_at=?,ends_at=?,buffer=?,attendees=?,revision=revision+1,
          status='Pending sync',operation='patch',sync_status='Pending',last_check=0,error=NULL,meet_url=NULL WHERE id=?`).run(...fields,id);
        sql("DELETE FROM email_jobs WHERE category='meeting' AND reference_id=? AND status IN ('pending','failed')").run(id);
      }else{
        id=sql(`INSERT INTO meetings(slot_id,starts_at,ends_at,buffer,attendees,team_id,round,status,sync_status,calendar_id,google_event_id,request_id,revision,operation)
          VALUES(?,?,?,?,?,?,?,'Pending sync','Pending',?,?,?,1,'create')`).run(...fields,t.id,w.round,cfg.calendar,token(),token()).lastInsertRowid;
        for(const j of judges)sql('INSERT INTO meeting_judges VALUES(?,?)').run(id,j.id);
      }
      audit(u.email,edit?'Rescheduled':'Reserved',t.name+' · '+when(s.start_at)+(t.missing?' · manual confirmation':''),id);
      ids.push(id);
    }
    return {ids,absent:b.rows.length-ids.length};
  }
  const bulk=makeBulk({sql,cfg,find,panel,jury,hold,cancel,audit,when});
  let running=false;
  async function processSync(){
    if(running)return;
    running=true;
    try{
      for(let i=0;i<40;i++){
        const m=sql(selectMeeting+`WHERE (sync_status='Pending' AND last_check<? AND NOT EXISTS(SELECT 1 FROM bulk_wait WHERE waiting=m.id))
          OR (sync_status='Synced' AND status='Scheduled' AND last_check<?) ORDER BY last_check,id LIMIT 1`)
          .get(Date.now()-15000,Date.now()-900000);
        if(!m)break;
        let result;
        try{result=await google.sync(m)}
        catch(e){result={state:'Failed',error:e.status?e.message:'Calendar connection failed. Retry synchronization.'}}
        tx(()=>{
          const now=find(m.id);
          if(now.revision!==m.revision||now.operation!==m.operation)return;
          // A bulk patch keeps the original conference. Flag any provider discrepancy for review.
          const preserve=m.status==='Pending sync'&&m.meet_url;
          if(preserve&&result.retryConference)
            result={state:'Discrepancy',error:'The original Meet conference failed. Check the organizer calendar before retrying.'};
          if(preserve&&result.state==='Synced'&&result.link!==preserve)
            result={state:'Discrepancy',error:'Google returned a different Meet link. Check the original event before retrying.'};
          if(result.state==='Synced'&&result.link){
            const code=result.link.split('?')[0].replace(/\/+$/,'').toLowerCase();
            sql('INSERT OR IGNORE INTO conference_codes VALUES(?,?)').run(code,m.id);
            if(sql('SELECT meeting_id FROM conference_codes WHERE code=?').get(code).meeting_id!==m.id)
              result={state:'Failed',error:'Calendar reused a Meet link. Retry to request a separate conference.',retryConference:true};
          }
          const good=['Synced','Simulated'].includes(result.state);
          if(good){
            sql('DELETE FROM calendar_holds WHERE meeting_id=?').run(m.id);
            sql('DELETE FROM bulk_wait WHERE predecessor=?').run(m.id);
          }
          const op=good||result.state==='Pending'?'check':result.retryConference?'conference':m.operation;
          const status=good&&now.status==='Pending sync'?'Scheduled':now.status;
          const link=good?result.link:preserve||null;
          sql(`UPDATE meetings SET status=?,sync_status=?,operation=?,meet_url=?,error=?,last_check=?,request_id=? WHERE id=?`)
            .run(status,result.state,op,link,result.error||null,Date.now(),result.retryConference?token():m.request_id,m.id);
          if(good&&status==='Scheduled'&&(now.status==='Pending sync'||(now.meet_url!==link&&link)))
            notify(find(m.id),m.revision===1?'create':'patch');
          if(result.state!==m.sync_status)audit('Calendar',result.state,result.error||m.team,m.id);
        });
      }
    }finally{running=false}
  }
  function reminders(){
    const now=Date.now();
    const list=sql(selectMeeting+`JOIN slots s ON m.slot_id=s.id JOIN schedule_windows w ON s.window_id=w.id
      WHERE m.status='Scheduled' AND m.sync_status IN ('Synced','Simulated') AND w.reminder>0 AND m.starts_at>? AND m.starts_at-w.reminder*60000<=?`).all(now,now);
    for(const m of list)notify(m,'reminder');
  }
  async function tick(){
    try{await processSync();reminders();await mail.drain()}catch(e){console.warn('Scheduling worker:',e.message)}
  }
  function view(u,q){
    const admin=u.role==='admin',judge=u.role==='judge';
    const windows=sql('SELECT * FROM schedule_windows ORDER BY id DESC').all();
    const w=q.get('window')?windowOf(Number(q.get('window'))):windows[0];
    const meetings=admin?sql(selectMeeting+'ORDER BY starts_at').all():
      judge?sql(selectMeeting+`JOIN meeting_judges mj ON mj.meeting_id=m.id JOIN assignments a ON a.team_id=m.team_id AND a.judge_id=mj.judge_id
        WHERE mj.judge_id=? ORDER BY starts_at`).all(u.judge_id):
        sql(selectMeeting+'WHERE m.team_id=? ORDER BY starts_at').all(u.team_id);
    const data={windows,window:w,slots:w?slots(w):[],meetings:meetings.map(m=>{
      const {attendees,request_id,calendar_id,google_event_id,error,operation,...info}=m;
      return {...info,judges:jury(m.id),...(admin?{error}:{}),meet_url:['Synced'].includes(m.sync_status)&&m.status==='Scheduled'?m.meet_url:null};
    })};
    if(admin){
      data.google=google.status();
      if(w)data.people=people().map(p=>{
        const r=response(w,p.kind,p.id);
        return {...p,submitted:r?.submitted_at,notes:r?.notes,count:choices(r).length};
      });
    }else{
      data.pendingForms=pendingForms(u);
      data.context=judge?sql('SELECT t.name FROM teams t JOIN assignments a ON a.team_id=t.id WHERE a.judge_id=?').all(u.judge_id).map(x=>x.name).join(', '):
        sql('SELECT name FROM teams WHERE id=?').get(u.team_id)?.name;
      if(w&&(judge||u.position==='Team lead')){
        const r=response(w,u.role,judge?u.judge_id:u.team_id);
        data.mine={request:latest(r),submitted:r?.submitted_at,notes:r?.notes,slots:choices(r)};
      }
    }
    return data;
  }
  function change(u,b) {
    ensure(Number.isSafeInteger(b.id),400,'Select a meeting.');
    const m=find(b.id);
    ensure(m&&m.revision===b.revision,409,'Meeting changed. Refresh the calendar.');
    if(u.role==='judge'){
      ensure(jury(m.id).some(j=>j.id===u.judge_id)&&panel(m.team_id).some(j=>j.id===u.judge_id),403,'Not assigned.');
      ensure(m.status==='Scheduled'&&['Synced','Simulated'].includes(m.sync_status)&&['Completed','Team absent'].includes(b.action),409,'Invalid meeting status.');
      ensure(cfg.demo||m.starts_at<=Date.now(),409,'The meeting has not started.');
      sql('UPDATE meetings SET status=?,revision=revision+1 WHERE id=?').run(b.action,m.id);
      audit(u.email,b.action,m.team,m.id);return {ok:true};
    }
    ensure(u.role==='admin',403,'Admin only.');
    if(b.action==='cancel')cancel(m,u.email,m.team);
    else{
      ensure(['retry','check','restore'].includes(b.action),400,'Invalid synchronization action.');
      if(b.action==='restore')ensure(m.sync_status==='Discrepancy'&&m.status!=='Cancelled',409,'Check the event before restoring.');
      if(b.action==='check')ensure(m.sync_status==='Synced'&&m.status==='Scheduled',409,'Only synced meetings can be checked.');
      if(b.action==='retry')ensure(['Failed','Discrepancy'].includes(m.sync_status),409,'No failed job to retry.');
      sql("UPDATE meetings SET sync_status='Pending',error=NULL,last_check=0,operation=? WHERE id=?")
        .run(b.action==='restore'?(m.operation==='conference'?'conference':'patch'):b.action==='check'?'check':m.operation,m.id);
      audit(u.email,b.action,m.team,m.id);
    }
    return {ok:true};
  }
  // Multiple administrators see the same overview. Reuse a single snapshot only
  // while the DB is unchanged. Judges and members must always use their own view.
  let lastOverview;
  function overview(u,q){
    if(u.role!=='admin'||cfg.admins.size<2)return view(u,q);
    const window=q.get('window');
    const changes=sql('SELECT total_changes() AS n').get().n;
    const version=sql('PRAGMA data_version').get().data_version;
    if(!lastOverview||lastOverview.window!==window||lastOverview.changes!==changes||lastOverview.version!==version)
      lastOverview={window,changes,version,data:view(u,q)};
    return lastOverview.data;
  }
  async function handle(u,method,path,q,b,res){
    const op=method+' '+path;
    if(op==='GET overview')return send(res,overview(u,q));
    if(op==='GET pending-forms'){
      ensure(u.role==='judge'||u.role==='team',403,'Only for judge and team accounts.');
      return send(res,pendingForms(u));
    }
    if(op==='POST respond'||op==='POST request-update'){
      ensure(u.role==='judge'||(u.role==='team'&&u.position==='Team lead'),403,'Only judges or team leaders can submit.');
      return send(res,tx(()=>op==='POST respond'?submit(u,b):ask(u,b)));
    }
    if(op==='POST change'){
      const result=tx(()=>change(u,b));void tick();return send(res,result);
    }
    ensure(u.role==='admin',403,'Admin only.');
    if(op==='POST bulk-preview')return send(res,bulk(u,b,false));
    if(op==='GET response')return send(res,receipt(q));
    if(op==='GET request-count')return send(res,requestCounts());
    if(op==='GET requests')return send(res,inbox());
    if(op==='POST decide')return send(res,tx(()=>decide(u,b)));
    if(op==='POST restore-team')return send(res,tx(()=>{
      const w=windowOf(b.window);
      ensure(Number.isSafeInteger(b.team)&&sql('DELETE FROM planning_absences WHERE window_id=? AND team_id=?').run(w.id,b.team).changes,409,'Refresh the plan.');
      audit(u.email,'Restored to plan','Team '+b.team+' · '+w.name);
      return {ok:true};
    }));
    if(op==='GET plan'){
      const edit=Number(q.get('edit')||0);
      ensure(Number.isSafeInteger(edit)&&edit>=0,400,'Choose a meeting.');
      return send(res,plan(windowOf(Number(q.get('window'))),edit));
    }
    if(op==='GET log'){
      const before=Number(q.get('before'))||Number.MAX_SAFE_INTEGER;
      return send(res,{audit:sql('SELECT * FROM schedule_audit ORDER BY id DESC LIMIT 100').all(),
        jobs:sql("SELECT id,category,subject,recipient,status,attempts,last_error,updated_at FROM email_jobs WHERE category!='assignment' AND id<? ORDER BY id DESC LIMIT 100").all(before)});
    }
    if(op==='GET status')return send(res,google.status());
    if(op==='POST probe'){
      ensure(b.confirm===true,400,'Confirm the private test.');
      return send(res,await google.probe());
    }
    if(op==='POST connect')return send(res,google.start(u));
    if(op==='GET callback'){
      await google.finish(u,q);
      res.writeHead(303,{Location:'/#calendar'});return res.end();
    }
    const result=tx(()=>{
      if(op==='POST bulk-apply')return bulk(u,b,true);
      if(op==='POST window')return create(b,u.email);
      if(op==='POST invite')return invites(u,b);
      if(op==='POST book')return book(u,b);
      if(op==='POST retry'){
        ensure(Number.isSafeInteger(b.id)&&sql("UPDATE email_jobs SET status='pending' WHERE id=? AND status='failed' AND category!='assignment'").run(b.id).changes,409,'Only failed notifications may be retried.');
        return {ok:true};
      }
      ensure(false,404,'Unknown calendar action.');
    });
    void tick();return send(res,result);
  }
  return {handle,impact,detach,tick};
}

import {ensure,hash} from './common.js';
const minute=60000,day=86400000,ist=330*minute;
const ok=(yes,message)=>ensure(yes,400,message);
const keys=m=>['t'+m.team_id,...m.judges.map(j=>'j'+j.id)];
const overlaps=(a,b)=>a.start<b.end+b.buffer*minute&&b.start<a.end+a.buffer*minute;
const interval=m=>({id:m.id,start:m.starts_at,end:m.ends_at,buffer:m.buffer});
function add(index,m,span){
  for(const key of keys(m)){
    if(!index.has(key))index.set(key,[]);
    index.get(key).push(span);
  }
}
function collisions(index,m,next){
  const ids=new Set();
  for(const key of keys(m))for(const span of index.get(key)||[]){
    if(span.id!==m.id&&overlaps(span,next))ids.add(span.id);
  }
  return [...ids];
}
function transform(b){
  if(b.unit==='date'){
    ok(typeof b.value==='string'&&/^\d{4}-\d\d-\d\d$/.test(b.value),'Choose an IST date.');
    const midnight=Date.parse(b.value+'T00:00:00Z');
    ok(Number.isFinite(midnight)&&new Date(midnight).toISOString().slice(0,10)===b.value,'Choose a valid date.');
    return start=>midnight+(start+ist)%day-ist;
  }
  ok(['minutes','hours'].includes(b.unit)&&Number.isSafeInteger(b.value)&&b.value!==0,'Enter a non-zero number of minutes or hours.');
  const delta=b.value*minute*(b.unit==='hours'?60:1);
  ok(Number.isSafeInteger(delta)&&Math.abs(delta)<8640000000000000,'Shift is too large.');
  return start=>start+delta;
}
export function makeBulk({sql,cfg,find,panel,jury,hold,cancel,audit,when}){
  function review(u,b){
    const moving=b.action==='move';
    ok(moving||b.action==='cancel','Choose a calendar action.');
    ok(Array.isArray(b.items)&&b.items.length&&b.items.every(x=>Number.isSafeInteger(x?.id)&&x.id>0&&Number.isSafeInteger(x.revision)),'Select the meetings to change.');
    const selected=new Map(b.items.map(x=>[x.id,x.revision]));
    ok(selected.size===b.items.length,'A meeting was selected twice.');
    const move=moving?transform(b):null;
    const reason=!moving&&typeof b.reason==='string'?b.reason.trim():'';
    ok(moving||reason.length>0&&reason.length<=500&&!/[\u0000-\u001f\u007f]/.test(reason),'Enter a cancellation reason of 1–500 characters on one line.');
    const now=Date.now(),original=new Map(),blocked=new Map(),proposed=new Map(),rows=[],work=[],snapshot=[];
    const all=new Map(sql("SELECT id,team_id,starts_at,ends_at,buffer FROM meetings WHERE status!='Cancelled'").all().map(m=>[m.id,{...m,judges:[]}]));
    for(const j of sql('SELECT meeting_id,judge_id AS id FROM meeting_judges').all())all.get(j.meeting_id)?.judges.push(j);
    if(moving){
      for(const m of all.values())add(selected.has(m.id)?original:blocked,m,interval(m));
      for(const h of sql('SELECT h.*,m.team_id FROM calendar_holds h JOIN meetings m ON m.id=h.meeting_id').all())
        add(blocked,{team_id:h.team_id,judges:jury(h.meeting_id)},interval({...h,id:h.meeting_id}));
    }
    const byId=new Map();
    let notices=0;
    for(const [id,revision] of selected){
      const m=find(id);
      ensure(m&&m.revision===revision&&m.status==='Scheduled'&&['Synced','Simulated'].includes(m.sync_status)&&m.starts_at>now,
        409,'A booking changed, started or needs sync. Refresh the calendar and select again.');
      const judges=jury(id);
      const row={id,team:m.team,round:m.round,judges:judges.map(j=>j.name),from:m.starts_at,end:m.ends_at,
        recipients:JSON.parse(m.attendees).length,issues:[],manual:''};
      rows.push(row);byId.set(id,row);notices+=row.recipients;
      snapshot.push([m.id,m.revision,m.attendees,m.meet_url,judges]);
      const task={m,row};
      work.push(task);
      if(!moving)continue;
      const next={id,start:move(m.starts_at),end:move(m.starts_at)+m.ends_at-m.starts_at,buffer:m.buffer};
      ok(Number.isSafeInteger(next.start)&&next.start<253402214400000,'Choose an earlier target date.');
      row.to=next.start;row.toEnd=next.end;
      if(next.start<=now)row.issues.push('Time is in the past');
      if(next.start===m.starts_at)row.issues.push('Time is unchanged');
      const current=panel(m.team_id);
      if(!judges.length||current.length!==judges.length||current.some(j=>!j.active||!judges.some(k=>k.id===j.id)))
        row.issues.push('Judge assignment changed');
      const target=sql('SELECT id,private_move,end_at FROM slots WHERE window_id=? AND start_at=?').get(m.window_id,next.start);
      if(target&&target.end_at!==next.end)row.issues.push('Different slot duration');
      if(!target||target.private_move)row.manual='Outside the offered times';
      else {
        const people=[['team',m.team_id],...judges.map(j=>['judge',j.id])];
        for(const [kind,who] of people){
          const response=sql(`SELECT r.submitted_at,p.slot_id FROM form_responses r
            LEFT JOIN preferences p ON p.response_id=r.id AND p.slot_id=?
            WHERE r.window_id=? AND r.kind=? AND r.participant=?`).get(target.id,m.window_id,kind,who);
          snapshot.push([kind,who,response?.submitted_at,response?.slot_id]);
          if(!response)row.manual='Missing response';
          else if(!response.slot_id)row.issues.push(kind==='team'?'Team did not select this slot':'Judge unavailable: '+judges.find(j=>j.id===who).name);
        }
      }
      const occupied=collisions(blocked,all.get(id),next);
      if(occupied.length)row.issues.push('Team or judge busy, including buffer or sync hold (#'+occupied[0]+')');
      for(const other of collisions(proposed,all.get(id),next)){
        row.issues.push('Overlaps selection #'+other);
        byId.get(other).issues.push('Overlaps selection #'+id);
      }
      add(proposed,all.get(id),next);
      task.predecessors=collisions(original,all.get(id),next);
    }
    const conflicts=rows.filter(r=>r.issues.length).length;
    const manual=rows.filter(r=>r.manual).length;
    const stamp=hash(JSON.stringify([u.key,b.action,moving?b.unit:null,moving?b.value:null,reason,rows,snapshot]));
    return {work,preview:{rows,stamp,reason,conflicts,manual,notices}};
  }
  return (u,b,apply)=>{
    const {work,preview}=review(u,b);
    if(!apply)return preview;
    ok(b.confirm===true&&typeof b.stamp==='string','Preview and confirm the selection.');
    ensure(b.stamp===preview.stamp,409,'The preview changed. Review the selection again.');
    ensure(!preview.conflicts,409,'Resolve all conflicts first. Nothing was changed.');
    ok(!preview.manual||b.manual===true,'Confirm the proposed times directly with the affected teams and judges first.');
    for(const {m,row,predecessors} of work){
      if(b.action==='cancel'){
        cancel(m,u.email,m.team+' · '+preview.reason,preview.reason);
        continue;
      }
      const wid=m.window_id;
      sql('INSERT INTO slots(window_id,start_at,end_at,private_move) VALUES(?,?,?,1) ON CONFLICT(window_id,start_at) DO NOTHING').run(wid,row.to,row.toEnd);
      const slot=sql('SELECT id FROM slots WHERE window_id=? AND start_at=?').get(wid,row.to);
      hold(m);
      if(!cfg.demo)for(const other of predecessors)sql('INSERT INTO bulk_wait VALUES(?,?)').run(m.id,other);
      sql(`UPDATE meetings SET slot_id=?,starts_at=?,ends_at=?,revision=revision+1,status='Pending sync',
        sync_status='Pending',operation='patch',last_check=0,error=NULL WHERE id=?`).run(slot.id,row.to,row.toEnd,m.id);
      sql("DELETE FROM email_jobs WHERE category='meeting' AND reference_id=? AND status IN ('pending','failed')").run(m.id);
      audit(u.email,'Bulk reschedule',m.team+' · '+when(row.from)+' → '+when(row.to)+(row.manual?' · confirmed directly':''),m.id);
    }
    return {count:work.length,notices:preview.notices};
  };
}

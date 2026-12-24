// Offline end-to-end stress run. Uses the real HTTP server, an empty SQLite DB and synthetic upstream replies.
import {fixture,summary} from './event-fixture.js';
import assert from 'node:assert/strict';
import {pause} from './helper.js';
const limit=Number(process.argv[2]||1000);
assert(Number.isInteger(limit)&&limit>0&&limit<=3500);
const stagger=process.argv.includes('--stagger');
const bulk=process.argv.includes('--bulk');
const f=await fixture('portals',bulk?'bulk':'fast',limit,stagger);
const {users,admins,judges,teams,codes,notices,sql,call,schedule}=f;
const staff=users.filter(u=>u.role==='admin'),authors=users.filter(u=>u.role!=='admin'&&!u.member);
const a=staff[0],start=Date.now(),waves=[];
async function wave(name,group,fn){
  const at=performance.now();
  const outcomes=await Promise.allSettled(group.map(async (u,i)=>{const t=performance.now();await fn(u,i);return performance.now()-t}));
  const failed=outcomes.filter(x=>x.status==='rejected');
  if(failed.length){console.error(name,failed.length,failed[0].reason);throw Error('Failed wave')}
  waves.push({name,users:group.length,elapsedMs:Math.round(performance.now()-at),...summary(outcomes.map(x=>x.value))});
  console.error(name,Date.now()-start);
}
const day=d=>new Date(Date.now()+d*86400000).toISOString().slice(0,10);
try{
  const cohorts=stagger?[users.slice(0,4700),users.slice(4700)]:[users];
  for(const group of cohorts){
    if(group!==cohorts[0])await pause(61000);
    await wave('Request sign-in code',group,async u=>{
      const c=await call(u,'auth/request',{role:u.role,email:u.email});
      assert.equal(codes.get(c.id).to,u.email);u.auth={id:c.id,code:codes.get(c.id).code};
    });
    await wave('Verify sign-in',group,async u=>assert((await call(u,'auth/verify',u.auth)).ok));
  }
  assert.equal(new Set(users.map(u=>u.cookie)).size,users.length);
  await wave('Verify account',users,async u=>assert.equal((await call(u,'me')).user.email,u.email));
  const redirect=new URL((await call(a,'schedule/connect',{})).url);
  await call(a,'schedule/callback?code=mock&state='+redirect.searchParams.get('state'),null,303);
  const w=await call(a,'schedule/window',{name:'Offline evaluation',round:'Online',first:day(5),last:day(5),
    deadline:day(4)+'T10:00',start:'10:00',end:'14:00',reminder:30});
  const window=w.id;
  const participants=users.filter(u=>u.role!=='admin');
  const badges=async(name,expected)=>wave(name,participants,async u=>{
    assert.deepEqual(await call(u,'schedule/pending-forms'),expected);
  });
  await badges('Before invitations',[]);
  assert.equal((await call(a,'schedule/invite',{window,action:'invite'})).count,authors.length);
  await badges('Form badge visible',[window]);
  const body=(u,update=false)=>({window,slots:(u.role==='judge'?[1,2,3,4]:[1+Math.floor((u.id-1)/judges),4]).map(id=>({id,preferred:false})),
    notes:update?'Revision':'First',approval:update?u.grant:undefined});
  await wave('Initial form',authors,async u=>call(u,'schedule/respond',body(u)));
  await badges('Form badge cleared',[]);
  await wave('Blocked duplicate',authors,async u=>call(u,'schedule/respond',body(u),409));
  await wave('Request one edit',authors,async u=>{u.grant=(await call(u,'schedule/request-update',{window})).id});
  await wave('Admin badge',staff,async u=>assert.deepEqual(await call(u,'schedule/request-count'),{judge:judges,team:teams}));
  const list=await call(a,'schedule/requests');
  assert.equal(list.length,authors.length);
  await wave('Inspect received response',authors,async (u,i)=>{
    const r=await call(staff[i%admins],'schedule/response?window='+window+'&kind='+u.role+'&id='+u.id);
    assert.equal(r.notes,'First');assert.equal(r.slots.length,u.role==='judge'?4:2);
  });
  await wave('Admin approval',authors,async (u,i)=>call(staff[i%admins],'schedule/decide',{id:u.grant,state:'Approved'}));
  assert.deepEqual(await call(a,'schedule/request-count'),{judge:0,team:0});
  await wave('Approved revision',authors,async u=>call(u,'schedule/respond',body(u,true)));
  await wave('Deny approval reuse',authors,async u=>call(u,'schedule/respond',body(u,true),409));
  assert.equal(sql("SELECT COUNT(*) n FROM slot_requests WHERE state='Used'").get().n,authors.length);
  assert.equal(sql('SELECT count(DISTINCT decided_by) n FROM slot_requests').get().n,admins);
  const query='schedule/plan?window='+window;
  const first=(await call(a,query))[0];
  await call(a,'schedule/book',{window,confirm:true,rows:[{team:first.id,absent:true,stamp:first.stamp}]});
  assert((await call(a,query))[0].absent);assert.equal(sql('SELECT count(*) n FROM meetings').get().n,0);
  await call(a,'schedule/restore-team',{window,team:first.id});
  let batches=0;
  for(let i=0;i<teams;i+=100){
    const admin=staff[batches++%admins];
    const plan=await call(admin,query);assert.equal(plan.length,teams-i);
    const rows=plan.slice(0,100).map(t=>{
      assert(t.suggested);return {team:t.id,slot:t.suggested,stamp:t.stamp};
    });
    assert.equal((await call(admin,'schedule/book',{window,confirm:true,rows})).ids.length,rows.length);
  }
  const until=Date.now()+180000;
  while(sql("SELECT COUNT(*) n FROM email_jobs WHERE status='sent'").get().n<authors.length+5*teams){
    assert(Date.now()<until);await schedule.tick();await pause(20);
  }
  assert.equal(sql("SELECT count(*) n FROM meetings WHERE sync_status='Synced' AND status='Scheduled'").get().n,teams);
  assert.equal(sql("SELECT count(DISTINCT meet_url) n FROM meetings").get().n,teams);
  assert.equal(sql('SELECT count(*) n FROM (SELECT judge_id,starts_at FROM meetings JOIN meeting_judges ON meeting_id=id GROUP BY judge_id,starts_at HAVING count(*)>1)').get().n,0);
  await wave('Private calendar',participants,async u=>{
    const v=await call(u,'schedule/overview');
    assert.deepEqual(v.pendingForms,[]);
    assert(!v.people&&!v.google);
    assert.equal(v.meetings.length,u.role==='judge'?3:1);
    for(const m of v.meetings)assert(m.meet_url&&!m.attendees&&(u.role==='judge'?m.judges[0].id===u.id:m.team_id===u.id));
    if(u.member)assert(!v.mine);else assert.equal(v.mine.notes,'Revision');
    assert.equal(notices.get(u.email),u.role==='judge'?4:u.member?1:2);
  });
  await wave('Admin calendar',staff,async u=>{
    const data=await call(u,'schedule/overview');assert.equal(data.people.length,authors.length);assert.equal(data.meetings.length,teams);
  });
  let extra;
  if(bulk){
    const original=sql('SELECT id,starts_at,meet_url,revision,google_event_id FROM meetings ORDER BY id').all();
    const reason='Evaluation postponed for the new timetable';
    const check=async(action,admin)=>{
      const cancel=action==='cancel',at=Date.now();
      const items=sql('SELECT id,revision FROM meetings ORDER BY id').all();
      const request=cancel?{action,reason,items}:{action,unit:'date',value:day(6),items};
      const preview=await call(admin,'schedule/bulk-preview',request);
      assert.equal(preview.rows.length,teams);assert.equal(preview.notices,teams*5);
      assert.equal(preview.conflicts,0);assert.equal(preview.manual,cancel?0:teams);
      const previewMs=Date.now()-at;
      const result=await call(admin,'schedule/bulk-apply',{...request,stamp:preview.stamp,confirm:true,manual:!cancel});
      assert.equal(result.count,teams);
      const commitMs=Date.now()-at-previewMs,deadline=Date.now()+180000;
      const sent=authors.length+5*teams*(cancel?3:2);
      // Cancellation mail may finish before Calendar. Both workers must finish.
      while(sql("SELECT COUNT(*) n FROM email_jobs WHERE status='sent'").get().n<sent||
          sql("SELECT 1 FROM meetings WHERE sync_status!='Synced'").get()){
        assert(Date.now()<deadline,'Notification processing timed out');
        assert(!sql("SELECT 1 FROM meetings WHERE sync_status IN ('Failed','Discrepancy')").get());
        await schedule.tick();await pause(10);
      }
      assert.equal((cancel?f.deletes:f.updates).size,teams);
      const rows=sql('SELECT * FROM meetings ORDER BY id').all();
      assert.equal(rows.length,teams);
      for(const [i,m] of rows.entries()){
        assert.equal(m.google_event_id,original[i].google_event_id);
        assert.equal(m.starts_at,original[i].starts_at+86400000);
        assert.equal(m.status,cancel?'Cancelled':'Scheduled');
        assert.equal(m.meet_url,cancel?null:original[i].meet_url);
        assert.equal(m.sync_status,'Synced');
      }
      assert(!sql('SELECT 1 FROM calendar_holds').get());
      assert(!sql('SELECT 1 FROM bulk_wait').get());
      const syncedMs=Date.now()-at;
      await wave('Read calendars after '+action,participants,async u=>{
        const v=await call(u,'schedule/overview');
        assert.equal(v.meetings.length,u.role==='judge'?3:1);
        assert(!v.google&&!v.people);
        for(const m of v.meetings){
          assert.equal(m.status,cancel?'Cancelled':'Scheduled');
          assert.equal(m.starts_at,original[m.id-1].starts_at+86400000);
          assert.equal(m.meet_url,cancel?null:original[m.id-1].meet_url);
          if(cancel)assert.equal(m.cancellation_reason,reason);
        }
        assert.equal(notices.get(u.email),(u.role==='judge'?4:u.member?1:2)+(u.role==='judge'?3:1)*(cancel?2:1));
      });
      return {action,meetings:teams,previewMs,commitMs,syncedMs,emails:teams*5};
    };
    extra={syntheticDailyLimit:f.cfg.dailyLimit,move:await check('move',staff[1]),cancel:await check('cancel',staff[2])};
    assert.equal(sql("SELECT COUNT(*) n FROM email_jobs WHERE body LIKE ?").get('%'+reason+'%').n,5*teams);
  }
  await wave('Logout',users,async u=>assert((await call(u,'logout',{})).ok));
  assert.equal(sql('PRAGMA integrity_check').get().integrity_check,'ok');assert.equal(sql('PRAGMA foreign_key_check').all().length,0);
  assert.equal(f.stats().mailCount,users.length+authors.length+(bulk?15:5)*teams);
  console.log(JSON.stringify({scope:'Loopback HTTP, SQLite, immediate synthetic email and Google responses',runtime:process.version,platform:process.platform,
    users:users.length,admins,teams,judges,members:teams*4,formAuthors:authors.length,bookings:teams,batches,limit,peerLimit:f.cfg.ipLimit,
    bulk:extra,importMs:f.importMs,elapsedMs:Date.now()-start,...f.stats(),unexpectedFailures:0,database:'ok',waves},null,2));
}finally{await f.close()}

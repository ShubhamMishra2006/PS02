// New disposable SQLite database for every run. No external services or real addresses.
import {fixture,profiles,summary} from './event-fixture.js';
import {pause} from './helper.js';
import assert from 'node:assert/strict';
const profile=process.argv[2]||'above',mode=process.argv[3]||'fast';
assert(profile!=='portals'&&Object.hasOwn(profiles,profile)&&['fast','paced'].includes(mode));
const limit=Number(process.argv[4]||1000);
assert(Number.isInteger(limit)&&limit>0&&limit<=6000);
const f=await fixture(profile,mode,limit);
const {admins,judges,users,sql,call,schedule,notices,codes,cfg}=f;
const a=users[0],start=Date.now(),waves=[];
async function wave(name,fn,group=users){
  const began=performance.now();
  const results=await Promise.allSettled(group.map(async u=>{
    const t=performance.now();await fn(u);return performance.now()-t;
  }));
  const failed=results.filter(r=>r.status==='rejected');
  if(failed.length){console.error(name,failed.length,failed[0].reason);throw Error('Wave failed')}
  waves.push({name,count:group.length,wallMs:Math.round(performance.now()-began),...summary(results.map(r=>r.value))});
}
async function waitFor(ok){
  const end=Date.now()+600000;
  while(!ok()){
    assert(Date.now()<end,'Worker timeout');
    assert(!sql("SELECT 1 FROM email_jobs WHERE status='failed'").get(),'Mail failed');
    assert(!sql("SELECT 1 FROM meetings WHERE sync_status='Failed'").get(),'Calendar failed');
    await schedule.tick();await pause(20);
  }
}
const day=d=>new Date(Date.now()+d*86400000).toISOString().slice(0,10);
try{
  await wave('Request OTP',async u=>{
    const answer=await call(u,'auth/request',{role:u.role,email:u.email});
    assert(!answer.code);u.challenge=answer;
  });
  if(profile==='peak'){
    // Confirm the configured peer boundary while still in the first minute.
    await call(a,'auth/request',{role:a.role,email:a.email},429);
  }
  await wave('Verify OTP',async u=>{
    const c=u.challenge;
    while(c.pending){await pause(4000+u.id%701);Object.assign(c,await call(u,'auth/status',{id:c.id}))}
    const sent=codes.get(c.id);assert.equal(sent.to,u.email);
    assert((await call(u,'auth/verify',{id:c.id,code:sent.code})).ok);
  });
  await wave('Session identity',async u=>{
    const me=(await call(u,'me')).user;assert.equal(me.role,u.role);assert.equal(me.email,u.email);
  });
  assert.equal(new Set(users.map(u=>u.cookie)).size,users.length);
  const redirect=new URL((await call(a,'schedule/connect',{})).url);
  await call(a,'schedule/callback?code=mock&state='+redirect.searchParams.get('state'),null,303);
  const win=await call(a,'schedule/window',{name:'Offline pilot',round:'Online',first:day(5),last:day(5),
    deadline:day(4)+'T10:00',start:'10:00',end:'14:00',reminder:30});
  assert.equal(win.count,16);
  let queued=0;
  // Concurrent organizers submit the same request. There should be only one set of notices.
  await wave('Duplicate invite check',async u=>{
    const count=(await call(u,'schedule/invite',{window:win.id,action:'invite'})).count;queued+=count;
  },users.slice(0,3));
  assert.equal(queued,2*judges);
  await wave('Respond or read',async u=>{
    if(u.role==='admin'){assert((await call(u,'schedule/log')).audit.length);return}
    if(u.member){const v=await call(u,'schedule/overview');assert(!v.people&&!v.mine);return}
    await call(u,'schedule/respond',{window:win.id,notes:u.email,slots:[{id:1+u.id%16,preferred:true}]});
  });
  assert.equal(sql('SELECT count(*) n FROM form_responses').get().n,2*judges);
  await call(users.at(-1),'schedule/respond',{},403);
  await call(users[admins],'schedule/log',null,403);
  const bookStart=performance.now();
  let batches=0;
  for(let i=0;i<judges;i+=100){
    const organizer=users[(batches+1)%admins];
    const plan=await call(organizer,'schedule/plan?window='+win.id);
    assert.equal(plan.length,judges-i);
    const rows=plan.slice(0,100).map(t=>{
      assert.equal(t.suggested,1+t.id%16);
      return {team:t.id,slot:t.suggested,stamp:t.stamp};
    });
    const body={window:win.id,confirm:true,rows};
    assert.equal((await call(organizer,'schedule/book',body)).ids.length,rows.length);
    if(!batches)await call(a,'schedule/book',body,409);
    batches++;
  }
  const bookingMs=Math.round(performance.now()-bookStart);
  const scheduled=()=>sql("SELECT count(*) n FROM meetings WHERE status='Scheduled' AND sync_status='Synced'").get().n;
  await waitFor(()=>scheduled()===judges);
  const jobs=()=>sql("SELECT count(*) n FROM email_jobs WHERE status='sent'").get().n;
  await waitFor(()=>jobs()===7*judges);
  const actors=sql("SELECT count(DISTINCT actor) n FROM schedule_audit WHERE action='Reserved'").get().n;
  assert.equal(actors,batches);
  await wave('Calendar visibility',async u=>{
    const v=await call(u,'schedule/overview');
    if(u.role==='admin'){
      assert.equal(v.people.length,2*judges);assert.equal(v.meetings.length,judges);
      assert(!notices.has(u.email));return;
    }
    assert.equal(v.meetings.length,1);
    const m=v.meetings[0];
    assert.equal(m.team_id,u.id);assert.equal(m.judges[0].id,u.id);
    assert.equal(m.slot_id,1+u.id%16);assert(m.meet_url&&!m.attendees&&!v.people);
    if(!u.member)assert.equal(v.mine.notes,u.email);
    assert.equal(notices.get(u.email),u.member?1:2);
  });
  await wave('Logout',async u=>assert((await call(u,'logout',{})).ok));
  assert.equal(sql('SELECT count(*) n FROM sessions WHERE revoked_at IS NULL').get().n,0);
  assert.equal(sql('PRAGMA integrity_check').get().integrity_check,'ok');
  assert.equal(sql('PRAGMA foreign_key_check').all().length,0);
  const quota=sql('SELECT SUM(used) n FROM mail_quota').get().n;
  assert.equal(quota,users.length+7*judges);
  assert.equal(f.stats().mailCount,quota);
  console.log(JSON.stringify({profile,mode,scope:'Loopback HTTP, disposable SQLite, mock mail and Calendar',
    runtime:process.version,platform:process.platform,admins,judges,participants:4*judges,users:users.length,
    socketLimit:limit,importMs:f.importMs,bookings:scheduled(),batches,bookingMs,bookingAdmins:actors,
    invitations:queued,confirmations:jobs()-queued,quota,mailRate:mode==='paced'?cfg.mailRate:null,
    ...f.stats(),failed:0,elapsedMs:Date.now()-start,integrity:'ok',waves},null,2));
}finally{await f.close()}

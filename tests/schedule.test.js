import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,teamLogin,pause} from './helper.js';
const date=d=>new Date(Date.now()+d*86400000).toISOString().slice(0,10);
const windowBody={name:'Demo',round:'Online',first:date(8),last:date(8),start:'10:00',end:'11:00',
  minutes:15,buffer:5,deadline:date(7)+'T11:00',reminder:15};
async function env(t,overrides){
  const a=await setup(t,overrides),admin=await a.login('admin'),judge=await a.login('judge01');
  const get=async(p,u=admin,status=200)=>(await a.call('schedule/'+p,null,u,status)).data;
  const post=async(p,b,u=admin,status=200)=>(await a.call('schedule/'+p,b,u,status)).data;
  const plan=async (id=1,edit=0)=>get('plan?window='+id+'&edit='+edit);
  const booking=(rows,window=1,edit=0)=>({window,edit,confirm:true,rows:rows.map(x=>({team:x.id,stamp:x.stamp,slot:x.suggested,manual:false}))});
  const first=async()=>booking([(await plan()).find(x=>x.id===1)]);
  return {...a,admin,judge,get,post,plan,booking,first};
}
test('Window boundaries and conversion to UTC, durations, buffer, deadline and role checks',async t=>{
  const {get,post,admin,judge}=await env(t);
  await post('window',windowBody,judge,403);
  for(const b of [{minutes:0},{last:date(6)},{deadline:date(-1)+'T11:00'},{buffer:-1},{start:'25:11'}])
    await post('window',{...windowBody,...b},admin,400);
  const r=await post('window',windowBody);assert.equal(r.count,3);
  const data=await get('overview?window='+r.id);
  assert.equal(new Date(data.slots[0].start_at).toISOString().slice(11,16),'04:30');
  assert.equal(data.slots[1].start_at-data.slots[0].end_at,300000);
  await get('plan?window=1',judge,403);await get('log',judge,403);
});
test('Private form updates preserve ranking and notes. Only the leader may submit',async t=>{
  const {get,post,judge,call,sql}=await env(t),leader=await teamLogin(call),member=await teamLogin(call,1,2);
  const b={window:1,notes:'Accessible room',slots:[{id:3,preferred:false},{id:1,preferred:false}]};
  await post('respond',b,member,403);
  const grant=async u=>{
    const {id}=await post('request-update',{window:1},u);
    await post('decide',{id,state:'Approved'});
    return id;
  };
  b.approval=await grant(leader);
  await post('respond',{...b,slots:[]},leader,400);
  await post('respond',{...b,slots:[b.slots[0],b.slots[0]]},leader,400);
  await post('respond',{...b,slots:[{id:99,preferred:true}]},leader,400);
  await post('respond',b,leader);
  const own=await get('overview',leader);
  assert.deepEqual(own.mine.slots.map(x=>x.id),[3,1]);assert(own.mine.submitted);
  assert(!own.people&&!own.google&&!own.attendees);
  assert(!(await get('overview',member)).mine);assert(!JSON.stringify(await get('overview',judge)).includes(b.notes));
  b.slots.reverse();b.slots[0].preferred=true;
  b.approval=await grant(judge);
  await post('respond',b,judge);assert.equal((await get('overview',judge)).mine.slots[0].preferred,0);
  sql('UPDATE schedule_windows SET deadline=0').run();await post('respond',b,leader,409);
});
test('Invites are personalized and idempotent. Only nonrespondents get a daily reminder',async t=>{
  const {post,sql}=await env(t);
  const invite={window:1,action:'invite'},remind={...invite,action:'remind'};
  assert.equal((await post('invite',invite)).count,24);
  assert.equal((await post('invite',invite)).count,0);
  const count=sql('SELECT count(*) n FROM form_responses').get().n;
  assert.equal((await post('invite',remind)).count,24-count);
  assert.equal((await post('invite',remind)).count,0);
  assert.match(sql("SELECT body FROM email_jobs WHERE recipient='judge01@techfiesta.test'").get().body,/#availability\/1/);
});
test('Shared-panel matching, ranked suggestions, no shared slot and missing response confirmation',async t=>{
  const {plan,post,booking,admin}=await env(t);
  const p=await plan(),r=id=>p.find(x=>x.id===id);
  assert.equal(r(1).suggested,1);assert.equal(r(2).judges.length,2);
  assert.match(r(7).reason,/shared/);assert.match(r(5).reason,/No assigned/);
  const missing=r(3);assert(!missing.suggested&&missing.missing);
  const b=booking([missing]);b.rows[0].slot=4;
  await post('book',b,admin,409);b.rows[0].manual=true;await post('book',b);
});
test('Bulk review rejects conflicts atomically, including simultaneous judges and stale preferences',async t=>{
  const {plan,booking,post,admin,sql,judge}=await env(t);
  const p=await plan(),b=booking(p.slice(0,2));b.rows[0].slot=2;b.rows[1].slot=2;
  await post('book',b,admin,409);assert.equal(sql('SELECT count(*) n FROM meetings').get().n,0);
  const {id}=await post('request-update',{window:1},judge);
  await post('decide',{id,state:'Approved'});
  await post('respond',{window:1,approval:id,notes:'Updated',slots:[{id:1,preferred:true}]},judge);
  await post('book',booking([p[0]]),admin,409);
});
test('Two admin sessions racing for a judge or the same team cannot double-book',async t=>{
  const {login,call,plan,admin,booking,sql}=await env(t),other=await login('admin');
  const p=await plan(),a=booking([p[0]]),b=booking([p[1]]);
  a.rows[0].slot=2;b.rows[0].slot=2;
  const results=await Promise.all([call('schedule/book',a,admin,0),call('schedule/book',b,other,0),call('schedule/book',a,other,0)]);
  assert.deepEqual(results.map(x=>x.status).sort(),[200,409,409]);
  assert.equal(sql('SELECT count(*) n FROM meetings').get().n,1);
});
test('Buffer applies across windows, even if the meeting ends at the other start',async t=>{
  const {post,plan,booking}=await env(t);
  const w=await post('window',windowBody),w2=await post('window',{...windowBody,start:'10:15',buffer:0,round:'Finale'});
  const p=(await plan(w.id))[0],b=booking([p],w.id);b.rows[0].manual=true;b.rows[0].slot=p.valid[0].id;await post('book',b);
  const rows=await plan(w2.id);
  assert.equal(rows[0].valid.length,2);assert.equal(rows[1].valid.length,2);
});
test('Book, update same event, isolate calendars, notify all attendees and cancel',async t=>{
  const {get,post,call,plan,booking,sql,judge,admin}=await env(t);
  const p=await plan();const {ids}=await post('book',booking(p.filter(t=>t.suggested)));
  assert(ids.length>1);
  const team=await teamLogin(call,2,2),meetings=(await get('overview',team)).meetings;
  assert.equal(meetings.length,1);const m=meetings[0];assert.equal(m.judges.length,2);
  assert(!m.attendees&&!m.google_event_id&&!m.request_id&&!m.meet_url);
  await post('change',{...m,action:'cancel'},team,403);
  assert((await get('overview',judge)).meetings.every(m=>[1,2,3].includes(m.team_id)));
  assert.equal(sql("SELECT count(*) n FROM email_jobs WHERE category='meeting' AND reference_id=?").get(m.id).n,5);
  const before=sql('SELECT * FROM meetings WHERE id=?').get(m.id);
  const r=(await plan(1,m.id))[0],b=booking([r],1,m.id);b.rows[0].slot=r.valid.find(v=>v.id!==m.slot_id).id;
  await post('book',b);const after=sql('SELECT * FROM meetings WHERE id=?').get(m.id);
  assert.equal(before.google_event_id,after.google_event_id);assert.notEqual(before.starts_at,after.starts_at);
  await post('change',{id:m.id,action:'cancel',revision:1},admin,409);
  await post('change',{id:m.id,action:'cancel',revision:2});
  assert.equal((await get('overview',team)).meetings[0].status,'Cancelled');
});
test('Judge completion and absence require assignment. Reminder jobs deduplicate',async t=>{
  const {get,post,plan,booking,sql,judge,login,schedule}=await env(t);
  await post('book',booking((await plan()).slice(0,2)));
  sql('UPDATE schedule_windows SET reminder=10080').run();
  await schedule.tick();await schedule.tick();
  assert.equal(sql("SELECT count(*) n FROM email_jobs WHERE subject LIKE '%Meeting reminder%'").get().n,9);
  const ms=(await get('overview',judge)).meetings;
  await post('change',{...ms[0],action:'Completed'},await login('judge03'),403);
  await post('change',{...ms[0],action:'Completed'},judge);
  await post('change',{...ms[1],action:'Team absent'},judge);
  assert.deepEqual((await get('overview',judge)).meetings.map(m=>m.status),['Completed','Team absent']);
});
test('Daily email quota and failed mail retry never erase a reservation',async t=>{
  const {get,post,first,sql,mail,cfg}=await env(t,{dailyLimit:3,enforceQuota:true});
  await post('book',await first());await pause(15);
  const log=await get('log'),failed=log.jobs.find(x=>x.status==='failed');
  assert(failed);assert.equal((await get('overview')).meetings[0].status,'Scheduled');
  cfg.dailyLimit=20;
  await post('retry',{id:failed.id});await pause(10);
  assert.equal(sql('SELECT attempts FROM email_jobs WHERE id=?').get(failed.id).attempts,2);
});

for(const operation of ['move','cancel']){
  test('Failed '+operation+' holds the original slot until Calendar confirms the change',async t=>{
    const {post,sql,cfg,plan,booking,first,schedule}=await env(t);
    const request=await first();request.rows[0].slot=2;
    await post('book',request);await pause(30);
    assert.equal(sql('SELECT status FROM meetings WHERE id=1').get().status,'Scheduled');
    const available=async()=> (await plan()).find(t=>t.id===2).valid.some(s=>s.id===2);
    assert.equal(await available(),false);
    cfg.transport=async()=>"offline";cfg.demo=false;
    sql("UPDATE meetings SET sync_status='Synced' WHERE id=1").run();
    if(operation==='move'){
      const edit=booking(await plan(1,1),1,1);edit.rows[0].slot=1;
      await post('book',edit);
    }else await post('change',{id:1,revision:1,action:'cancel'});
    await pause(30);
    assert.equal(sql('SELECT sync_status FROM meetings WHERE id=1').get().sync_status,'Failed');
    assert.equal(sql('SELECT slot_id FROM calendar_holds').get().slot_id,2);
    assert.equal(await available(),false);
    cfg.demo=true;
    await post('change',{id:1,action:'retry',revision:2});await pause(30);await schedule.tick();
    assert.equal(sql('SELECT count(*) n FROM calendar_holds').get().n,0);
    assert.equal(await available(),true);
  });
}

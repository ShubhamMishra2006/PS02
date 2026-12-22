// Local-only paired judges and leaders. Network requests to providers are disabled.
import assert from 'node:assert/strict';
import {setup,pause} from './helper.js';
const pairs=500, clients=[], waves=[];
let cleanup, total=0;
const {sql,store,login,call,schedule}=await setup({after:fn=>cleanup=fn},{autoSeed:false});
const day=i=>new Date(Date.now()+86400000*i).toISOString().slice(0,10);
const time=Date.now();
try{
  store.tx(()=>{
    sql("INSERT INTO problems VALUES('HC','Healthcare','Test','Test')").run();
    for(let id=1;id<=pairs;id++){
      const j='j'+id+'@example.test',t='t'+id+'@example.test';
      sql("INSERT INTO judges VALUES(?,?,?,?, 'Test','Healthcare',1)").run(id,'J'+id,'Judge '+id,j);
      sql("INSERT INTO teams VALUES(?,?,?,'Institute','HC','Test',NULL,1,1)").run(id,'T'+id,'Team '+id);
      sql("INSERT INTO team_members(team_id,name,role,email) VALUES(?,?,'Team lead',?)").run(id,'Lead '+id,t);
      sql("INSERT INTO assignments(judge_id,team_id,assigned_by,assigned_at) VALUES(?,?,'fixture',?)").run(id,id,time);
      for(const [role,email] of [['judge',j],['team',t]]) clients.push({id,role,email,first:1+(id%8),next:1+((id+1)%8)});
    }
  });
  const admin=await login('admin');
  const act=async(path,data)=>(await call('schedule/'+path,data,admin)).data;
  const win=await act('window',{name:'Synthetic panel trial',round:'Online',start:'10:00',end:'12:00',first:day(5),last:day(5),deadline:day(4)+'T16:00'});
  assert.equal(win.count,8);
  assert.equal((await act('invite',{window:win.id,action:'invite'})).count,1000);
  async function wave(name,fn){
    const start=performance.now(),results=await Promise.allSettled(clients.map(async c=>{
      const t=performance.now();await fn(c);return performance.now()-t;
    }));
    const fail=results.find(r=>r.status==='rejected');
    if(fail)throw fail.reason;
    const vals=results.map(r=>r.value).sort((a,b)=>a-b);
    waves.push({name,requests:clients.length,errors:0,ms:Math.round(performance.now()-start),p95:Math.round(vals[949]),max:Math.round(vals.at(-1))});
    total+=clients.length;
  }
  await wave('Request OTP',async c=>{c.otp=(await call('auth/request',{role:c.role,email:c.email})).data});
  await wave('Verify OTP',async c=>{c.cookie=(await call('auth/verify',c.otp)).cookie;assert(c.cookie)});
  await wave('Submit availability',async c=>{
    await call('schedule/respond',{window:win.id,slots:[{id:c.first,preferred:c.role==='judge'},{id:c.next,preferred:false}],notes:c.role+c.id},c.cookie);
  });
  const batchStart=Date.now();let batches=0;
  for(let k=0;k<pairs;k+=100){
    const plans=await act('plan?window='+win.id);
    assert.equal(plans.length,pairs-k);
    const rows=plans.slice(0,100).map(r=>{
      assert.equal(r.suggested,1+r.id%8);assert.equal(r.judges[0].id,r.id);
      return {slot:r.suggested,team:r.id,stamp:r.stamp};
    });
    assert.equal((await act('book',{window:win.id,confirm:true,rows})).ids.length,100);batches++;
  }
  const scheduled=()=>sql("SELECT COUNT(*) n FROM meetings WHERE status='Scheduled' AND sync_status='Simulated'").get().n;
  for(let i=0;i<50&&scheduled()<pairs;i++){await schedule.tick();await pause(10)}
  await schedule.tick();
  const bookingMs=Date.now()-batchStart;
  assert.equal(scheduled(),pairs);
  const messages=sql("SELECT COUNT(*) n FROM email_jobs WHERE status='simulated'").get().n;
  assert.equal(messages,2000);
  await wave('Read private confirmation and own preferences',async c=>{
    const {data}=await call('schedule/overview',null,c.cookie);
    assert.equal(data.meetings.length,1);assert.equal(data.meetings[0].team_id,c.id);
    assert.equal(data.meetings[0].slot_id,c.first);assert.equal(data.meetings[0].judges[0].id,c.id);
    assert.equal(data.mine.notes,c.role+c.id);assert(!data.people&&!data.meetings[0].attendees);
  });
  await wave('Logout',async c=>assert((await call('logout',{},c.cookie)).data.ok));
  console.log(JSON.stringify({scope:'Synthetic loopback HTTP, simulated Calendar and email. Admin traffic excluded from wave counts.',
    node:process.version,platform:process.platform,judges:pairs,leaders:pairs,bookings:scheduled(),batches,bookingMs,messages,requests:total,failed:0,waves,ms:Date.now()-time},null,2));
}finally{await cleanup()}

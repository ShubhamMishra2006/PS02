// Repeat the badge reads over time, using a disposable portal with simulated mail.
// All sessions hit the same loopback address. Only this fixture raises its sign-in limit.
import assert from 'node:assert/strict';
import {fixture,summary} from './event-fixture.js';
import {pause} from './helper.js';
const f=await fixture('portals','fast',1000);
const {users,call,codes,sql}=f;
const staff=users.filter(u=>u.role==='admin'),participants=users.filter(u=>u.role!=='admin');
const authors=participants.filter(u=>!u.member),admin=staff[0];
const day=d=>new Date(Date.now()+86400000*d).toISOString().slice(0,10);
const results=[];
async function stage(name,expected){
  const start=performance.now(),times=[],adminTimes=[];
  const run=async (u,offset,admin)=>{
    await pause(Math.max(0,offset-(performance.now()-start)));
    const t=performance.now();
    if(admin)assert.deepEqual(await call(u,'schedule/request-count'),{judge:0,team:0});
    else assert.deepEqual(await call(u,'schedule/pending-forms'),expected);
    (admin?adminTimes:times).push(performance.now()-t);
  };
  // One form refresh per participant spread over 14 seconds. Each admin polls twice, 8 s apart.
  await Promise.all([...participants.map((u,i)=>run(u,14000*i/participants.length,false)),
    ...staff.flatMap((u,i)=>[0,8000].map(t=>run(u,t+6000*i/staff.length,true)))]);
  results.push({name,elapsedMs:Math.round(performance.now()-start),forms:times.length,adminPolls:adminTimes.length,
    formMs:summary(times),adminMs:summary(adminTimes)});
  console.error(name,'verified',times.length,'form reads and',adminTimes.length,'admin reads');
}
try{
  const start=Date.now();
  await Promise.all(users.map(async u=>{
    const c=await call(u,'auth/request',{role:u.role,email:u.email});
    assert.equal(codes.get(c.id).to,u.email);
    assert((await call(u,'auth/verify',{id:c.id,code:codes.get(c.id).code})).ok);
  }));
  console.error('Account verification complete',Date.now()-start);
  const create=async n=>(await call(admin,'schedule/window',{name:'Form '+n,round:'Online',
    first:day(7),last:day(7),deadline:day(n)+'T09:00',start:'10:00',end:'13:00'})).id;
  const early=await create(3),late=await create(5);
  const invite=id=>call(admin,'schedule/invite',{action:'invite',window:id});
  const respond=async window=>{
    const slot=sql('SELECT id FROM slots WHERE window_id=? ORDER BY start_at LIMIT 1').get(window).id;
    await Promise.all(authors.map(u=>call(u,'schedule/respond',{window,slots:[{id:slot,preferred:false}],notes:''})));
  };
  await invite(late);
  console.error('First invitations queued',Date.now()-start);
  await stage('One invitation',[late]);
  await invite(early);await stage('Two invitations, earlier deadline first',[early,late]);
  await respond(early);await stage('One remaining',[late]);
  await respond(late);await stage('All answered',[]);
  assert.equal(sql('PRAGMA integrity_check').get().integrity_check,'ok');
  console.log(JSON.stringify({scope:'Four paced badge checks per judge and team account with concurrent admin checks. Synthetic upstream replies.',
    users:users.length,peerLimit:f.cfg.ipLimit,participants:participants.length,authors:authors.length,admins:staff.length,
    results,...f.stats(),unexpectedFailures:0},null,2));
}catch(e){console.error('Stopped with',f.stats());throw e}finally{await f.close()}

// Real timers, per-client status polling and 80ms fake provider acknowledgements.
import {fixture,profiles,summary} from './event-fixture.js';
import {pause} from './helper.js';
import assert from 'node:assert/strict';
const profile=process.argv[2]||'peak';
assert(Object.hasOwn(profiles,profile));
const f=await fixture(profile,'paced',1500);
const {users,admins,judges,call,codes,sql,cfg}=f;
const start=Date.now(),delays=[],untilReady=[],polls={n:0};
let pending=0;
try{
  const results=await Promise.allSettled(users.map(async(u,i)=>{
    const t=Date.now();
    const c=await call(u,'auth/request',{role:u.role,email:u.email});
    assert(!c.code);
    if(c.pending)pending++;
    while(c.pending){
      await pause(3500+(i*571%1800));
      Object.assign(c,await call(u,'auth/status',{id:c.id}));polls.n++;
    }
    const sent=codes.get(c.id);
    assert.equal(sent.to,u.email);
    delays.push(sent.at-t);
    assert((await call(u,'auth/verify',{id:c.id,code:sent.code})).ok);
    const me=(await call(u,'me')).user;
    assert.equal(me.email,u.email);assert.equal(me.role,u.role);
    untilReady.push(Date.now()-t);
  }));
  const failures=results.filter(r=>r.status==='rejected');
  if(failures.length)console.error(failures[0].reason);
  const out={profile,mode:'paced OTP only, simulated provider',admins,judges,participants:4*f.teams,teams:f.teams,peerLimit:cfg.ipLimit,users:users.length,
    rate:cfg.mailRate,providerDelayMs:80,pending,statusPolls:polls.n,verifiedIdentities:untilReady.length,
    failedUsers:failures.length,elapsedMs:Date.now()-start,fromLaunchToAckMs:summary(delays),
    fromLaunchToIdentityMs:summary(untilReady),...f.stats()};
  console.log(JSON.stringify(out,null,2));
  assert.equal(failures.length,0);assert.equal(codes.size,users.length);
  assert.equal(sql('SELECT COUNT(*) n FROM sessions').get().n,users.length);
}finally{await f.close()}

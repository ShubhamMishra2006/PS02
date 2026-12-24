import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,teamLogin,pause} from './helper.js';

async function until(fn){
  for(let i=0;i<400;i++){
    if(fn())return;
    await pause(10);
  }
  assert.fail('Background job timed out');
}
const preview='schedule/bulk-preview',apply='schedule/bulk-apply';
const move=(items,value=15,unit='minutes')=>({items,unit,value,action:'move'});
const confirmed=(b,p,manual=false)=>({...b,confirm:true,manual,stamp:p.stamp});

async function demo(t){
  const app=await setup(t);
  const {call,sql,login}=app;
  const a=await login('admin');
  const plan=(await call('schedule/plan?window=1',null,a)).data;
  const rows=[1,2,4,6].map(team=>{
    const p=plan.find(m=>m.id===team);
    return {team,stamp:p.stamp,slot:p.suggested};
  });
  await call('schedule/book',{window:1,confirm:true,rows},a);
  await until(()=>sql("SELECT count(*) n FROM meetings WHERE sync_status='Simulated'").get().n===4);
  const items=sql('SELECT id,revision FROM meetings ORDER BY id').all();
  const read=async who=>(await call('schedule/overview',null,who)).data;
  const check=async (b,who=a)=>(await call(preview,b,who)).data;
  return {...app,a,items,read,check};
}
test('Only admins can preview and commit. Confirmations bind to their session, input and booking revisions',async t=>{
  const {a,call,sql,login,check,items}=await demo(t);
  const b=move(items.slice(0,2)),other=await login('admin');
  const p=await check(b);
  assert.equal(p.conflicts,0);assert.equal(p.manual,0);
  assert.equal(sql('SELECT max(revision) v FROM meetings').get().v,1);
  for(const u of [await login('judge01'),await teamLogin(call)]){
    await call(preview,b,u,403);
    await call(apply,confirmed(b,p),u,403);
  }
  await call(apply,{...b,stamp:p.stamp},a,400);
  await call(apply,confirmed(b,p),other,409);
  await call(apply,confirmed({...b,value:30},p),a,409);
  await call(preview,move([items[0],items[0]]),a,400);
  await call(preview,move(items,'2027-02-30','date'),a,400);
  await call(preview,move(items,0),a,400);
  const q=await check(b,other);
  const both=await Promise.all([call(apply,confirmed(b,p),a,0),call(apply,confirmed(b,q),other,0)]);
  assert.deepEqual(both.map(r=>r.status).sort(),[200,409]);
  await call(apply,confirmed(b,p),a,409);
  assert.deepEqual(sql('SELECT revision FROM meetings ORDER BY id').all().map(r=>r.revision),[2,2,1,1]);
});
test('Busy judges, unavailable slots, past times, buffers and previous sync holds block the whole move',async t=>{
  const {a,items,check,sql,call}=await demo(t);
  const b=move([items[0],items[3]]),p=await check(b);
  assert.equal(p.conflicts,1);assert.match(p.rows[0].issues.join(),/busy/);
  await call(apply,confirmed(b,p,true),a,409);
  assert.equal(sql('SELECT max(revision) n FROM meetings').get().n,1);
  assert.match((await check(move([items[0]],30))).rows[0].issues.join(),/Team did not select/);
  assert.match((await check(move([items[0]],-1000,'hours'))).rows[0].issues.join(),/past/);
  const back=move([items[0]],-60);
  const clean=await check(back);assert.equal(clean.conflicts,0);
  sql('INSERT INTO calendar_holds SELECT 2,slot_id,starts_at-75*60000,starts_at-60*60000,5 FROM meetings WHERE id=1').run();
  assert.match((await check(back)).rows[0].issues.join(),/busy/);
  await call(apply,confirmed(back,clean,true),a,409);
  sql('UPDATE calendar_holds SET buffer=0').run();
  assert.equal((await check(back)).conflicts,0);
});
test('Direct confirmation is mandatory for custom hours. Private times stay out of forms and plans',async t=>{
  const {a,items,check,sql,call,read,login}=await demo(t);
  const b=move(items,4,'hours'),p=await check(b);
  assert.equal(p.conflicts,0);assert.equal(p.manual,4);
  await call(apply,confirmed(b,p),a,400);
  await call(apply,confirmed(b,p,true),a);
  const j=await login('judge01'),lead=await teamLogin(call);
  const privateSlot=sql('SELECT id FROM slots WHERE private_move=1').get().id;
  for(const u of [j,lead,a]){
    const data=await read(u);
    assert.equal(data.slots.length,12);assert(!data.slots.some(s=>s.id===privateSlot));
    const first=data.meetings.find(m=>m.id===1);
    assert.equal(first.starts_at,p.rows[0].from+4*3600000);
    assert.equal(first.ends_at-first.starts_at,900000);
  }
  const plan=(await call('schedule/plan?window=1',null,a)).data;
  assert(!plan.some(m=>m.valid.some(s=>s.id===privateSlot)));
  const req=await call('schedule/request-update',{window:1},j);
  await call('schedule/decide',{id:req.data.id,state:'Approved'},a);
  await call('schedule/respond',{window:1,approval:req.data.id,slots:[{id:privateSlot,preferred:false}],notes:''},j,400);
});
test('A common IST date keeps clock times and detects collisions between selected bookings from different days',async t=>{
  const {a,items,check,sql,call}=await demo(t);
  const start=sql('SELECT starts_at t FROM meetings WHERE id=1').get().t;
  const day=new Date(start+7*86400000+19800000).toISOString().slice(0,10);
  const b=move(items.slice(0,2),day,'date');
  const p=await check(b);assert.equal(p.conflicts,0);
  assert.equal(p.rows[0].to,start+7*86400000);
  sql('UPDATE meetings SET slot_id=7,starts_at=?,ends_at=? WHERE id=2').run(start+86400000,start+86400000+900000);
  const q=await check(b);
  assert.equal(q.conflicts,2);
  assert(q.rows.every(r=>r.issues.some(s=>s.includes('Overlaps selection'))));
  await call(apply,confirmed(b,q,true),a,409);
});
test('Cancellation validates a reason and rolls back all rows, mail and audit on mid-batch failure',async t=>{
  const {a,items,call,sql,check,read,login}=await demo(t);
  const reason='Hall A is unavailable.',b={items:items.slice(0,2),action:'cancel',reason};
  for(const value of [' ','x'.repeat(501),'a\nb',null])await call(preview,{...b,reason:value},a,400);
  const p=await check(b);
  await call(apply,confirmed({...b,reason:'Changed'},p),a,409);
  const snapshot=()=>['meetings','email_jobs','schedule_audit'].map(tbl=>sql('SELECT * FROM '+tbl+' ORDER BY rowid').all());
  const original=snapshot();
  sql("CREATE TRIGGER fail_second BEFORE UPDATE OF status ON meetings WHEN NEW.id=2 BEGIN SELECT RAISE(ABORT,'fixture rollback'); END").run();
  const messages=[];
  t.mock.method(console,'error',err=>messages.push(err.message));
  try{await call(apply,confirmed(b,p),a,500)}finally{console.error.mock.restore()}
  assert.deepEqual(messages,['fixture rollback']);
  assert.deepEqual(snapshot(),original);
  sql('DROP TRIGGER fail_second').run();
  await call(apply,confirmed(b,p),a);
  await call(apply,confirmed(b,p),a,409);
  for(const u of [a,await login('judge01'),await teamLogin(call),await teamLogin(call,1,2)]){
    const first=(await read(u)).meetings.find(m=>m.id===1);
    assert.equal(first.status,'Cancelled');assert.equal(first.meet_url,null);
    assert.equal(first.cancellation_reason,reason);
  }
  assert(!(await read(await teamLogin(call,6))).meetings.some(m=>m.cancellation_reason));
  assert.equal(sql("SELECT count(*) n FROM email_jobs WHERE body LIKE ?").get('%'+reason+'%').n,p.notices);
});
test('A failed Calendar patch keeps both previous slots held. Retry frees the chain in order and preserves both links',async t=>{
  const events=new Map(),patches=[],sent=[];
  let code,mode='blocked';
  const googleFetch=async(url,opt)=>{
    if(url.includes('oauth2.googleapis.com'))return Response.json({access_token:'mock',refresh_token:'test'});
    const body=JSON.parse(opt.body);
    if(opt.method==='POST'){
      const event={...body,hangoutLink:'https://meet.google.com/demo-'+events.size};
      events.set(body.id,event);return Response.json(event);
    }
    const id=new URL(url).pathname.split('/').at(-1);
    assert.equal(opt.method,'PATCH');
    assert(!body.conferenceData);
    patches.push(id);
    if(mode==='blocked')return new Response(null,{status:403});
    if(mode==='missing')return Response.json({...body,id});
    if(mode==='failure')return Response.json({...body,id,conferenceData:{createRequest:{status:{statusCode:'failure'}}}});
    if(mode==='different')return Response.json({...events.get(id),...body,hangoutLink:'https://meet.google.com/other'});
    const updated={...events.get(id),...body};events.set(id,updated);
    return Response.json(updated);
  };
  const {call,cfg,sql}=await setup(t,{demo:false,autoSeed:true,googleFetch,googleId:'client',googleSecret:'offline',
    origin:'https://event.invalid',transport:async job=>{
      if(job.subject.endsWith('sign-in code'))code=job.text.match(/\d{6}/)[0];else sent.push(job);
    }});
  const auth=await call('auth/request',{role:'admin',email:'admin@techfiesta.test'});
  const a=(await call('auth/verify',{id:auth.data.id,code})).cookie;
  const target=new URL((await call('schedule/connect',{},a)).data.url);
  const r=await fetch(cfg.testOrigin+'/api/schedule/callback?code=mock&state='+target.searchParams.get('state'),{redirect:'manual',headers:{cookie:a}});
  assert.equal(r.status,303);
  const date=new Date(Date.now()+86400000*5).toISOString().slice(0,10);
  await call('schedule/window',{name:'Trial',round:'Online',first:date,last:date,start:'10:00',end:'12:00',minutes:15,buffer:0,deadline:date+'T09:00',reminder:15},a);
  const rows=(await call('schedule/plan?window=1',null,a)).data.slice(0,2).map((m,i)=>({team:m.id,stamp:m.stamp,manual:true,slot:m.valid[i].id}));
  await call('schedule/book',{window:1,confirm:true,rows},a);
  const meetings=()=>sql('SELECT * FROM meetings ORDER BY id').all();
  await until(()=>meetings().every(m=>m.sync_status==='Synced')&&sent.length===9);
  const original=meetings(),[first,second]=original.map(m=>m.google_event_id);
  const b=move(original.map(({id,revision})=>({id,revision})));
  const p=(await call(preview,b,a)).data;
  assert.equal(p.manual,2);assert.equal(p.conflicts,0);
  await call(apply,confirmed(b,p,true),a);
  await until(()=>meetings()[1].sync_status==='Failed');
  assert.deepEqual(patches,[second]);assert.equal(sent.length,9);
  assert.equal(sql('SELECT count(*) n FROM calendar_holds').get().n,2);
  assert.equal(sql('SELECT count(*) n FROM bulk_wait').get().n,1);
  assert((await call('schedule/overview',null,a)).data.meetings.every(m=>!m.meet_url));
  const retry=()=>call('schedule/change',{id:original[1].id,revision:2,action:'retry'},a);
  for(mode of ['missing','failure','different']){
    await retry();
    await until(()=>meetings()[1].sync_status==='Discrepancy');
    assert.equal(sent.length,9);
    assert.equal(meetings()[1].meet_url,original[1].meet_url);
    assert.equal(meetings()[1].operation,'patch');
    assert.equal(meetings()[1].request_id,original[1].request_id);
  }
  mode='ok';await retry();
  await until(()=>meetings().every(m=>m.sync_status==='Synced')&&sent.length===18);
  assert.deepEqual(patches,[second,second,second,second,second,first]);
  assert(!sql('SELECT 1 FROM calendar_holds').get());
  assert(!sql('SELECT 1 FROM bulk_wait').get());
  for(const [i,m] of meetings().entries()){
    for(const key of ['google_event_id','request_id','meet_url'])assert.equal(m[key],original[i][key]);
    assert.equal(m.starts_at,original[i].starts_at+900000);
    const messages=sent.filter(mail=>mail.subject.endsWith('rescheduled')&&mail.text.includes(m.meet_url));
    assert.equal(messages.length,JSON.parse(m.attendees).length);
  }
});

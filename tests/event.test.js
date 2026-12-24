import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setup,pause} from './helper.js';
import {settings,productionRecords} from '../backend/config.js';
import {token} from '../backend/common.js';
import {portal} from '../server.js';
import {openDB,seed} from '../backend/db.js';
import {makeMailer} from '../backend/mail.js';

const first='organizer@tf.localdomain',second='ops@tf.localdomain';
const env={ADMIN_EMAIL:first,ADMIN_EMAILS:'  Ops@TF.localdomain ',RESEND_API_KEY:'mock',APP_SECRET:token(),
  MAIL_FROM:'sender@tf.localdomain',APP_ORIGIN:'https://event.invalid'};
function prod(extra={}){
  const cfg=settings({...env,...extra},'prod');delete cfg.database;return cfg;
}
function temp(t){
  const dir=mkdtempSync(join(tmpdir(),'tf-event-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir;
}
test('Production admin list is normalized, distinct and isolated from demo and local modes',()=>{
  assert.deepEqual([...prod().admins],[first,second]);
  assert.deepEqual([...prod({ADMIN_EMAILS:''}).admins],[first]);
  assert.deepEqual([...settings(env,'demo').admins],['admin@techfiesta.test']);
  assert.deepEqual([...settings(env,'local').admins],[first]);
  for(const list of [first.toUpperCase(),second+','+second,'not-an-inbox',second+',', 'demo@example.test'])
    assert.throws(()=>prod({ADMIN_EMAILS:list}),/ADMIN_EMAILS/);
  for(const val of ['0','-1','3.5','NaN'])assert.throws(()=>prod({AUTH_REQUESTS_PER_MINUTE:val}),/AUTH_REQUESTS/);
  for(const val of ['0','33','1.5'])assert.throws(()=>prod({MAIL_WORKERS:val}),/MAIL_WORKERS/);
});
test('Reject admin overlap both at roster import and when opening an existing event database',t=>{
  const dir=temp(t),cfg={...prod(),seedPath:join(dir,'data.json'),database:join(dir,'db.sqlite')};
  const data={judges:[{id:1,external:'j',name:'Judge',organisation:'Org',email:second,active:true,domain:'HC'}],
    teams:[],problems:[],assignments:[]};
  writeFileSync(cfg.seedPath,JSON.stringify(data));
  assert.throws(()=>productionRecords(cfg),/unique real/);
  const store=openDB(cfg.database);seed(store,data);store.db.close();
  assert.throws(()=>portal(cfg),/separate email/);
  data.judges=[];data.teams=[{members:[{email:second.toUpperCase(),role:'Team lead'}]}];
  writeFileSync(cfg.seedPath,JSON.stringify(data));
  assert.throws(()=>productionRecords(cfg),/unique real/);
});
test('Independent administrators use their own codes, identities, audit records and sessions',async t=>{
  const codes=new Map();
  const {cfg,call,sql}=await setup(t,{...prod(),transport:async({id,text})=>{
    codes.set(id,text.match(/\d{6}/)[0]);return 'receipt-'+id;
  }});
  async function challenge(email){
    const {data}=await call('auth/request',{role:'admin',email});assert(!data.code);
    return {id:data.id,code:codes.get(data.id)};
  }
  assert.equal((await challenge('other@tf.localdomain')).code,undefined);
  const login=async email=>(await call('auth/verify',await challenge(email))).cookie;
  const a=await login(first),b=await login(second.toUpperCase());
  assert.notEqual(a,b);
  assert.equal((await call('me',null,b)).data.user.email,second);
  assert.equal(sql('SELECT count(DISTINCT provider_id) n FROM mail_receipts').get().n,2);
  const date=new Date(Date.now()+5*86400000).toISOString().slice(0,10);
  await call('schedule/window',{name:'Test',round:'Online',first:date,last:date,start:'10:00',end:'11:00',deadline:date+'T09:00'},b);
  assert.equal((await call('schedule/log',null,a)).data.audit[0].actor,second);
  await call('logout',{},a);await call('schedule/log',null,a,401);
  await call('schedule/log',null,b);
  const open=await challenge(second);
  cfg.admins.delete(second);
  await call('schedule/log',null,b,401);
  await call('auth/verify',open,'',401);
  assert.equal((await challenge(second)).code,undefined);
});
test('Peer budget remains finite and the per-email safeguard still applies',async t=>{
  const {call}=await setup(t,{...prod({AUTH_REQUESTS_PER_MINUTE:'8'}),transport:async()=>{}});
  const ask=(name,status)=>call('auth/request',{role:'team',email:name+'@tf.localdomain'},'',status);
  for(let i=0;i<6;i++)await ask('one',200);
  await ask('one',429);await ask('two',200);await ask('three',429);
});
test('Parallel outbox shares pacing, retries with the same ID and processes stale jobs once',async t=>{
  const store=openDB(join(temp(t),'jobs.sqlite'));t.after(()=>store.db.close());
  const {sql}=store;
  for(let k=0;k<20;k++)sql("INSERT INTO email_jobs(recipient,subject,body,status,updated_at,dedupe_key) VALUES(?,?,?,?,0,?)")
    .run(second,'Message','Body',k?'pending':'sending','k'+k);
  const sent=new Set(),calls=[];
  let active=0,peak=0;
  const mail=makeMailer(store,{...prod({MAIL_WORKERS:'4',MAIL_REQUESTS_PER_SECOND:'40'}),mailFetch:async(_,opt)=>{
    const key=opt.headers['Idempotency-Key'];calls.push(key);
    peak=Math.max(peak,++active);await pause(90);active--;
    if(key==='k0'&&calls.filter(k=>k===key).length===1)return new Response('',{status:429,headers:{'retry-after':'0'}});
    assert(!sent.has(key));sent.add(key);return Response.json({id:key});
  }});
  const start=performance.now();
  await Promise.all([mail.drain(),mail.drain()]);
  assert.equal(sent.size,20);assert.equal(calls.length,21);assert(peak>1&&peak<=4);
  assert(performance.now()-start>=490);
  assert.equal(sql("SELECT count(*) n FROM email_jobs WHERE status='sent' AND attempts=1").get().n,20);
});
test('A shared admin calendar refreshes after another admin changes the schedule',async t=>{
  const codes=new Map();
  const {call}=await setup(t,{...prod(),transport:async({id,text})=>codes.set(id,text.match(/\d{6}/)[0])});
  async function sign(email){
    const {data:{id}}=await call('auth/request',{role:'admin',email});
    return (await call('auth/verify',{id,code:codes.get(id)})).cookie;
  }
  const a=await sign(first),b=await sign(second);
  const view=async (who,q='')=>(await call('schedule/overview'+q,null,who)).data;
  assert.equal((await view(a)).windows.length,0);
  assert.deepEqual(await view(a),await view(b));
  const date=new Date(Date.now()+5*86400000).toISOString().slice(0,10);
  for(const name of ['First','Second']){
    await call('schedule/window',{name,round:'Online',first:date,last:date,start:'10:00',end:'11:00',deadline:date+'T09:00'},b);
    assert.equal((await view(a)).window.name,name);
  }
  assert.equal((await view(b,'?window=1')).window.name,'First');
  assert.equal((await view(a)).window.name,'Second');
  await call('schedule/overview?window=99',null,a,404);
});
test('Application quota accepts 25,000 simulated messages and stops the next one',async t=>{
  const store=openDB(join(temp(t),'quota.sqlite'));t.after(()=>store.db.close());
  let accepted=0;
  const mail=makeMailer(store,{...prod({MAIL_DAILY_LIMIT:'25000'}),transport:async()=>{accepted++}});
  for(let i=0;i<25000;i++)await mail.deliver(second,'Sample','Test','quota-'+i);
  await assert.rejects(mail.deliver(second,'Sample','Test','overflow'),/daily limit/);
  assert.equal(accepted,25000);
});

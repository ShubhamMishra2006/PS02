import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {settings,trialRecords,productionRecords} from '../backend/config.js';
import {product} from '../product.js';
import {setup} from './helper.js';
import {token} from '../backend/common.js';
const env={APP_SECRET:token(),ADMIN_EMAIL:'admin@local.localdomain',MAIL_FROM:'event@local.localdomain',RESEND_API_KEY:token()};
const cfg=settings(env,'local');
test('Private settings stay out of the demo and each mode uses its own database',()=>{
  const demo=settings(env);
  assert.equal(demo.apiKey,'');assert(!demo.googleId);assert.equal(demo.admin,'admin@techfiesta.test');
  assert.notEqual(demo.secret,env.APP_SECRET);
  assert.notEqual(cfg.database,demo.database);
  const prod=settings({...env,APP_ORIGIN:'https://app.invalid'},'prod');
  assert(!prod.autoSeed);assert.notEqual(prod.database,cfg.database);
  assert.throws(()=>productionRecords({...prod,seedPath:demo.seedPath}),/unique real inboxes/);
  assert.throws(()=>settings({...env,APP_ORIGIN:'http://127.0.0.1:3000'},'prod'),/APP_ORIGIN/);
  assert.throws(()=>settings({...env,JUDGE_EMAIL:env.ADMIN_EMAIL},'local'),/separate/);
  assert.throws(()=>settings({...env,MAIL_FROM:'example'},'local'),/MAIL_FROM/);
  assert.equal(settings({...env,HOST:'0.0.0.0'},'local').host,'127.0.0.1');
});
test('No demo addresses enter the trial and its admin cannot be a judge',()=>{
  assert.equal(trialRecords(cfg).judges.length,0);
  const next=settings({...env,JUDGE_EMAIL:'judge@local.localdomain',TEAM_EMAIL:'team@local.localdomain'},'local');
  assert.notEqual(next.database,cfg.database);
  const sample=trialRecords(next);
  assert.equal(sample.judges.length,1);assert.equal(sample.teams[0].members.length,product.schedule?1:0);
  assert(!JSON.stringify(sample).includes('.test'));assert.deepEqual(sample.assignments,[[1,1]]);
});
test('Role checks, loopback origin and hostname, local cookies and Resend status are enforced',async t=>{
  let code,attempts=0,first;
  const trial={...cfg};delete trial.database;
  const {call,cfg:running}=await setup(t,{...trial,mailFetch:async(url,opt)=>{
    if(opt.method==='POST'){
      const m=JSON.parse(opt.body);
      assert.equal(m.from,cfg.from);assert.deepEqual(m.to,[env.ADMIN_EMAIL]);
      assert.equal(opt.headers.Authorization,'Bearer '+env.RESEND_API_KEY);
      code=m.text.match(/\d{6}/)[0];
      if(!attempts++){first=opt.headers['Idempotency-Key'];return new Response('',{status:429,headers:{'retry-after':'0'}})}
      assert.equal(opt.headers['Idempotency-Key'],first);
      return Response.json({id:'receipt-1'});
    }
    assert.equal(url,'https://api.resend.com/emails/receipt-1');
    return Response.json({id:'receipt-1',last_event:'delivered',text:'private message'});
  }});
  // Host is assigned by fetch. Check rejection first, then use the bound test port.
  await call('me',null,'',403);
  running.origin=running.testOrigin;
  const header={origin:running.origin};
  const req={role:'admin',email:env.ADMIN_EMAIL};
  await call('auth/request',req,'',403,{...header,origin:'https://other.invalid'});
  await call('checks/delivery',{},'',401,header);
  const c=(await call('auth/request',req,'',200,header)).data;
  assert(!c.code);assert.equal(attempts,2);
  const signed=await call('auth/verify',{id:c.id,code},'',200,header);
  assert.match(signed.cookie,/^tf_local_/);
  assert(!signed.headers.get('set-cookie').includes('Secure'));
  assert.deepEqual((await call('checks/delivery',{},signed.cookie,200,header)).data,{event:'delivered'});
  const me=(await call('me',null,signed.cookie,200,header)).data;
  assert.equal(me.user.name,'PRO MAN');assert(me.local);assert(!me.demo);
  await call('logout',{},signed.cookie,200,header);
  await call('checks/delivery',{},signed.cookie,401,header);
});
test('Judges cannot access provider checks and private files are never static assets',async t=>{
  const {call,login}=await setup(t);
  const j=await login('judge01');
  await call('checks/delivery',{},j,403);
  for(const p of ['../.env','../private/records.json','../seed/records.json','../var/live.sqlite'])await call(p,null,j,404);
  if(product.schedule)await call('schedule/probe',{confirm:true},j,403);
});

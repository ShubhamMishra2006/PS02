import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helper.js';
import {product} from '../product.js';
import {settings} from '../backend/config.js';
import {randomBytes} from 'node:crypto';
import {existsSync} from 'node:fs';

test('Only the specified workflow is enabled, including for a signed-in organizer',async t=>{
  const {login,call}=await setup(t);
  const a=await login('admin');
  const me=(await call('me',null,a)).data;
  assert.deepEqual(me.product,product);
  assert.equal(me.user.role,'admin');
  const scope=[
    ['assignments','admin/board','admin/preview','admin.js',3001],
    ['schedule','schedule/overview','schedule/window','schedule.js',3002],
    ['scores','scores/list?round=Online','scores/rubric','scores.js',3003]
  ];
  const on=scope.filter(([k])=>product[k]);
  assert.equal(on.length,1);
  assert.equal(settings().port,on[0][4]);
  for(const [key,get,post,file] of scope){
    assert.equal(existsSync(new URL('../frontend/'+file,import.meta.url)),product[key]);
    await call(get,null,a,product[key]?200:404);
    if(!product[key])await call(post,{},a,404);
  }
});

test('Each app owns its sign-in cookie, protects the judge dashboard and restricts team login',async t=>{
  const {login,call}=await setup(t);
  const j=await login('judge01');
  assert.equal(j.split('=')[0],'tf_demo_'+product.key);
  const different=j.replace('tf_demo_'+product.key,'tf_demo_other');
  await call('judge/teams',null,different,401);
  const first=(await call('judge/teams',null,different+'; '+j)).data;
  assert.equal(first.length,3);
  await call('auth/request',{role:'team',email:'tf27-001.member1@example.test'},'',product.schedule?200:400);
  await call('logout',{},j);
  await call('judge/teams',null,j,401);
});

test('Production settings separate real storage from demo and enforce an HTTPS origin',()=>{
  const origin='https://event.localdomain';
  const env={ADMIN_EMAIL:'admin@event.localdomain',MAIL_FROM:'mail@event.localdomain',
    RESEND_API_KEY:'simulated',APP_SECRET:randomBytes(32).toString('hex'),APP_ORIGIN:origin};
  const cfg=settings(env,'prod');
  assert(!cfg.demo&&!cfg.local&&!cfg.autoSeed);
  assert.notEqual(cfg.database,settings().database);
  assert.throws(()=>settings({...env,APP_ORIGIN:'http://event.localdomain'},'prod'),/APP_ORIGIN/);
  assert.throws(()=>settings({...env,APP_SECRET:''},'prod'),/APP_SECRET/);
  assert.throws(()=>settings({...env,DB_PATH:settings().database},'prod'),/database/);
  assert.throws(()=>settings({HOST:'0.0.0.0'},'demo'),/loopback/);
});

test('Team login can see its own schedule but cannot open judge content or manage meetings',async t=>{
  const {call}=await setup(t);
  const c=await call('auth/request',{role:'team',email:'tf27-001.member1@example.test'});
  const team=(await call('auth/verify',c.data)).cookie;
  await call('schedule/overview',null,team);
  for(const path of ['judge/teams/1','judge/files/1','schedule/plan?window=1','schedule/log'])
    await call(path,null,team,403);
  for(const path of ['schedule/book','schedule/invite'])await call(path,{},team,403);
});

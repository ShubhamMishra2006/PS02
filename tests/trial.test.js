import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {settings} from '../backend/config.js';
import {calendarClient} from '../backend/calendar.js';
import {token} from '../backend/common.js';
import {setup,pause} from './helper.js';
import {exercise} from '../tools/trial.js';
import {createConnector} from '../tools/connect.js';
const mailEnv={ADMIN_EMAIL:'admin@tf.localdomain',JUDGE_EMAIL:'judge@tf.localdomain',TEAM_EMAIL:'team@tf.localdomain',
  GOOGLE_CLIENT_ID:'client',GOOGLE_CLIENT_SECRET:'fake',MAIL_PROVIDER:'gmail',MAIL_REQUESTS_PER_SECOND:100,APP_SECRET:token()};
const local=()=>{const c=settings(mailEnv,'local');delete c.database;return c};
const mock=()=>{
  const cfg=local(),codes=new Map(),mails=[],events=new Map(),calls=[],seen=[];
  const http=async(url,options)=>{
    assert(!url.includes('resend'));
    if(url.includes('oauth2.googleapis.com'))return Response.json({access_token:'transient',expires_in:3600,refresh_token:'refresh-sentinel'});
    assert.equal(options.headers.Authorization,'Bearer transient');
    if(url.endsWith('/userinfo'))return Response.json({verified_email:true,email:cfg.admin});
    if(url.includes('gmail.googleapis.com')){
      const raw=Buffer.from(JSON.parse(options.body).raw,'base64url').toString();
      const [headers,body]=raw.split('\r\n\r\n');
      const to=headers.match(/To: (.+)/)[1],text=Buffer.from(body,'base64').toString();
      assert([cfg.judge,cfg.team,cfg.admin].includes(to));
      if(text.includes('sign-in code'))codes.set(to,text.match(/[0-9]{6}/)[0]);
      mails.push({to,text});
      return Response.json({id:'receipt-'+mails.length});
    }
    assert(url.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary/events'));
    const id=new URL(url).pathname.split('/').at(-1),data=options.body&&JSON.parse(options.body);
    calls.push(options.method);
    if(options.method==='DELETE'){
      assert(events.has(id));events.delete(id);
      return new Response(null,{status:204});
    }
    if(options.method==='POST'){
      assert(data.conferenceData.createRequest.requestId);
      assert(url.includes('conferenceDataVersion=1'));
      if(data.attendees.length)assert.deepEqual(data.attendees.map(a=>a.email),[cfg.judge,cfg.team]);
      const entry={...data,hangoutLink:seen.length?'https://meet.google.com/bbb-cccc-ddd':'https://meet.google.com/aaa-bbbb-ccc'};
      events.set(data.id,entry);seen.push(data.id);return Response.json(entry);
    }
    if(!events.has(id))return new Response(null,{status:410});
    if(options.method==='PATCH')events.set(id,{...events.get(id),...data});
    return Response.json(events.get(id));
  };
  cfg.googleFetch=http;
  return {cfg,codes,mails,events,calls,seen};
};
async function consent(client){
  const u={key:token()},target=new URL(client.start(u).url);
  const state=target.searchParams.get('state');
  await client.finish(u,new URLSearchParams({code:'stub',state}));
}
test('Local bootstrap uses exact loopback redirect, one-time start and scoped Google consent with encrypted storage',async t=>{
  const {cfg}=mock();
  const {store}=await setup(t,cfg);
  // The Web client must use the bootstrap server origin, with no uploaded token.
  const temp=await import('node:net');
  const spare=temp.createServer();spare.listen(0,'127.0.0.1');await once(spare,'listening');
  cfg.port=spare.address().port;cfg.origin='http://127.0.0.1:'+cfg.port;await new Promise(r=>spare.close(r));
  const {server,start,ok}=createConnector(cfg,store);
  server.listen(cfg.port,cfg.host);await once(server,'listening');
  t.after(()=>{server.close();server.closeAllConnections()});
  const get=path=>fetch(cfg.origin+path,{redirect:'manual'});
  const first=await get(start);
  assert.equal(first.status,302);
  const url=new URL(first.headers.get('location'));
  assert.equal(url.searchParams.get('redirect_uri'),cfg.origin+'/api/schedule/callback');
  assert.match(url.searchParams.get('scope'),/calendar.events.owned/);
  assert.match(url.searchParams.get('scope'),/gmail.send/);
  assert(!url.searchParams.get('scope').includes('gmail.readonly'));
  assert.equal((await get(start)).status,404);
  assert.equal((await get('/api/schedule/callback?state=wrong&code=x')).status,403);
  const back=await get('/api/schedule/callback?state='+url.searchParams.get('state')+'&code=mock');
  assert.equal(back.status,303);
  assert(ok());assert(!(store.sql('SELECT encrypted FROM organizer').get().encrypted.includes('refresh-sentinel')));
  assert.equal((await get(back.headers.get('location'))).status,200);
});
test('Gmail trial rejects account mismatch, sending to unrelated inboxes and production mode',async t=>{
  const {cfg}=mock(),{store}=await setup(t,cfg);
  const original=cfg.googleFetch;
  const client=calendarClient(store,{...cfg,googleFetch:(url,o)=>url.endsWith('/userinfo')?
    Response.json({verified_email:true,email:cfg.team}):original(url,o)});
  await assert.rejects(consent(client),/matching ADMIN_EMAIL/);
  assert(!client.status().connected);
  await assert.rejects(client.sendGmail('other@tf.localdomain','subject','test','a'),/excluded/);
  assert.throws(()=>settings({...mailEnv,APP_ORIGIN:'https://example.org'},'prod'),/MAIL_PROVIDER/);
  assert.throws(()=>settings({...mailEnv,JUDGE_EMAIL:''},'local'),/JUDGE_EMAIL/);
  assert.throws(()=>createConnector({...cfg,local:false},store),/local trial/);
});
test('Guided three-role rehearsal uses real HTTP and simulated Google services for private test, OTP, invitations, rankings, booking, move, reminders and cleanup',async t=>{
  const {cfg,codes,mails,events,calls,seen}=mock(),app=await setup(t,cfg);
  const runtime=app.cfg;
  runtime.origin=runtime.testOrigin;
  await consent(calendarClient(app.store,runtime));
  const report={checks:[]};
  const input=async q=>q.includes('six-digit')?codes.get(cfg[q.split('six-digit ')[1].split(' ')[0]]):q.includes('Type YES')?'YES':'';
  await exercise(runtime,app,input,report,()=>{});
  assert.equal(report.workflow,'passed');assert(report.cancelled);
  assert.equal(report.recipientConfirmation,'operator confirmed');
  assert(!JSON.stringify(report).includes('@')&&!JSON.stringify(report).includes('https:'));
  assert.equal(new Set(seen).size,2);assert.equal(events.size,0);
  assert.equal(calls.filter(m=>m==='DELETE').length,2);
  assert.equal(mails.filter(m=>m.text.includes('#availability')).length,2);
  assert.equal(codes.size,3);assert.equal(mails.length,15);
  assert.equal(app.sql("SELECT count(*) n FROM sessions WHERE revoked_at IS NULL").get().n,0);
  assert.equal(app.sql("SELECT count(*) n FROM email_jobs WHERE status='sent'").get().n,12);
});
test('Delayed OTP acknowledgement and late failure are reported without exposing a live code',async t=>{
  let release;
  const gate=new Promise(r=>release=r);
  const {call}=await setup(t,{demo:false,ackMs:5,transport:async()=>{await gate;throw Error('offline')}});
  const {data}=await call('auth/request',{role:'judge',email:'judge01@techfiesta.test'});
  assert(data.pending&&!data.code);
  assert((await call('auth/status',{id:data.id})).data.pending);
  release();await pause(20);
  await call('auth/status',{id:data.id},'',503);
  await call('auth/status',{id:'unknown'},'',410);
});


test('Interrupted Gmail sends require review and a deliberate retry',async t=>{
  const {cfg,mails}=mock(),app=await setup(t,cfg);
  await consent(calendarClient(app.store,app.cfg));
  await app.mail.drain();
  app.sql("INSERT INTO email_jobs(recipient,subject,body,status,updated_at,dedupe_key,category,reference_id) VALUES(?,?,?,'sending',?,?,?,?)")
    .run(cfg.team,'Test','Offline fixture',Date.now()-70000,'fixture','meeting',1);
  await app.mail.drain();
  const job=app.sql('SELECT status,last_error FROM email_jobs').get();
  assert.equal(job.status,'failed');assert.match(job.last_error,/Check Gmail Sent/);
  assert.equal(mails.length,0);
});

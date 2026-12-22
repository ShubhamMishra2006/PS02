import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,pause} from './helper.js';
import {calendarClient} from '../backend/calendar.js';
const simulated=(data,status=200)=>new Response(status===204?null:JSON.stringify(data),{status});
const link='https://meet.google.com/abc-defg-hij';
test('Mock Google OAuth binds state to one session and stores only encrypted refresh data',async t=>{
  const {store,cfg}=await setup(t);
  let calls=0;
  const client=calendarClient(store,{...cfg,demo:false,origin:'https://event.invalid',googleId:'client',googleSecret:'secret',
    googleFetch:async(url,opt)=>{
      assert.equal(url,'https://oauth2.googleapis.com/token');assert.equal(opt.body.get('code'),'test-code');calls++;
      return simulated({access_token:'access',refresh_token:'fake-refresh-token',expires_in:3600});
    }});
  const u={key:'first'},path=new URL(client.start(u).url);
  assert.equal(path.searchParams.get('scope'),'https://www.googleapis.com/auth/calendar.events.owned');
  assert.equal(path.searchParams.get('redirect_uri'),'https://event.invalid/api/schedule/callback');
  const args=new URLSearchParams({state:path.searchParams.get('state'),code:'test-code'});
  await assert.rejects(client.finish({key:'other'},args));
  await client.finish(u,args);await assert.rejects(client.finish(u,args));
  assert.equal(calls,1);assert(client.status().connected);
  assert(!store.sql('SELECT encrypted FROM organizer').get().encrypted.includes('fake-refresh-token'));
});
test('Mock Calendar transport tests pending conferences, failure, retry, update, discrepancy and cancellation',async t=>{
  let event,seen=[],mode='pending';
  const {store,cfg}=await setup(t);
  const conf={...cfg,demo:false,origin:'https://test.invalid',googleId:'client',googleSecret:'secret',
    googleFetch:async(url,opt)=>{
      if(url.includes('oauth2.googleapis.com'))return simulated({access_token:'mock',refresh_token:'mock2',expires_in:3600});
      assert.equal(opt.headers.Authorization,'Bearer mock');
      const body=opt.body&&JSON.parse(opt.body);
      seen.push({url,body,method:opt.method});
      if(opt.method==='DELETE')return simulated(null,204);
      if(opt.method==='POST'){
        assert(url.includes('conferenceDataVersion=1&sendUpdates=all'));
        assert.equal(body.conferenceData.createRequest.conferenceSolutionKey.type,'hangoutsMeet');
        if(event)return simulated({},409);
        event=body;
      }
      if(opt.method==='PATCH')event={...event,...body};
      if(mode==='failure')return simulated({...event,conferenceData:{createRequest:{status:{statusCode:'failure'}}}});
      if(mode==='changed')return simulated({...event,attendees:[]});
      if(mode==='removed')return simulated({...event,conferenceData:null});
      if(mode==='pending')return simulated({...event,conferenceData:{createRequest:{status:{statusCode:'pending'}}}});
      return simulated({...event,hangoutLink:link});
    }};
  const client=calendarClient(store,conf),u={key:'test'};
  const q=new URL(client.start(u).url).searchParams;q.set('code','dummy');await client.finish(u,q);
  const afterRestart=calendarClient(store,conf);
  const m={team:'Team 01',calendar_id:'primary',round:'Online',google_event_id:'a1b2c3',request_id:'abcdef',
    starts_at:1760000000000,ends_at:1760000900000,revision:1,attendees:'["j@example.test","m@example.test"]',operation:'create'};
  assert.equal((await afterRestart.sync(m)).state,'Pending');
  assert.equal((await afterRestart.sync(m)).state,'Pending');
  assert.equal(seen[0].body.id,seen[1].body.id);
  mode='failure';m.operation='check';assert((await afterRestart.sync(m)).retryConference);
  mode='ok';m.operation='conference';m.request_id='new-request';
  assert.equal((await afterRestart.sync(m)).link,link);
  m.operation='patch';m.starts_at+=60000;m.ends_at+=60000;
  assert.equal((await afterRestart.sync(m)).state,'Synced');assert(seen.at(-1).url.includes('/events/a1b2c3?'));
  mode='changed';m.operation='check';assert.equal((await afterRestart.sync(m)).state,'Discrepancy');
  mode='removed';m.status='Scheduled';const gone=await afterRestart.sync(m);assert.equal(gone.state,'Discrepancy');assert(gone.retryConference);
  m.operation='cancel';assert.equal((await afterRestart.sync(m)).state,'Synced');
  assert.equal(seen.at(-1).method,'DELETE');assert(seen.at(-1).url.includes('sendUpdates=all'));
});
test('Disconnected organizer keeps a failed booking reserved for safe retry',async t=>{
  let code;
  const {call,sql}=await setup(t,{demo:false,autoSeed:true,transport:async m=>{code=m.text.match(/\d{6}/)?.[0]}});
  const c=await call('auth/request',{role:'admin',email:'admin@techfiesta.test'});
  const a=(await call('auth/verify',{id:c.data.id,code})).cookie;
  const date=new Date(Date.now()+86400000*3).toISOString().slice(0,10);
  const b={name:'Test',round:'Online',first:date,last:date,start:'10:00',end:'11:00',deadline:date+'T09:00',minutes:15,buffer:0,reminder:30};
  await call('schedule/window',b,a);
  const row=(await call('schedule/plan?window=1',null,a)).data[0];
  const book={confirm:true,window:1,rows:[{team:row.id,stamp:row.stamp,slot:row.valid[0].id,manual:true}]};
  await call('schedule/book',book,a);await pause(10);
  const m=sql('SELECT * FROM meetings').get();
  assert.equal(m.sync_status,'Failed');assert.equal(m.status,'Pending sync');assert.equal(m.meet_url,null);
  await call('schedule/change',{action:'retry',id:m.id,revision:m.revision},a);await pause(10);
  assert.equal(sql('SELECT * FROM meetings').get().request_id,m.request_id);
  await call('schedule/book',book,a,409);
});

test('Admin Meet test creates an invitation-free event, moves, checks and cleans it up',async t=>{
  const {store,cfg}=await setup(t);
  let seen=[],event,fail=false;
  const c=calendarClient(store,{...cfg,demo:false,origin:'https://event.invalid',googleId:'client',googleSecret:'secret',
    googleFetch:async(url,opt)=>{
      if(url.includes('oauth2.googleapis.com'))return simulated({access_token:'token',expires_in:3600,refresh_token:'refresh'});
      seen.push(opt.method);
      if(opt.method!=='GET')assert(url.includes('sendUpdates=none'));
      if(opt.method==='DELETE')return simulated(null,204);
      if(opt.body){
        const body=JSON.parse(opt.body);
        assert.equal(body.visibility,'private');assert.deepEqual(body.attendees,[]);
        event={...event,...body,hangoutLink:link};
      }
      if(fail && opt.method==='GET')return simulated({...event,hangoutLink:'https://other.invalid/'});
      return simulated(event);
    }});
  const u={key:'logged-in'};
  await assert.rejects(c.probe(),/Connect/);
  const start=new URL(c.start(u).url);
  await c.finish(u,new URLSearchParams({state:start.searchParams.get('state'),code:'mock'}));
  assert.deepEqual(await c.probe(),{verified:true,removed:true});
  assert.deepEqual(seen,['POST','PATCH','GET','DELETE']);
  fail=true;seen=[];
  await assert.rejects(c.probe(),/Unexpected/);
  assert.equal(seen.at(-1),'DELETE');
});

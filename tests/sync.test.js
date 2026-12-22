import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,pause} from './helper.js';

async function until(fn){
  for(let n=0;n<300;n++){
    if(fn())return;
    await pause(10);
  }
  assert.fail('Worker did not finish.');
}
test('Two bookings through simulated OAuth with guests reject a reused Meet URL, then recover and notify once',async t=>{
  const events=new Map(),sent=[],requests=[];
  let code;
  const link='https://meet.google.com/aaa-bbbb-ccc';
  const googleFetch=async(url,opt)=>{
    if(url.includes('oauth2.googleapis.com'))return Response.json({access_token:'mock',refresh_token:'offline-sample'});
    const body=JSON.parse(opt.body);
    assert(url.includes('conferenceDataVersion=1&sendUpdates=all'));
    assert.equal(body.conferenceData.createRequest.conferenceSolutionKey.type,'hangoutsMeet');
    requests.push(body.conferenceData.createRequest.requestId);
    if(opt.method==='POST'){
      const event={...body,hangoutLink:link+(events.size?'?authuser=0':'')};
      events.set(body.id,event);
      return Response.json(event);
    }
    assert.equal(opt.method,'PATCH');
    const id=new URL(url).pathname.split('/').at(-1);
    assert(events.has(id));
    return Response.json({...events.get(id),...body,hangoutLink:'https://meet.google.com/ddd-eeee-fff'});
  };
  const {call,sql,cfg}=await setup(t,{demo:false,autoSeed:true,googleFetch,googleId:'client',googleSecret:'offline-sample',
    origin:'https://event.invalid',transport:async job=>{
      if(job.subject.endsWith('sign-in code'))code=job.text.match(/\d{6}/)[0];else sent.push(job);
    }});
  const auth=await call('auth/request',{role:'admin',email:'admin@techfiesta.test'});
  const a=(await call('auth/verify',{id:auth.data.id,code})).cookie;
  const target=new URL((await call('schedule/connect',{},a)).data.url);
  const callback=cfg.testOrigin+'/api/schedule/callback?code=mock&state='+target.searchParams.get('state');
  const r=await fetch(callback,{redirect:'manual',headers:{cookie:a}});
  assert.equal(r.status,303);
  const date=new Date(Date.now()+86400000*5).toISOString().slice(0,10);
  await call('schedule/window',{name:'Trial',round:'Online',first:date,last:date,start:'10:00',end:'12:00',minutes:15,buffer:5,deadline:date+'T09:00',reminder:15},a);
  const rows=(await call('schedule/plan?window=1',null,a)).data.slice(0,2).map((t,i)=>({team:t.id,stamp:t.stamp,manual:true,slot:t.valid[i].id}));
  await call('schedule/book',{window:1,confirm:true,rows},a);
  const meetings=()=>sql('SELECT * FROM meetings ORDER BY id').all();
  await until(()=>meetings()[1].sync_status==='Failed');
  const [first,second]=meetings();
  assert.equal(first.meet_url,link);
  assert.equal(second.meet_url,null);
  assert.match(second.error,/reused/);
  assert.equal(second.operation,'conference');
  assert.equal(events.size,2);
  assert.equal(events.get(first.google_event_id).attendees.length,4);
  assert.equal(events.get(second.google_event_id).attendees.length,5);
  assert.equal(sql('SELECT COUNT(*) n FROM email_jobs WHERE reference_id=?').get(second.id).n,0);
  await call('schedule/change',{id:second.id,action:'retry',revision:second.revision},a);
  await until(()=>sent.length===9);
  assert.equal(new Set(requests).size,3);
  assert.equal(new Set(sent.map(j=>j.id)).size,9);
  assert.equal(meetings()[1].google_event_id,second.google_event_id);
  assert.equal(meetings()[1].meet_url,'https://meet.google.com/ddd-eeee-fff');
  assert(sent.every(job=>job.text.includes('15 minutes')&&job.text.includes('IST')&&job.text.includes('https://meet.google.com/')));
  assert.equal(sent.filter(job=>job.text.includes(link)).length,4);
});

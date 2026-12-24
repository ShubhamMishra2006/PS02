// Run only against this checkout's disposable loopback fixture.
// Each virtual judge owns a cookie, an SSE connection and a paced HTTP client.
import {fork} from 'node:child_process';
import {request,Agent} from 'node:http';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir,platform,arch,availableParallelism} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {product} from '../product.js';

const n=Number(process.argv[2]||1000),seconds=Number(process.argv[3]||180),pace=Number(process.argv[4]||5);
assert([n,seconds,pace].every(Number.isSafeInteger)&&n>=1&&n<=1000&&seconds>=5&&seconds<=3600&&pace>=1&&pace<=30,
  'Use node tests/sustain.js [1–1000 users] [5–3600 seconds] [1–30 seconds per user action]');
const dir=mkdtempSync(join(tmpdir(),'tf-sustained-'));
const child=fork(new URL('./fixture.js',import.meta.url),[dir,String(n)],{stdio:['ignore','inherit','inherit','ipc']});
const clients=Array.from({length:n},(_,i)=>({id:i+1,agent:new Agent({keepAlive:true,maxSockets:1})}));
let port,streams=0,drops=0,closing=false,inflight=0,peak=0,failures=0,stop=false,bytes=0,setupRequests=0;
const metrics=new Map(),samples=[],intervals=[];
const t=()=>performance.now();
function go(u,path,body=null,stream=false){
  return new Promise((resolve,reject)=>{
    const r=request({host:'127.0.0.1',port,path:'/api/'+path,method:body?'POST':'GET',agent:stream?false:u.agent,
      headers:{cookie:u.cookie||'','X-Portal':'1','Content-Type':'application/json'}},res=>{
      res.on('error',reject);
      if(res.statusCode!==200){res.resume();return reject(Error('HTTP '+res.statusCode))}
      if(stream){
        let ready=false;
        res.on('data',b=>{
          if(!ready){ready=true;streams++;resolve(true)}
          if(b.includes('expired'))u.expired=true;
        });
        res.on('close',()=>{if(ready){streams--;if(!closing)drops++}else reject(Error('stream closed'))});
        return;
      }
      if(res.headers['set-cookie'])u.cookie=res.headers['set-cookie'][0].split(';')[0];
      const data=[];
      res.on('data',b=>data.push(b));
      res.on('end',()=>{
        try{
          const b=Buffer.concat(data);
          if(u.measuring)bytes+=b.length;
          resolve(res.headers['content-type'].includes('json')?JSON.parse(b):b);
        }catch(e){reject(e)}
      });
    });
    if(stream)u.stream=r;
    r.on('error',reject);r.setTimeout(stream?75000:45000,()=>r.destroy(Error('Request timed out')));
    r.end(body?JSON.stringify(body):undefined);
  });
}
async function login(u){
  const c=await go(u,'auth/request',{role:'judge',email:'load'+u.id+'@example.test'});
  assert(c.code);await go(u,'auth/verify',c);assert(u.cookie);
  await go(u,'judge/events',null,true);
  const team=await go(u,'judge/teams/1');u.slide=team.files.find(f=>f.kind==='preview');
  setupRequests+=4;
  if(product.scores){
    const list=await go(u,'scores/list?round=Online'),id=list.rows[0].assignment;
    const f=await go(u,'scores/form?round=Online&assignment='+id);
    u.form={assignment:id,round:'Online',rubric:f.rubric.id,revision:0,action:'draft',marks:[{id:f.criteria[0].id,value:14}]};
    setupRequests+=2;
  }
}
const actions=[
  ['Teams',async u=>assert.equal((await go(u,'judge/teams')).length,3)],
  ['Identity',async u=>assert.equal((await go(u,'me')).user.name,'Load '+u.id)],
  ['Profile',async u=>assert.equal((await go(u,'judge/teams/1')).name,'Team 01')],
  ['Slide',async u=>assert.equal((await go(u,'judge/files/'+u.slide.id)).length,u.slide.size)]
];
if(product.schedule)actions.push(
  ['Calendar',async u=>{const a=await go(u,'schedule/overview');assert(a.mine&&!a.people);assert.deepEqual(a.meetings.map(m=>m.team_id),[1000+u.id])}],
  ['Submit or read saved response',async u=>{
    if(u.submitted)return assert.equal((await go(u,'schedule/overview')).mine.slots[0].id,1);
    assert.equal((await go(u,'schedule/respond',{window:1,slots:[{id:1,preferred:false}],notes:''})).participant,100+u.id);
    u.submitted=true;
  }]);
if(product.scores)actions.push(
  ['Scores',async u=>assert.equal((await go(u,'scores/list?round=Online')).rows.length,3)],
  ['Draft save',async u=>{
    const r=await go(u,'scores/write',u.form);
    assert.equal(r.total_score,14);assert.equal(r.status,'Draft');u.form.revision=r.revision;
  }]);
for(const [name] of actions)metrics.set(name,{times:[],errors:0});
function summarize(times){
  const a=times.slice().sort((x,y)=>x-y);
  const pct=p=>Math.round(a[Math.ceil(a.length*p)-1]||0);
  return {requests:a.length,p50_ms:pct(.5),p95_ms:pct(.95),p99_ms:pct(.99),max_ms:pct(1)};
}
async function batch(fn){
  for(let i=0;i<clients.length;i+=40)await Promise.all(clients.slice(i,i+40).map(fn));
}
try {
  const got=once(child,'message');
  const exited=once(child,'exit').then(()=>{if(!closing)throw Error('Fixture stopped unexpectedly')});
  [port]=await Promise.race([got,exited]);
  const ramp=t();await batch(login);
  const start=t(),end=start+seconds*1000;
  assert.equal(streams,n);
  console.error('Ready:',n,'verified sessions and streams. Starting timed traffic.');
  let last=0;
  const report=()=>{
    const slice=samples.slice(last);last=samples.length;
    intervals.push({elapsed_s:Math.round((t()-start)/1000),activeStreams:streams,...summarize(slice)});
    console.error(JSON.stringify(intervals.at(-1)));
  };
  const clock=setInterval(report,30000);
  try {
    await Promise.all(clients.map(async(u,i)=>{
      u.measuring=true;
      let next=start+pace*1000*i/n,turn=i%actions.length;
      while(next<end&&!stop){
        await delay(Math.max(0,next-t()));
        if(t()>=end)break;
        const [name,work]=actions[turn++%actions.length],stat=metrics.get(name),at=t();
        peak=Math.max(peak,++inflight);
        try{await work(u)}catch(e){
          failures++;stat.errors++;
          if(stat.errors<=2)console.error(name,e.message.slice(0,140));
        }finally{
          inflight--;const elapsed=t()-at;
          samples.push(elapsed);stat.times.push(elapsed);
        }
        next=Math.max(at+pace*1000,t());
      }
    }));
    if(t()<end)await delay(end-t());
    if(last!==samples.length)report();
  }finally{clearInterval(clock)}
  const elapsed=t()-start;
  const alive=streams,expired=clients.filter(c=>c.expired).length;
  closing=true;
  for(const u of clients){u.measuring=false;u.stream.destroy()}
  let logoutFailures=0;
  await batch(async u=>{
    try{assert((await go(u,'logout',{})).ok)}
    catch(e){if(!logoutFailures++)console.error('Logout',e.message)}
  });
  const result={product:product.title,scope:'Local synthetic HTTP, no external providers',node:process.version,platform:platform()+' '+arch(),
    availableCPUs:availableParallelism(),sessions:n,streamsAtEnd:alive,streamDrops:drops,expired,peakInFlight:peak,
    setupRequests,setupSeconds:+((start-ramp)/1000).toFixed(2),logoutChecks:n,logoutFailures,requestedSeconds:seconds,elapsedSeconds:+(elapsed/1000).toFixed(2),
    targetSecondsBetweenStarts:pace,...summarize(samples),failed:failures,bytes,requestsPerSecond:+(samples.length*1000/elapsed).toFixed(1),
    operations:[...metrics].map(([name,{times,errors}])=>({name,...summarize(times),errors})),intervals};
  console.log(JSON.stringify(result,null,2));
  if(drops||alive!==n||expired||failures||logoutFailures||samples.length<n)process.exitCode=1;
}finally{
  closing=true;
  for(const u of clients){u.stream?.destroy();u.agent.destroy()}
  if(child.connected){const closed=once(child,'exit');child.disconnect();await closed}
  rmSync(dir,{recursive:true,force:true});
}

import {product} from '../product.js';
import {fork} from 'node:child_process';
import {request,Agent} from 'node:http';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir,platform,arch,availableParallelism} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const n=Number(process.argv[2]||1000);
assert(Number.isInteger(n)&&n>0&&n<=1000,'Usage: node tests/load.js [1-1000]');
const dir=mkdtempSync(join(tmpdir(),'tf-load-'));
const child=fork(new URL('./fixture.js',import.meta.url),[dir,String(n)],{stdio:['ignore','inherit','inherit','ipc']});
const users=Array.from({length:n},(_,i)=>({id:i+1,agent:new Agent({keepAlive:true,maxSockets:1})}));
let streams=0,peakStreams=0;
let open=0,peak=0,total=0,failed=0,bytes=0;
const results=[];
try {
  const [port]=await once(child,'message');
  function send(user,path,body) {
    return new Promise((resolve,reject)=>{
      const r=request({host:'127.0.0.1',port,path:path.startsWith('/')?path:'/api/'+path,method:body?'POST':'GET',agent:user.agent,
        headers:{cookie:user.cookie||'','X-Portal':'1','Content-Type':'application/json'}},res=>{
        const chunks=[];
        res.on('data',c=>{bytes+=c.length;chunks.push(c)});
        res.on('error',reject);
        res.on('end',()=>{
          try{
            assert.equal(res.statusCode,200,path+' returned HTTP '+res.statusCode);
            if(res.headers['set-cookie'])user.cookie=res.headers['set-cookie'][0].split(';')[0];
            const data=Buffer.concat(chunks);
            resolve(res.headers['content-type'].includes('json')?JSON.parse(data):data);
          } catch(e){reject(e)}
        });
      });
      r.on('socket',s=>{if(!s.counted){s.counted=true;peak=Math.max(peak,++open);s.once('close',()=>open--)}});
      r.setTimeout(90000,()=>r.destroy(Error('timeout')));
      r.on('error',reject);r.end(body?JSON.stringify(body):undefined);
    });
  }
  async function wave(name,work) {
    const start=performance.now(),times=[];
    let errors=0;
    await Promise.all(users.map(async u=>{
      const a=performance.now();total++;
      try {await work(u)}catch(e){if(errors++===0)console.error(name,e.message);failed++}
      times.push(performance.now()-a);
    }));
    const elapsed=performance.now()-start;
    times.sort((a,b)=>a-b);
    const q=p=>Math.round(times[Math.ceil(times.length*p)-1]);
    results.push({name,count:n,errors,ms:Math.round(elapsed),p50:q(.5),p95:q(.95),p99:q(.99),max:q(1)});
  }
  const start=performance.now();
  // Synchronized cache-cold page and asset requests over loopback. No browser rendering.
  await wave('Sign-in page',async u=>assert((await send(u,'/')).includes('/app.js')));
  await wave('Application script',async u=>assert((await send(u,'/app.js')).includes('function startMotion(')));
  await wave('Stylesheet',async u=>assert((await send(u,'/style.css')).includes('@keyframes rimTwinkle')));
  await wave('Temple animation',async u=>assert((await send(u,'/login.css')).includes('circuit 216s')));
  await wave('Event image',async u=>assert.equal((await send(u,'/assets/event.webp')).toString('ascii',8,12),'WEBP'));
  await wave('OTP request (simulated mail)',async u=>{
    u.c=await send(u,'auth/request',{role:'judge',email:'load'+u.id+'@example.test'});assert(u.c.code);
  });
  await wave('Verify and issue cookie',async u=>{await send(u,'auth/verify',u.c);assert(u.cookie)});
  // Real browsers keep a second connection open to receive assignment changes.
  await wave('Open change stream',u=>new Promise((resolve,reject)=>{
    const req=request({host:'127.0.0.1',port,path:'/api/judge/events',agent:false,headers:{cookie:u.cookie}},res=>{
      if(res.statusCode!==200){res.resume();reject(Error('stream status '+res.statusCode));return}
      res.once('data',()=>{peakStreams=Math.max(peakStreams,++streams);resolve()});
      res.once('close',()=>streams--);
      res.on('error',reject);
    });
    u.stream=req;
    req.on('error',reject);req.end();
  }));
  await wave('Session identity',async u=>assert.equal((await send(u,'me')).user.name,'Load '+u.id));
  await wave('Calendar module',async u=>assert((await send(u,'/schedule.js')).includes('function schedulePage')));
  await wave('Judge header image',async u=>assert.equal((await send(u,'/assets/busts.webp')).toString('ascii',8,12),'WEBP'));
  const dashboard=async u=>assert.equal((await send(u,'judge/teams')).length,3);
  await wave('Assigned teams',dashboard);
  if(product.schedule){
    await wave('Private availability and calendar',async u=>{
      const a=await send(u,'schedule/overview');assert(a.mine&&!a.people);assert.deepEqual(a.meetings.map(m=>m.team_id),[1000+u.id]);u.slot=a.slots[0].id;u.window=a.window.id;
    });
    await wave('Submit availability',async u=>{
      const r=await send(u,'schedule/respond',{window:u.window,slots:[{id:u.slot,preferred:true}],notes:''});
      assert.equal(r.participant,u.id+100);
    });
    await wave('Verify availability saved',async u=>{
      const a=await send(u,'schedule/overview');assert.equal(a.mine.slots[0].id,u.slot);
    });
  }
  if(product.scores){
    await wave('Private evaluation list',async u=>{
      const a=await send(u,'scores/list?round=Online');assert.equal(a.rows.length,3);
      assert(a.rows.every(x=>x.judge_id===u.id+100));u.assignment=a.rows[0].assignment;
    });
    await wave('Open scoring form',async u=>{
      const f=await send(u,'scores/form?round=Online&assignment='+u.assignment);
      u.body={round:'Online',assignment:u.assignment,rubric:f.rubric.id,revision:0,comments:'',marks:f.criteria.map(c=>({id:c.id,value:17}))};
    });
    await wave('Save draft',async u=>{
      const e=await send(u,'scores/write',{...u.body,action:'draft',marks:u.body.marks.slice(0,1)});
      assert.equal(e.total_score,17);
    });
    await wave('Submit and lock',async u=>{
      const e=await send(u,'scores/write',{...u.body,action:'submit',revision:1,confirm:true});
      assert.equal(e.total_score,85);assert.equal(e.status,'Submitted');
    });
  }
  await wave('Team profile',async u=>{
    const t=await send(u,'judge/teams/1');assert.equal(t.name,'Team 01');assert.equal(t.members.length,3);
    u.slide=t.files.find(f=>f.kind==='preview');u.deck=t.files.find(f=>f.kind==='ppt');
  });
  await wave('Protected slide',async u=>assert.equal((await send(u,'judge/files/'+u.slide.id)).length,u.slide.size));
  if(product.assignments) await wave('Protected PPTX',async u=>assert.equal((await send(u,'judge/files/'+u.deck.id)).length,u.deck.size));
  await wave('Return to dashboard',dashboard);
  const streamsAtEnd=streams;
  if(streams!==n){console.error('Dropped event streams:',n-streams);process.exitCode=1}
  users.forEach(u=>u.stream?.destroy());
  await wave('Logout',async u=>assert((await send(u,'logout',{})).ok));
  const ms=Math.round(performance.now()-start);
  console.log(JSON.stringify({product:product.title,runtime:process.version,platform:platform()+' '+arch(),availableCPUs:availableParallelism(),
    users:n,peakRequestSockets:peak,peakStreams,streamsAtEnd,total,failed,bytes,ms,requestsPerSecond:Math.round(total*1000/ms),waves:results},null,2));
  if (failed || peak<n) process.exitCode=1;
} finally {
  for (const u of users){u.stream?.destroy();u.agent.destroy()}
  if(child.connected) {child.disconnect();await once(child,'exit')}
  rmSync(dir,{recursive:true,force:true});
}

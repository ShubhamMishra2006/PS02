// Offline only. No .env, real roster, live API key, domain or external fetch.
import {settings,productionRecords} from '../backend/config.js';
import {seed} from '../backend/db.js';
import {token} from '../backend/common.js';
import {setup,pause} from './helper.js';
import {writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {Agent,request} from 'node:http';

export const profiles={target:[50,500],above:[60,600],peak:[100,1180],portals:[210,700,2100]};
export async function fixture(profile,mode,limit,stagger=false){
  const [admins,judges,teams=judges]=profiles[profile];
  const users=[],roster={judges:[],teams:[],assignments:[],problems:[{id:'HC',domain:'Healthcare',title:'Test',description:'Test'}]};
  function add(role,id,member=0){
    const email=role+id+'-'+member+'@fixture.localdomain';
    users.push({role,id,email,member});return email;
  }
  for(let id=1;id<=admins;id++)add('admin',id);
  const addresses=users.map(u=>u.email);
  for(let id=1;id<=judges;id++){
    roster.judges.push({id,external:'J'+id,name:'Judge '+id,email:add('judge',id),active:true,organisation:'Test',domain:'Healthcare'});
  }
  for(let id=1;id<=teams;id++){
    roster.teams.push({id,external:'T'+id,name:'Team '+id,college:'Test',problem:'HC',registered:true,paid:true,
      members:Array.from({length:4},(_,m)=>({role:m?'Member':'Team lead',name:'Person '+id+'-'+m,email:add('team',id,m)}))});
    roster.assignments.push([(id-1)%judges+1,id]);
  }
  const config=settings({ADMIN_EMAIL:addresses[0],ADMIN_EMAILS:addresses.slice(1).join(','),
    APP_ORIGIN:'https://event.invalid',APP_SECRET:token(),RESEND_API_KEY:'offline',MAIL_FROM:'sender@fixture.localdomain',
    GOOGLE_CLIENT_ID:'offline',GOOGLE_CLIENT_SECRET:'offline',MAIL_DAILY_LIMIT:mode==='bulk'?'50000':'25000',MAIL_REQUESTS_PER_SECOND:'40',
    MAIL_WORKERS:'8',AUTH_REQUESTS_PER_MINUTE:profile==='portals'&&!stagger?'10000':'6000'},'prod');
  delete config.database;
  const receipts=new Set(),codes=new Map(),notices=new Map(),events=new Set();
  let cleanup,inFlight=0,peak=0;
  const accept=({to,text,id,subject})=>{
    assert(!receipts.has(id));receipts.add(id);
    if(subject.endsWith('sign-in code'))codes.set(id,{to,code:text.match(/\d{6}/)[0],at:Date.now()});
    else notices.set(to,(notices.get(to)||0)+1);
    return 'mock-'+id;
  };
  const mailFetch=async(url,opt)=>{
    assert.equal(url,'https://api.resend.com/emails');
    const {to:[to],text,subject}=JSON.parse(opt.body);
    await pause(80);
    return Response.json({id:accept({to,text,subject,id:opt.headers['Idempotency-Key']})});
  };
  const updates=new Set(),deletes=new Set();
  const googleFetch=async(url,opt)=>{
    if(url.includes('oauth2.googleapis.com'))return Response.json({access_token:'test',refresh_token:'test'});
    if(mode==='bulk'&&opt.method!=='POST'){
      const path=new URL(url),id=path.pathname.split('/').at(-1);
      assert(events.has(id));assert.equal(path.searchParams.get('sendUpdates'),'all');
      if(opt.method==='DELETE'){
        assert(updates.has(id)&&!deletes.has(id));deletes.add(id);
        return new Response(null,{status:204});
      }
      assert.equal(opt.method,'PATCH');
      const e=JSON.parse(opt.body);assert(!e.conferenceData);assert.equal(e.attendees.length,5);
      assert(!updates.has(id));updates.add(id);
      return Response.json({...e,id,hangoutLink:'https://meet.google.com/'+id});
    }
    assert.equal(opt.method,'POST');
    const e=JSON.parse(opt.body);
    assert.equal(e.attendees.length,5);
    assert(!events.has(e.id));events.add(e.id);
    return Response.json({...e,hangoutLink:'https://meet.google.com/'+e.id});
  };
  const {sql,store,cfg,schedule}=await setup({after:fn=>cleanup=fn},{...config,mailFetch,googleFetch,
    ...(['fast','bulk'].includes(mode)?{transport:accept}:{})});
  const temp=mkdtempSync(join(tmpdir(),'ps02-roster-'));
  const begin=performance.now();
  try{
    const seedPath=join(temp,'records.json');
    writeFileSync(seedPath,JSON.stringify(roster));
    assert(seed(store,productionRecords({...cfg,seedPath})));
  }finally{rmSync(temp,{recursive:true,force:true})}
  const importMs=Math.round(performance.now()-begin);
  // Retire idle client sockets before the server's 65-second keep-alive timeout.
  const agent=new Agent({keepAlive:true,timeout:30000,maxSockets:limit,maxFreeSockets:limit});
  let requests=0,expectedRejections=0;
  function call(u,path,body=null,status=200){
    requests++;
    return new Promise((resolve,reject)=>{
      const r=request(cfg.testOrigin+'/api/'+path,{agent,method:body?'POST':'GET',
        headers:{cookie:u.cookie||'',Origin:cfg.origin,'X-Portal':'1','Content-Type':'application/json'}},res=>{
        const parts=[];res.on('data',b=>parts.push(b));res.on('error',reject);
        res.on('end',()=>{
          try{
            assert.equal(res.statusCode,status,path+' returned '+res.statusCode);
            if(status>=400)expectedRejections++;
            if(res.headers['set-cookie'])u.cookie=res.headers['set-cookie'][0].split(';')[0];
            resolve(parts.length?JSON.parse(Buffer.concat(parts)):null);
          }catch(e){reject(e)}
        });
      });
      r.on('socket',()=>{inFlight++;peak=Math.max(peak,inFlight)});
      r.on('close',()=>inFlight--);
      r.on('error',reject);r.setTimeout(90000,()=>r.destroy(Error('HTTP timeout')));
      r.end(body?JSON.stringify(body):undefined);
    });
  }
  const stats=()=>({requests,expectedRejections,peakHttp:peak,events:events.size,mailCount:receipts.size,
    codes:codes.size,noticeRecipients:notices.size,peakMiB:Math.round(process.resourceUsage().maxRSS/1024)});
  return {updates,deletes,admins,judges,teams,users,sql,cfg,codes,notices,schedule,call,stats,importMs,close:async()=>{agent.destroy();await cleanup()}};
}
export const summary=values=>{
  const sorted=values.toSorted((a,b)=>a-b);
  const pct=p=>Math.round(sorted[Math.ceil(p*sorted.length)-1]);
  return {p50:pct(.5),p95:pct(.95),p99:pct(.99),max:pct(1)};
};

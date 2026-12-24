import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {settings,portal} from '../server.js';
import {seed} from '../backend/db.js';

export async function setup(t,overrides={}) {
  const dir=mkdtempSync(join(tmpdir(),'tf-'));
  const offline=async()=>{throw Error('No external provider access in tests')};
  const cfg={...settings(),mailFetch:offline,googleFetch:offline,database:join(dir,'test.sqlite'),...overrides};
  const {server,store,schedule,scores,mail}=portal(cfg);
  // Match the application's listen backlog for simultaneous loopback clients.
  await new Promise(r=>server.listen({port:0,host:'127.0.0.1',backlog:4096},r));
  t.after(async()=>{
    // This fixture is disposable. Close its streams and pooled sockets after all assertions.
    await new Promise(resolve=>{
      server.close(resolve);
      server.closeAllConnections();
    });
    rmSync(dir,{recursive:true,force:true});
  });
  const base='http://127.0.0.1:'+server.address().port+'/api/';
  cfg.testOrigin=new URL(base).origin;
  const call=async(path,data,session='',status=200,extra={})=>{
    const res=await fetch(base+path,{method:data?'POST':'GET',body:data?JSON.stringify(data):undefined,
      headers:{'Content-Type':'application/json','X-Portal':'1',cookie:session,...extra}});
    if(status==='stream'){assert.equal(res.status,200);return res;}
    const result=res.headers.get('content-type')?.includes('json')?await res.json():Buffer.from(await res.arrayBuffer());
    if(status) assert.equal(res.status,status,path+' '+(result?.error||''));
    return {status:res.status,data:result,cookie:res.headers.get('set-cookie')?.split(';')[0],headers:res.headers};
  };
  const challenge=async(name='judge01',status=200)=>(await call('auth/request',{email:name+'@techfiesta.test',role:name==='admin'?'admin':'judge'},'',status)).data;
  async function login(name) {
    const c=await challenge(name);
    return (await call('auth/verify',c)).cookie;
  }
  const change=async(a,b)=>{
    const {data}=await call('admin/preview',b,a);
    return (await call('admin/confirm',{id:data.id},a)).data;
  };
  return {cfg,store,schedule,scores,mail,call,login,challenge,change,sql:store.sql};
}

export async function teamLogin(call,team=1,member=1) {
  const email='tf27-'+String(team).padStart(3,'0')+'.member'+member+'@example.test';
  const c=await call('auth/request',{role:'team',email});
  return (await call('auth/verify',c.data)).cookie;
}
export const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));

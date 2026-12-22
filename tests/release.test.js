import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,unlinkSync,readFileSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setup} from './helper.js';
import {settings,productionRecords} from '../backend/config.js';
import {openDB,seed} from '../backend/db.js';
import {makeMailer} from '../backend/mail.js';
import {product} from '../product.js';

function scratch(t){
  const path=mkdtempSync(join(tmpdir(),'tf-check-'));
  t.after(()=>rmSync(path,{recursive:true,force:true}));
  return path;
}
test('Repeated reads see the latest file, dropped access, withdrawals and large streamed attachments',async t=>{
  const files=scratch(t);
  const {sql,login,call}=await setup(t,{files});
  const {id,file_key}=sql("SELECT id,file_key FROM submissions WHERE team_id=1 AND kind='ppt'").get();
  const name=join(files,file_key),path='judge/files/'+id;
  const j=await login('judge01'),other=await login('judge02');
  writeFileSync(name,'before');
  await Promise.all(Array.from({length:12},async()=>assert.equal((await call(path,null,j)).data.toString(),'before')));
  await call(path,null,other,404);
  writeFileSync(name+'.new','after!');
  renameSync(name+'.new',name);
  assert.equal((await call(path,null,j)).data.toString(),'after!');
  unlinkSync(name);await call(path,null,j,404);
  const bytes=Buffer.alloc(600000,0x51);
  writeFileSync(name,bytes);
  assert.deepEqual((await call(path,null,j)).data,bytes);
  sql('DELETE FROM assignments WHERE judge_id=1 AND team_id=1').run();
  await call(path,null,j,404);
});
test('Event roster rejects inactive judges, unverified teams and invalid domains before import',t=>{
  const seedPath=join(scratch(t),'roster.json');
  const cfg={...settings(),seedPath};
  const data=JSON.parse(readFileSync(settings().seedPath));
  const j={...data.judges[0],email:'judge@dummy.localdomain'};
  const team={...data.teams[0],members:[{role:'Team lead',email:'team@dummy.localdomain'}],files:[]};
  const roster={judges:[j],teams:[team],problems:data.problems,assignments:[[j.id,team.id]]};
  const read=()=>{writeFileSync(seedPath,JSON.stringify(roster));return productionRecords(cfg)};
  assert.equal(read().judges.length,1);
  for(const [obj,prop,value] of [[j,'active',false],[team,'paid',false],[team,'registered',false],[j,'domain','EdTech']]){
    const prev=obj[prop];obj[prop]=value;assert.throws(read,/Ineligible/);obj[prop]=prev;
  }
  cfg.rules={EdTech:['Healthcare']};j.domain='EdTech';
  assert.equal(read().assignments.length,1);
});
test('The per-process mail limiter spaces concurrent provider calls and preserves their request IDs',async t=>{
  assert.throws(()=>settings({MAIL_REQUESTS_PER_SECOND:'0'}),/MAIL_REQUESTS/);
  const store=openDB(join(scratch(t),'provider.sqlite'));t.after(()=>store.db.close());
  const log=[];
  const client=makeMailer(store,{...settings(),demo:false,mailRate:10,mailFetch:async(_,opt)=>{
    log.push([performance.now(),opt.headers['Idempotency-Key']]);return Response.json({id:'mock-id'});
  }});
  await Promise.all(Array.from({length:6},(_,i)=>client.deliver('judge@example.test','Sample','Demo','key'+i)));
  assert.deepEqual(log.map(x=>x[1]),['key0','key1','key2','key3','key4','key5']);
  assert(log.at(-1)[0]-log[0][0]>=470);
  assert.equal(store.sql('SELECT used FROM mail_quota').get().used,6);
});
test('Reopening a file database preserves the demo roster and migrations without duplicate records',t=>{
  const db=join(scratch(t),'reopen.sqlite'),cfg=settings();
  const first=openDB(db);
  assert(seed(first,cfg.seedPath));
  const count=first.sql('SELECT count(*) n FROM migrations').get().n;
  first.db.close();
  const next=openDB(db);
  try{
    assert.equal(seed(next,cfg.seedPath),false);
    assert.equal(next.sql('SELECT count(*) n FROM migrations').get().n,count);
    assert.equal(next.sql('SELECT count(*) n FROM judges').get().n,10);
    assert.equal(next.sql('PRAGMA integrity_check').get().integrity_check,'ok');
    assert.equal(next.sql('PRAGMA foreign_key_check').all().length,0);
    if(product.schedule)assert.equal(next.sql('SELECT count(*) n FROM conference_codes').get().n,0);
  }finally{next.db.close()}
});

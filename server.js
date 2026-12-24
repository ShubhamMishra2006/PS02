import { createServer } from 'node:http';
import { readFileSync,readdirSync } from 'node:fs';
import { resolve,join,extname,relative,sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDB,seed } from './backend/db.js';
import { bodyOf,ensure,send } from './backend/common.js';
import { makeAuth } from './backend/auth.js';
import { makeMailer } from './backend/mail.js';
import { makeAssignments } from './backend/assignments.js';
import { makeEvents } from './backend/events.js';
import { makeJudge } from './backend/judge.js';

import { product } from './product.js';
const scheduleModule=product.schedule ? await import('./backend/schedule.js') : null;
const scoreModule=product.scores ? null : null;
const root=fileURLToPath(new URL('.',import.meta.url));
import {settings,loadSettings,trialRecords,productionRecords} from './backend/config.js';
export {settings};

function staticFiles() {
  const folder=join(root,'frontend'), files=new Map();
  const types={'.css':'text/css','.js':'text/javascript','.html':'text/html','.woff':'font/woff','.svg':'image/svg+xml','.webp':'image/webp'};
  for (const entry of readdirSync(folder,{recursive:true,withFileTypes:true})) {
    const type=types[extname(entry.name)];
    if (!entry.isFile() || !type) continue;
    const path=join(entry.parentPath,entry.name);
    files.set('/'+relative(folder,path).split(sep).join('/'),{type,bytes:readFileSync(path)});
  }
  files.set('/',files.get('/index.html'));
  return files;
}

export function portal(cfg) {
  const store=openDB(cfg.database);
  if(cfg.autoSeed) seed(store,cfg.local?trialRecords(cfg):cfg.seedPath);
  if(!cfg.demo&&!cfg.local&&!cfg.transport&&store.sql("SELECT 1 FROM judges WHERE email LIKE '%.test' UNION SELECT 1 FROM team_members WHERE email LIKE '%.test'").get())
    throw Error('Demo records cannot be used for production.');
  const overlap=store.sql('SELECT 1 FROM judges WHERE email=? UNION SELECT 1 FROM team_members WHERE email=? COLLATE NOCASE');
  for(const email of cfg.admins)if(overlap.get(email,email)){
    store.db.close();
    throw Error('Each admin must have a separate email.');
  }
  const mail=makeMailer(store,cfg), auth=makeAuth(store,cfg,mail);
  const events=makeEvents(auth);
  const schedule=scheduleModule?.makeSchedule(store,cfg,mail);
  const scores=scoreModule?.makeScores(store,cfg);
  const admin=makeAssignments(store,cfg,mail,events,schedule,scores), judge=makeJudge(store,cfg);
  const assets=staticFiles();
  const server=createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('Content-Security-Policy',"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try {
      const url=new URL(req.url,'http://localhost'), path=url.pathname, method=req.method;
      if(cfg.local)ensure('http://'+req.headers.host===cfg.origin,403,'Use the exact local address shown in the terminal.');
      if(cfg.demo && !cfg.preview) ensure(/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host||''),403,'Local demo only.');
      const page=['/','/index.html','/workspace.html'].includes(path);
      const asset=assets.get(page?(auth.session(req)?'/workspace.html':'/index.html'):path);
      if(asset && method==='GET') {
        res.writeHead(200,{'Content-Type':asset.type,'Content-Length':asset.bytes.length,
          'Cache-Control':path.startsWith('/assets/')?'public, max-age=86400':'private, no-store'});
        return res.end(asset.bytes);
      }
      const route=method+' '+path;
      if(route==='GET /api/health') return send(res,{ok:!!store.sql('SELECT 1').get()});
      if(method==='POST' && req.headers.origin) {
        const expected=cfg.demo?'http://'+req.headers.host:cfg.origin;
        ensure(req.headers.origin===expected || (cfg.preview && req.headers['sec-fetch-site']==='same-origin'),403,'Invalid request origin.');
      }
      const b=method==='POST'?await bodyOf(req):null;
      if(route==='POST /api/auth/request') return send(res,await auth.request(b,req.socket.remoteAddress));
      if(route==='POST /api/auth/status')return send(res,auth.status(b));
      if(route==='POST /api/auth/verify') return send(res,auth.verify(b,req,res));
      if(route==='POST /api/logout') return send(res,auth.logout(req,res));
      const u=auth.session(req);
      if(route==='GET /api/me') return send(res,{user:u?{role:u.role,name:u.name,email:u.email,domain:u.domain,position:u.position}:null,product,
        local:!!cfg.local,provider:cfg.demo?'demo':cfg.provider,demo:cfg.demo,exampleAdmin:cfg.demo?cfg.admin:undefined});
      ensure(u,401,'Please sign in again.');
      if(route==='POST /api/checks/delivery'){
        ensure(u.role==='admin',403,'Admin access required.');
        return send(res,await mail.receipt(u.key));
      }
      if(schedule && path.startsWith('/api/schedule/'))
        return await schedule.handle(u,method,path.slice(14),url.searchParams,b,res);
      if(scores && path.startsWith('/api/scores/'))
        return scores.handle(u,method,path.slice(12),url.searchParams,b,res);
      if(product.assignments && path.startsWith('/api/admin/')) {
        ensure(u.role==='admin',403,'Admin access required.');
        if(route==='GET /api/admin/board') return send(res,admin.board());
        if(route==='POST /api/admin/preview') return send(res,admin.preview(u,b));
        if(route==='POST /api/admin/confirm') return send(res,admin.commit(u,b));
        if(route==='GET /api/admin/history') return send(res,admin.history(url.searchParams.get('before')));
        if(route==='POST /api/admin/retry') return send(res,admin.retry(b));
      }
      if(method==='GET' && path.startsWith('/api/judge/')) {
        ensure(u.role==='judge',403,'Judge access required.');
        if(path==='/api/judge/events') return events.subscribe(req,res,u);
        if(path==='/api/judge/teams') return send(res,judge.list(u));
        const match=path.match(/^\/api\/judge\/(teams|files)\/(\d{1,14})$/);
        if(match) return match[1]==='teams'? send(res,judge.detail(u,+match[2])) : await judge.download(u,+match[2],res);
      }
      send(res,{error:'Not found.'},404);
    } catch(e) {
      if (res.headersSent) return res.destroy();
      if (!e.status) console.error(e);
      send(res,{error:e.status?e.message:'Unexpected server error. Please retry.'},e.status||500);
    }
  });
  // Leave idle HTTP connections open across normal think time and a queued burst.
  server.keepAliveTimeout=65000;
  server.headersTimeout=20000;
  const pulse=setInterval(events.heartbeat,1000).unref();
  const timer=setInterval(()=>{auth.clean();},20000).unref();
  const jobs=setInterval(()=>{void schedule.tick()},4000).unref();
  void mail.drain();
  server.once('close',()=>{clearInterval(pulse);clearInterval(timer);clearInterval(jobs);store.db.close();});
  return {server,store,mail,schedule,scores};
}

if (process.argv[1]===fileURLToPath(import.meta.url)) {
  const mode=process.argv.includes('--local-live')?'local':process.argv.includes('--production')?'prod':process.argv.includes('--demo')?'demo':'auto';
  let cfg;
  try{
    if(process.argv.includes('--preview')){
      const flag=process.argv.indexOf('--port');
      cfg=settings({PORT:flag>0?process.argv[flag+1]:product.port},'demo');
    }else cfg=loadSettings(mode);
  }catch(e){console.error(e.message);process.exit(1)}
  if(cfg.schedule&&cfg.local)console.log('Google redirect URI '+cfg.origin+'/api/schedule/callback');
  if (process.argv.includes('--migrate') || process.argv.includes('--seed')) {
    const store=openDB(cfg.database);
    if(process.argv.includes('--seed')) console.log(seed(store,cfg.demo?cfg.seedPath:productionRecords(cfg))?'Seeded.':'Database already populated. Skipped.');
    store.db.close();
    console.log('Migrations complete.');
  } else {
    if(process.argv.includes('--preview') && cfg.demo) cfg.preview=true;
    const {server}=portal(cfg);
    server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'Port in use. Change PORT in .env.':e.message);process.exitCode=1;});
    server.listen({host:cfg.host,port:cfg.port,backlog:4096},()=>{
      console.log('TechFiesta 2027 | '+(cfg.demo?'LOCAL DEMO - simulated email':cfg.local?'LOCAL LIVE - real email':'PRODUCTION')+' | '+(cfg.origin||'http://'+cfg.host+':'+cfg.port));
    });
  }
}

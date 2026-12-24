import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {existsSync,readFileSync,lstatSync} from 'node:fs';
import {token,hash} from './common.js';
import {product} from '../product.js';

const root=fileURLToPath(new URL('../',import.meta.url));
export const envFile=resolve(root,'.env');
export function loadSettings(mode) {
  if(existsSync(envFile))process.loadEnvFile(envFile);
  const env={...process.env};
  if(mode==='local'&&!env.GOOGLE_CLIENT_ID&&!env.GOOGLE_CLIENT_SECRET){
    const path=resolve(root,'private/google.json');
    if(existsSync(path)){
      let web;
      try{web=JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,'')).web}catch{}
      if(!web?.client_id||!web.client_secret)throw Error('private/google.json must be the downloaded Web application client JSON.');
      const uri='http://127.0.0.1:'+(env.PORT||product.port)+'/api/schedule/callback';
      if(web.redirect_uris&&!web.redirect_uris.includes(uri))throw Error('Register '+uri+' and download the updated OAuth client JSON.');
      env.GOOGLE_CLIENT_ID=web.client_id;
      env.GOOGLE_CLIENT_SECRET=web.client_secret;
    }
  }
  return settings(env,mode);
}
const address=s=>String(s||'').trim().toLowerCase();
export function inbox(v) {
  return v.length<255 && /^[^\s@<>,;]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(v) &&
    !/@(?:.*\.)?(?:example\.(?:org|net|com)|test|invalid|localhost)$/i.test(v);
}
export function settings(env={},mode='auto'){
  if(!['auto','local','prod','demo'].includes(mode))throw Error('Unknown launch mode.');
  if(mode==='auto' && env.DEMO_MODE!==undefined && !['true','false'].includes(env.DEMO_MODE))throw Error('Check DEMO_MODE.');
  const local=mode==='local',demo=mode==='demo'||(mode==='auto'&&env.DEMO_MODE!=='false');
  const host=local?'127.0.0.1':env.HOST||'127.0.0.1', port=Number(env.PORT||product.port);
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid PORT.');
  if(demo&&!['127.0.0.1','localhost','::1'].includes(host))throw Error('Demo codes are visible. Use loopback only.');
  const origin=local?'http://127.0.0.1:'+port:demo?undefined:env.APP_ORIGIN;
  const admin=demo?'admin@techfiesta.test':address(env.ADMIN_EMAIL);
  // The demo and three-inbox trial never use the production allowlist.
  const production=!demo&&!local;
  const extra=production&&env.ADMIN_EMAILS?.trim()?env.ADMIN_EMAILS.split(',').map(address):[];
  const admins=new Set([admin,...extra]);
  const judge=local?address(env.JUDGE_EMAIL):'', team=local&&product.schedule?address(env.TEAM_EMAIL):'';
  const provider=demo?'demo':(env.MAIL_PROVIDER||'resend').trim().toLowerCase();
  const from=demo?'':provider==='gmail'?admin:address(env.MAIL_FROM);
  const googleId=!demo&&product.schedule?env.GOOGLE_CLIENT_ID?.trim():'';
  const googleSecret=!demo&&product.schedule?env.GOOGLE_CLIENT_SECRET?.trim():'';
  const problems=[];
  if(!demo){
    if(!inbox(admin)) problems.push('ADMIN_EMAIL');
    if(extra.some(v=>!inbox(v))||admins.size!==1+extra.length)
      problems.push('ADMIN_EMAILS (unique additional inboxes, comma-separated)');
    if(!inbox(from)) problems.push('MAIL_FROM (sender address only)');
    if(!['gmail','resend'].includes(provider)||(!local&&provider!=='resend')) problems.push('MAIL_PROVIDER (use resend for production)');
    if(provider==='resend'&&!env.RESEND_API_KEY?.trim()) problems.push('RESEND_API_KEY');
    if(provider==='gmail'&&(!googleId||!googleSecret))problems.push('private/google.json or both Google OAuth settings');
    if(provider==='gmail'&&(!judge||!team))problems.push('JUDGE_EMAIL and TEAM_EMAIL for the Gmail trial');
    if((env.APP_SECRET?.trim().length||0)<32) problems.push('APP_SECRET (run setup)');
    if(!!googleId!==!!googleSecret)problems.push(googleId?'GOOGLE_CLIENT_SECRET':'GOOGLE_CLIENT_ID');
    if(judge&&!inbox(judge))problems.push('JUDGE_EMAIL');
    if(team&&!inbox(team))problems.push('TEAM_EMAIL');
    const roles=[admin,judge,team].filter(Boolean);
    if(new Set(roles).size!==roles.length)problems.push('separate role inboxes');
    if(!local&&(!origin?.startsWith('https://')||!URL.canParse(origin)||new URL(origin).origin!==origin))
      problems.push('APP_ORIGIN (HTTPS, no path or trailing slash)');
    if(problems.length)throw Error('Check these .env fields — '+problems.join(', '));
  }
  let rules;
  try{rules=JSON.parse(env.DOMAIN_RULES||'{}')}catch{throw Error('Invalid DOMAIN_RULES')}
  if(!rules||Array.isArray(rules)||typeof rules!=='object'||Object.values(rules).some(v=>!Array.isArray(v)||v.some(x=>typeof x!=='string')))throw Error('Invalid DOMAIN_RULES');
  const dailyLimit=Number(env.MAIL_DAILY_LIMIT||3000);
  if(!Number.isSafeInteger(dailyLimit)||dailyLimit<1)throw Error('Use a positive MAIL_DAILY_LIMIT.');
  const mailRate=Number(env.MAIL_REQUESTS_PER_SECOND||8);
  if(!Number.isSafeInteger(mailRate)||mailRate<1||mailRate>1000)throw Error('Use MAIL_REQUESTS_PER_SECOND between 1 and 1000.');
  const ipLimit=production&&env.AUTH_REQUESTS_PER_MINUTE?Number(env.AUTH_REQUESTS_PER_MINUTE):undefined;
  if(ipLimit!==undefined&&(!Number.isSafeInteger(ipLimit)||ipLimit<1))
    throw Error('Use a positive AUTH_REQUESTS_PER_MINUTE.');
  const mailWorkers=production?Number(env.MAIL_WORKERS||1):1;
  if(!Number.isSafeInteger(mailWorkers)||mailWorkers<1||mailWorkers>32)
    throw Error('Use MAIL_WORKERS between 1 and 32.');
  // Changing trial identities must never reuse an old organizer or send to old recipients.
  const trialKey=local?hash(JSON.stringify([admin,judge,team,googleId,provider,env.GOOGLE_CALENDAR_ID,env.APP_SECRET])).slice(0,24):'';
  const database=resolve(root,local?'var/trial-'+trialKey+'.sqlite':demo?'var/demo-v2.sqlite':env.DB_PATH||'var/live.sqlite');
  if(!local&&!demo&&(/^(trial-|demo-v2\.)/.test(database.split(/[\\/]/).at(-1))))throw Error('Choose a separate production database.');
  const sample=demo||local;
  return {...product,provider,demo,local,host,port,dailyLimit,mailRate,mailWorkers,ipLimit,admin,admins,judge,team,origin,googleId,googleSecret,
    secret:demo?token():env.APP_SECRET,calendar:env.GOOGLE_CALENDAR_ID||'primary',
    apiKey:demo?'':env.RESEND_API_KEY?.trim(),from,database,autoSeed:sample,
    seedPath:resolve(root,sample?'seed/records.json':env.SEED_PATH||'private/records.json'),
    files:resolve(root,sample?'seed/files':env.FILE_ROOT||'private/files'),rules};
}
export function trialRecords(cfg){
  const data=JSON.parse(readFileSync(cfg.seedPath,'utf8'));
  const judge={...data.judges[0],email:cfg.judge};
  const team={...data.teams[0],members:cfg.team?[{...data.teams[0].members[0],email:cfg.team,phone:null}]:[]};
  return {judges:cfg.judge?[judge]:[],teams:[team],problems:data.problems.slice(0,1),assignments:cfg.judge?[[1,1]]:[]};
}
export function productionRecords(cfg){
  if(!existsSync(cfg.seedPath))throw Error('Provide private/records.json before importing event data.');
  const data=JSON.parse(readFileSync(cfg.seedPath,'utf8'));
  if(!Array.isArray(data.teams)||!Array.isArray(data.judges)||!Array.isArray(data.assignments)||!Array.isArray(data.problems))
    throw Error('Include judges, teams, assignments and problems in the roster.');
  for(const t of data.teams){t.files??=[];t.abstract??=''}
  const seen=new Set(cfg.admins);
  for(const r of [...data.judges,...data.teams.flatMap(t=>t.members)]){
    const email=address(r.email);
    if(!inbox(email)||seen.has(email))throw Error('Provide unique real inboxes for all admins, judges and members.');
    seen.add(email);r.email=email;
  }
  for(const t of data.teams){
    if(cfg.schedule&&t.members.filter(m=>m.role==='Team lead').length!==1)throw Error('Each team requires one Team lead.');
    for(const f of t.files||[])if(!/^[a-z0-9][a-z0-9_.-]{0,149}$/i.test(f.key)||!lstatSync(resolve(cfg.files,f.key),{throwIfNoEntry:false})?.isFile())throw Error('Check submission files in private/files.');
  }
  const judges=new Map(data.judges.map(j=>[j.id,j])),teams=new Map(data.teams.map(t=>[t.id,t]));
  const domains=new Map(data.problems.map(p=>[p.id,p.domain]));
  for(const [jid,tid] of data.assignments){
    const j=judges.get(jid),t=teams.get(tid),domain=domains.get(t?.problem);
    if(!j?.active||!t?.registered||!t.paid||!domain||
      (j.domain!==domain&&!cfg.rules[j.domain]?.includes(domain)))throw Error('Ineligible judge, team or domain in imported assignments.');
  }
  return data;
}

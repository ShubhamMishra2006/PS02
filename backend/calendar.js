import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto';
import {token,ensure} from './common.js';

// One organizer per deployment. Only the server ever sees Google credentials.
export function calendarClient({sql},cfg){
  const callback=cfg.origin+'/api/schedule/callback';
  const ready=!!(cfg.googleId&&cfg.googleSecret&&!cfg.demo);
  const stored=()=>sql('SELECT encrypted FROM organizer WHERE id=1').get()?.encrypted;
  const status=()=>({demo:cfg.demo,configured:ready,connected:ready&&!!stored()});
  const key=createHash('sha256').update('calendar-v1:'+cfg.secret).digest();
  const http=cfg.googleFetch||fetch;
  const gmail=cfg.local&&cfg.provider==='gmail';
  const scopes=['https://www.googleapis.com/auth/calendar.events.owned'];
  if(gmail)scopes.push('https://www.googleapis.com/auth/gmail.send','https://www.googleapis.com/auth/userinfo.email');
  let refreshing=null;
  let access,expires=0;
  function encrypt(plain){
    const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);
    const data=Buffer.concat([c.update(plain,'utf8'),c.final()]);
    return Buffer.concat([iv,c.getAuthTag(),data]).toString('base64');
  }
  function decrypt(blob){
    const b=Buffer.from(blob,'base64');
    const d=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));
    d.setAuthTag(b.subarray(12,28));
    return Buffer.concat([d.update(b.subarray(28)),d.final()]).toString('utf8');
  }
  function start(u) {
    ensure(ready,409,'Configure the Google OAuth client and exact redirect URI first.');
    const state=token();
    sql('DELETE FROM oauth_states WHERE expires_at<? OR session_key=?').run(Date.now(),u.key);
    sql('INSERT INTO oauth_states VALUES(?,?,?)').run(state,u.key,Date.now()+600000);
    return {url:'https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({
      client_id:cfg.googleId,redirect_uri:callback,response_type:'code',state,
      scope:scopes.join(' '),...(gmail?{login_hint:cfg.admin}:{}),access_type:'offline',prompt:'consent'
    })};
  }
  async function exchange(params){
    const r=await http('https://oauth2.googleapis.com/token',{method:'POST',signal:AbortSignal.timeout(12000),
      body:new URLSearchParams({...params,client_id:cfg.googleId,client_secret:cfg.googleSecret})});
    ensure(r.ok,502,'Google authorization failed. Reconnect the organizer.');
    const v=await r.json();
    ensure(v.access_token,502,'Google did not grant access.');
    if(v.scope)ensure(scopes.every(s=>v.scope.split(' ').includes(s)),403,'Grant all requested permissions to the test organizer and reconnect.');
    return v;
  }
  function accept(v){access=v.access_token;expires=Date.now()+(Number(v.expires_in||3600)-90)*1000}
  async function finish(u,q) {
    ensure(ready && sql('DELETE FROM oauth_states WHERE state=? AND session_key=? AND expires_at>? RETURNING state')
      .get(q.get('state')||'',u.key,Date.now()),403,'Expired or invalid authorization request.');
    ensure(q.get('code'),400,'Google access was not granted.');
    const v=await exchange({code:q.get('code'),redirect_uri:callback,grant_type:'authorization_code'});
    ensure(v.refresh_token,502,'No offline credential received. Reconnect the organizer.');
    if(gmail){
      const profile=await http('https://www.googleapis.com/oauth2/v2/userinfo',{
        signal:AbortSignal.timeout(12000),headers:{Authorization:'Bearer '+v.access_token}});
      const user=profile.ok&&await profile.json();
      ensure(user?.verified_email===true&&user.email?.toLowerCase()===cfg.admin,403,'Sign in with the verified Google account matching ADMIN_EMAIL.');
    }
    accept(v);
    sql('INSERT OR REPLACE INTO organizer VALUES(1,?,?)').run(encrypt(v.refresh_token),Date.now());
  }
  async function api(url,method='GET',body,allow=[]){
    if(!access||Date.now()>=expires){
      ensure(ready && stored(),409,'Connect the organizer calendar.');
      refreshing??=exchange({grant_type:'refresh_token',refresh_token:decrypt(stored())}).then(accept).finally(()=>{refreshing=null});
      await refreshing;
    }
    const r=await http(url,{method,signal:AbortSignal.timeout(15000),
      headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},
      body:body&&JSON.stringify(body)});
    if(r.status===401)expires=0;
    if(allow.includes(r.status))return {httpCode:r.status};
    ensure(r.ok,502,(url.includes('gmail.googleapis.com')?'Gmail':'Calendar')+' returned HTTP '+r.status+'. Check access and retry.');
    return r.status===204?{}:r.json();
  }
  async function sendGmail(to,subject,body,id){
    ensure(gmail&&[cfg.admin,cfg.judge,cfg.team].includes(to),403,'Recipient excluded from trial.');
    ensure(!/[\r\n]/.test(to+cfg.admin+subject),400,'Invalid message header.');
    const words=[''];
    for(const ch of subject){
      if(Buffer.byteLength(words.at(-1)+ch)>42)words.push('');
      words[words.length-1]+=ch;
    }
    const encoded=words.map(x=>'=?UTF-8?B?'+Buffer.from(x).toString('base64')+'?=').join('\r\n ');
    const payload=Buffer.from(body.replace(/\r?\n/g,'\r\n')).toString('base64').match(/.{1,76}/g).join('\r\n');
    const raw=Buffer.from(['From: '+cfg.admin,'To: '+to,'Subject: '+encoded,'Date: '+new Date().toUTCString(),
      'Message-ID: <'+createHash('sha256').update(id).digest('hex')+'@techfiesta.invalid>',
      'MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',payload].join('\r\n')).toString('base64url');
    const answer=await api('https://gmail.googleapis.com/gmail/v1/users/me/messages/send','POST',{raw});
    ensure(typeof answer?.id==='string'&&answer.id,502,'Gmail did not acknowledge the message.');
    return answer.id;
  }
  async function sync(m){
    if(cfg.demo)return {state:'Simulated',link:null};
    const base='https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(m.calendar_id)+'/events';
    const path=base+'/'+encodeURIComponent(m.google_event_id);
    const updates=m.test?'none':'all';
    const params='?conferenceDataVersion=1&sendUpdates='+updates;
    if(m.operation==='cancel'){
      await api(path+'?sendUpdates='+updates,'DELETE',undefined,[404,410]);
      return {state:'Synced',link:null};
    }
    const event={
      ...(m.test?{visibility:'private',transparency:'transparent'}:{}),
      summary:'TechFiesta 2027 · '+m.team+' · '+m.round,description:'Team presentation and judge Q&A. Please join five minutes early.',
      start:{dateTime:new Date(m.starts_at).toISOString(),timeZone:'Asia/Kolkata'},
      end:{dateTime:new Date(m.ends_at).toISOString(),timeZone:'Asia/Kolkata'},
      attendees:JSON.parse(m.attendees).map(email=>({email})),guestsCanInviteOthers:false,
      extendedProperties:{private:{tfRevision:String(m.revision),tfEvent:m.google_event_id}}
    };
    const conferenceData={createRequest:{requestId:m.request_id,conferenceSolutionKey:{type:'hangoutsMeet'}}};
    let v;
    if(m.operation==='create'){
      v=await api(base+params,'POST',{...event,id:m.google_event_id,conferenceData},[409]);
      if(v.httpCode===409)v=await api(path);
    }else if(['patch','conference'].includes(m.operation)){
      v=await api(path+params,'PATCH',m.operation==='conference'?{...event,conferenceData}:event);
    }else v=await api(path,'GET',undefined,[404,410]);
    const addresses=xs=>(xs||[]).map(a=>a.email?.toLowerCase()).sort().join(',');
    if(v.httpCode||v.status==='cancelled'||(v.extendedProperties?.private?.tfEvent&&v.extendedProperties.private.tfEvent!==m.google_event_id)||v.id!==m.google_event_id||Date.parse(v.start?.dateTime)!==m.starts_at||
      Date.parse(v.end?.dateTime)!==m.ends_at||addresses(v.attendees)!==addresses(event.attendees))
      return {state:'Discrepancy',error:'Google time, attendees or event differ. Review the organizer calendar.'};
    const conf=v.conferenceData,code=conf?.createRequest?.status?.statusCode;
    if(code==='failure')return {state:'Failed',error:'Google could not create a conference.',retryConference:true};
    const link=conf?.entryPoints?.find(e=>e.entryPointType==='video')?.uri||v.hangoutLink;
    if(!link&&code!=='pending'&&m.status==='Pending sync'&&m.meet_url)
      return {state:'Discrepancy',error:'The original Meet link is missing. Check the organizer calendar before retrying.'};
    if(!link&&code!=='pending'&&m.status==='Scheduled'&&m.operation==='check')
      return {state:'Discrepancy',error:'Google Meet was removed. Review the event or restore it with a new conference.',retryConference:true};
    if(code==='pending'||!link)return {state:'Pending',link:null};
    ensure(/^https:\/\/meet\.google\.com\/[a-z0-9-]+(?:[?/].*)?$/i.test(link),502,'Unexpected conference URL.');
    if(m.operation==='check'&&m.meet_url&&new URL(m.meet_url).pathname!==new URL(link).pathname)
      return {state:'Discrepancy',error:'Google Meet changed. Check the organizer calendar before approving the new link.'};
    return {state:'Synced',link};
  }
  let testing=false;
  async function probe(){
    ensure(status().connected,409,'Connect the organizer first.');
    ensure(!testing,409,'A test is already in progress.');
    testing=true;
    const start=Math.floor(Date.now()/60000)*60000+86400000;
    const m={test:true,team:'PRO MAN',round:'Private Meet test',calendar_id:cfg.calendar,
      google_event_id:token(),request_id:token(),starts_at:start,ends_at:start+900000,revision:1,attendees:'[]',operation:'create'};
    let result;
    try{
      result=await sync(m);
      for(let n=0;result.state==='Pending'&&n<6;n++){
        await new Promise(resolve=>setTimeout(resolve,1500));
        result=await sync({...m,operation:'check'});
      }
      ensure(result.state==='Synced'&&result.link,502,result.error||'Meet was not ready. Retry in a minute.');
      const moved={...m,starts_at:start+60000,ends_at:m.ends_at+60000,revision:2};
      for(const operation of ['patch','check']){
        const v=await sync({...moved,operation});
        ensure(v.state==='Synced'&&v.link===result.link,502,'Could not verify the rescheduled conference.');
      }
      return {verified:true,removed:true};
    }catch(e){
      if(e.status)throw e;
      ensure(false,502,'Calendar test failed. Check organizer access and retry.');
    }finally{
      try{await sync({...m,operation:'cancel'})}
      catch{ensure(false,502,'Cleanup was not confirmed. Check the organizer calendar for a Private Meet test tomorrow.')}
      finally{testing=false}
    }
  }
  return {status,start,finish,sync,probe,sendGmail};
}

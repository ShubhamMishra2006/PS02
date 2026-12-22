// Supervised exercise of the actual scheduling API. Runs only with the local three-inbox fixture.
// Do not print or persist OTPs, cookies, addresses, Google event IDs or Meet links in the report.
import {createInterface} from 'node:readline/promises';
import {stdin,stdout} from 'node:process';
import {setTimeout as sleep} from 'node:timers/promises';
import {once} from 'node:events';
import {writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {portal} from '../server.js';
import {loadSettings} from '../backend/config.js';

const requireCheck=(ok,message)=>{if(!ok)throw Error(message)};
export async function exercise(cfg,app,ask,report,log=console.log){
  requireCheck(cfg.local&&!cfg.demo&&cfg.host==='127.0.0.1'&&cfg.admin&&cfg.judge&&cfg.team,'Use three separate inboxes and the local trial only.');
  const {store:{sql},schedule}=app;
  const contacts=sql("SELECT email FROM judges UNION ALL SELECT email FROM team_members").all().map(x=>x.email);
  requireCheck(contacts.length===2&&contacts.includes(cfg.judge)&&contacts.includes(cfg.team),'Trial fixture mismatch. Check your local configuration.');
  requireCheck(sql('SELECT 1 FROM organizer WHERE id=1').get(),'Run npm.cmd run connect first.');
  requireCheck(!sql("SELECT 1 FROM meetings WHERE status IN ('Scheduled','Pending sync') OR sync_status IN ('Pending','Failed','Discrepancy')").get(),
    'Finish or cancel outstanding test meetings in the portal before starting another trial.');
  const sessions={},origin=cfg.origin;
  let meeting,window;
  const record=key=>{report.checks.push(key);log('Passed · '+key)};
  async function request(role,path,body){
    const res=await fetch(origin+'/api/'+path,{
      method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(125000),
      headers:{Origin:origin,'Content-Type':'application/json','X-Portal':'1',Cookie:sessions[role]||''},
      body:body?JSON.stringify(body):undefined});
    const data=await res.json();
    if(!res.ok)throw Error(data.error||'Portal request failed.');
    if(path==='auth/verify')sessions[role]=res.headers.get('set-cookie').split(';')[0];
    return data;
  }
  const admin=(path,body)=>request('admin','schedule/'+path,body);
  async function login(role){
    const c=await request(role,'auth/request',{role,email:cfg[role]});
    requireCheck(!c.code,'Demo codes cannot be used here.');
    while(c.pending){await sleep(1800);Object.assign(c,await request(role,'auth/status',{id:c.id}))}
    for(let i=0;i<3;i++){
      const code=(await ask('Enter the six-digit '+role+' code here on this laptop only, or type STOP to exit. ')).trim();
      if(code==='STOP')throw Error('Stopped by operator.');
      try{await request(role,'auth/verify',{id:c.id,code});break}
      catch(e){if(i===2)throw e;log('Check the inbox and try the latest code again.')}
    }
    requireCheck((await request(role,'me')).user?.role===role,'Incorrect session role.');
    record(role+' inbox OTP and session');
  }
  async function until(fn,description){
    const end=Date.now()+110000;
    do{
      if(fn())return;
      await sleep(400);
    }while(Date.now()<end);
    throw Error('Timed out waiting for '+description+'. Review Calendar and Mail & activity.');
  }
  async function mails(category,ref,subject,min=2){
    const match=sql("SELECT status FROM email_jobs WHERE category=? AND reference_id=? AND instr(subject,?)>0");
    await until(()=>{
      const rows=match.all(category,ref,subject);
      if(rows.some(r=>r.status==='failed'))throw Error('Mail job failed. Check the provider and Mail & activity.');
      return rows.filter(r=>r.status==='sent').length>=min;
    },'provider acceptance');
    record(category+' · '+subject+' accepted by provider');
  }
  const row=()=>sql('SELECT * FROM meetings WHERE id=?').get(meeting);
  async function settle(target){
    await until(()=>{
      const m=row();
      if(['Failed','Discrepancy'].includes(m.sync_status))throw Error(m.error||'Check the calendar status.');
      return m.status===target&&m.sync_status==='Synced';
    },target);
    return row();
  }
  try{
    await login('admin');
    requireCheck((await admin('status')).connected,'Connect the Google organizer first.');
    const probe=await admin('probe',{confirm:true});
    requireCheck(probe.verified&&probe.removed,'Private test was not verified.');
    record('Private Meet created, moved, read back and removed');
    const date=new Date(Date.now()+2*86400000+19800000).toISOString().slice(0,10);
    const win=await admin('window',{name:'PS02 test '+new Date().toISOString().slice(0,16),round:'Online',
      first:date,last:date,start:'10:00',end:'11:00',minutes:15,buffer:5,deadline:date+'T09:00',reminder:4320});
    window=win.id;
    const invited=await admin('invite',{action:'invite',window});
    requireCheck(invited.count===2,'Expected two private invitations.');
    await mails('invite',window,'availability');
    await login('judge');await login('team');
    const overview=role=>request(role,'schedule/overview?window='+window);
    for(const role of ['judge','team']){
      const a=await overview(role);
      requireCheck(a.mine&&!a.people&&a.slots.length>=2,'Unexpected availability form.');
      const slots=a.slots.slice(0,2).map((s,i)=>({id:s.id,preferred:role==='judge'&&!i}));
      await request(role,'schedule/respond',{window,notes:'PS02 live trial',slots});
      requireCheck((await overview(role)).mine.slots[0].id===slots[0].id,'Preference save failed.');
    }
    record('Judge availability and team rankings stored privately');
    const proposal=async edit=>(await admin('plan?window='+window+'&edit='+edit))[0];
    const initial=await proposal(0);
    requireCheck(initial?.suggested&&initial.missing===0,'A common time could not be proposed.');
    const book=(t,slot,edit=0)=>admin('book',{window,edit,confirm:true,rows:[{team:t.id,slot,stamp:t.stamp}]});
    meeting=(await book(initial,initial.suggested)).ids[0];
    const first=await settle('Scheduled');
    requireCheck(first.meet_url&&first.google_event_id&&first.request_id,'Missing Google event details.');
    await admin('change',{action:'check',id:meeting,revision:first.revision});
    const readBack=await settle('Scheduled');
    requireCheck(readBack.meet_url===first.meet_url,'Meet link changed before verification.');
    record('Initial Google event time, guests and link read back');
    const recipients=JSON.parse(first.attendees);
    requireCheck(recipients.length===2&&recipients.includes(cfg.judge)&&recipients.includes(cfg.team),'Unexpected attendees.');
    for(const role of ['judge','team']){
      const own=(await overview(role)).meetings.find(m=>m.id===meeting);
      requireCheck(own?.meet_url===first.meet_url&&!own.attendees&&!own.google_event_id,'Calendar privacy or link mismatch.');
    }
    record('Calendar event and Meet link visible to both invitees');
    await mails('meeting',meeting,'Booking confirmed');
    await schedule.tick();
    await mails('meeting',meeting,'Meeting reminder');
    await ask('Check the event and messages in the two test inboxes. Press Enter to move and cancel the booking. ');
    const edit=await proposal(meeting);
    const alt=edit.valid.find(s=>s.id!==first.slot_id);
    requireCheck(alt,'Missing alternative time.');
    await book(edit,alt.id,meeting);
    const moved=await settle('Scheduled');
    requireCheck(first.google_event_id===moved.google_event_id&&moved.starts_at!==first.starts_at&&moved.meet_url===first.meet_url,'Reschedule did not preserve the event and Meet link.');
    await admin('change',{action:'check',id:meeting,revision:moved.revision});
    await settle('Scheduled');
    record('Same Google event and Meet link after reschedule and read-back');
    await mails('meeting',meeting,'Meeting rescheduled');
    await mails('meeting',meeting,'Meeting reminder',4);
  }finally{
    try{
      if(meeting){
        const m=row();
        if(m.status!=='Cancelled')await admin('change',{id:meeting,revision:m.revision,action:'cancel'});
        await settle('Cancelled');
        requireCheck(!row().meet_url,'Join link remained after cancellation.');
        report.cancelled=true;
        record('Cancellation synced and local join link removed');
        await mails('meeting',meeting,'Meeting cancelled');
      }
    }finally{
      for(const r of Object.keys(sessions))await request(r,'logout',{}).catch(()=>{});
    }
  }
  const yes=await ask('Did both invitees receive the forms, meeting and change emails and see cancellation? Type YES only after checking, or Enter for pending. ');
  report.recipientConfirmation=yes.trim()==='YES'?'operator confirmed':'pending';
  report.workflow='passed';
}

async function run(){
  const cfg=loadSettings('local');
  requireCheck(cfg.judge&&cfg.team&&cfg.googleId,'Set three inboxes, then run npm.cmd run check and npm.cmd run connect.');
  const rl=createInterface({input:stdin,output:stdout});
  const ask=q=>rl.question(q);
  const report={product:'PS02',provider:cfg.provider,at:new Date().toISOString(),workflow:'incomplete',checks:[],recipientConfirmation:'pending'};
  let app;
  try{
    console.log('This sends real OTPs to ADMIN_EMAIL, JUDGE_EMAIL and TEAM_EMAIL, forms to the judge and team lead, and calendar invites, confirmations, reminders, updates and cancellations to both invitees.');
    console.log('It creates, moves and deletes a private test and an invited test on the configured test calendar. During the trial, leave this process running. Check only inboxes you control.');
    if((await ask('To approve this live test type RUN PS02. ')).trim()!=='RUN PS02'){console.log('Stopped before any requests.');return}
    app=portal(cfg);
    app.server.listen(cfg.port,cfg.host);
    await once(app.server,'listening');
    await exercise(cfg,app,ask,report);
  }finally{
    rl.close();
    if(app){
      await new Promise(r=>{app.server.close(r);app.server.closeAllConnections()});
      await writeFile('ps02-result.json',JSON.stringify(report,null,2)+'\n',{mode:0o600});
      console.log('Sanitized report saved to ps02-result.json. Inspect it before sharing.');
      if(report.workflow!=='passed')console.log('Review the test calendar and Mail & activity for any unfinished work. Do not rerun until resolved.');
    }
  }
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
  run().catch(e=>{console.error(e.code==='EADDRINUSE'?'Stop the other server before starting the trial.':e.message);process.exitCode=1});


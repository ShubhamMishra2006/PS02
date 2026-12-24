// The outbox is written in the same transaction as each assignment change.
// The HTTPS call is made only after commit. An interrupted send can be reclaimed.
import {setTimeout as wait} from 'node:timers/promises';
import {calendarClient} from './calendar.js';
import {ensure} from './common.js';
export function makeMailer(store, cfg) {
  const {sql,tx} = store;
  const gmail=cfg.local&&cfg.provider==='gmail'?calendarClient(store,cfg):null;
  // One provider budget for code delivery, queued notifications, retries and receipts.
  // Space request starts without blocking other HTTP routes or waiting for the previous response.
  let gate=Promise.resolve(),nextStart=0;
  const interval=Math.ceil(1000/(cfg.mailRate||8));
  function pace(){
    gate=gate.then(async()=>{
      const ms=Math.ceil(nextStart-performance.now());
      if(ms>0)await wait(ms);
      nextStart=performance.now()+interval;
    });
    return gate;
  }
  function deliver(to, subject, text, id, otp=false) {
    return sendMessage(to,subject,text,id,otp,false);
  }
  async function sendMessage(to,subject,text,id,otp,reserved) {
    const day=new Date().toISOString().slice(0,10);
    if(!cfg.demo || cfg.enforceQuota){
      const n=sql(`INSERT INTO mail_quota VALUES(?,1) ON CONFLICT(day) DO UPDATE SET used=used+1
        WHERE used<? RETURNING used`).get(day,cfg.dailyLimit);
      if(!n) throw Error('Mail service daily limit reached. Retry tomorrow.');
    }
    if (cfg.transport) return cfg.transport({to,subject,text,id});
    if (cfg.demo) return;
    if(cfg.local && ![cfg.admin,cfg.judge,cfg.team].includes(to)) throw Error('Mail service recipient excluded.');
    // Retries reuse the same provider key. Keep OTP retries short.
    let r;
    for(let attempt=0;attempt<3;attempt++){
      if(!reserved||attempt>0)await pace();
      if(otp&&!sql('SELECT 1 FROM otp_sessions WHERE id=? AND used_at IS NULL AND expires_at>?').get(id,Date.now()))
        throw Error('Mail service code no longer current. Request a new code.');
      if(gmail){
        try{return await gmail.sendGmail(to,subject,text,id)}
        catch(e){throw Error('Mail service Gmail send failed. '+(e.status?e.message:'Check Sent messages before retrying.'))}
      }
      r=await (cfg.mailFetch||fetch)('https://api.resend.com/emails', {
        method:'POST',signal:AbortSignal.timeout(10000),
        headers:{Authorization:'Bearer '+cfg.apiKey,'Content-Type':'application/json','Idempotency-Key':id},
        body:JSON.stringify({from:cfg.from,to:[to],subject,text})
      });
      if(r.ok||attempt===2||![429,500,502,503,504].includes(r.status))break;
      const seconds=Number(r.headers.get('retry-after')||2**attempt);
      if(!Number.isFinite(seconds)||seconds>5)break;
      await r.body?.cancel();
      await wait(Math.max(250,seconds*1000)+Math.floor(Math.random()*240));
    }
    if (!r.ok) throw Error('Mail service returned HTTP '+r.status);
    const idSent=(await r.json()).id;
    if (typeof idSent!=='string'||!idSent) throw Error('Mail service did not confirm acceptance');
    return idSent;
  }
  async function receipt(key) {
    const id=sql('SELECT provider_id FROM mail_receipts WHERE session_key=?').get(key)?.provider_id;
    ensure(!cfg.demo && id,409,'Sign in with a real admin code to check its delivery.');
    if(gmail)return {event:'Gmail API accepted the message. Check the recipient inbox.'};
    let r;
    try{
      await pace();
      r=await (cfg.mailFetch||fetch)('https://api.resend.com/emails/'+encodeURIComponent(id),{
        headers:{Authorization:'Bearer '+cfg.apiKey},signal:AbortSignal.timeout(10000)});
    }catch{ensure(false,502,'Unable to reach Resend. Try again.')}
    ensure(r.ok,502,'Resend could not show delivery status. Check the Emails dashboard if using a sending-only key.');
    const result=await r.json();
    ensure(result.id===id && typeof result.last_event==='string',502,'No delivery status available yet.');
    return {event:result.last_event.slice(0,60)};
  }
  let running=false;
  async function drain() {
    if (running) return;
    running=true;
    try {
      // Gmail has no idempotency key. Leave ambiguous sends for a person to verify.
      if(gmail)sql("UPDATE email_jobs SET status='failed',last_error='Interrupted. Check Gmail Sent before retrying.' WHERE status='sending' AND updated_at<?").run(Date.now()-60000);
      // Recover abandoned sends once per drain. Never reclaim an active sibling's job.
      const cutoff=gmail?0:Date.now()-60000;
      const parallel=cfg.mailWorkers>1&&!cfg.local&&!cfg.demo&&!cfg.transport;
      const available=sql("SELECT 1 FROM email_jobs WHERE status='pending' OR (status='sending' AND updated_at<?) LIMIT 1");
      async function worker(){
        for (;;) {
          // Wait before claiming so cancellations can still remove unsent notices.
          if(parallel){
            if(!available.get(cutoff))return;
            await pace();
          }
          const job=tx(()=>sql(`UPDATE email_jobs SET status='sending', attempts=attempts+1,updated_at=?
            WHERE id=(SELECT id FROM email_jobs WHERE status='pending' OR
            (status='sending' AND updated_at<?) ORDER BY id LIMIT 1) RETURNING *`).get(Date.now(),cutoff));
          if (!job) break;
          let status=cfg.demo?'simulated':'sent', error=null;
          try { await sendMessage(job.recipient,job.subject,job.body,job.dedupe_key,false,parallel); }
          catch (e) {
            status='failed';
            error=/^Mail service /.test(e.message)?e.message:'Mail connection failed or timed out.';
            console.warn('Delivery failed for job',job.id,error);
          }
          sql('UPDATE email_jobs SET status=?,last_error=?,updated_at=?,sent_at=? WHERE id=?').run(status,error,Date.now(),error?null:Date.now(),job.id);
        }
      }
      const results=await Promise.allSettled(Array.from({length:parallel?cfg.mailWorkers:1},worker));
      for(const result of results)if(result.status==='rejected')throw result.reason;
    } catch(e) { console.error('Outbox error', e.message); }
    finally { running=false; }
  }
  return {deliver,drain,receipt};
}

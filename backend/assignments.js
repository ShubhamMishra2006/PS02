import { ensure, token } from './common.js';
export function makeAssignments({sql,tx},cfg,mailer,events,schedule,scores) {
  const byJudge=id=>sql('SELECT * FROM judges WHERE id=?').get(id);
  const current=id=>sql('SELECT id,judge_id FROM assignments WHERE team_id=? ORDER BY id').all(id);
  function board() {
    const judges=sql(`SELECT j.*,count(a.id) AS total FROM judges j LEFT JOIN assignments a
      ON j.id=a.judge_id GROUP BY j.id ORDER BY j.active DESC,j.id`).all();
    const teams=sql(`SELECT id,name,external_team_id,college,domain,problem_id,title FROM profiles
      WHERE registration_verified=1 AND payment_verified=1 ORDER BY id`).all();
    const assignments=sql('SELECT team_id,judge_id FROM assignments ORDER BY id').all();
    return {judges,teams,assignments,rules:cfg.rules};
  }
  function plan(input) {
    const {action,teams}=input;
    ensure(['assign','remove','reassign'].includes(action),400,'Choose an assignment action.');
    ensure(Array.isArray(teams) && teams.length && teams.length<=100 && teams.every(Number.isSafeInteger)
      && new Set(teams).size===teams.length,400,'Select 1 to 100 different teams.');
    function judge(id) {
      const j=Number.isSafeInteger(id) && byJudge(id);
      ensure(j,400,'Select an existing judge.');
      return j;
    }
    const from=action==='assign'?null:judge(input.from);
    const to=action==='remove'?null:judge(input.to);
    if (to) ensure(to.active,409,'This judge is inactive.');
    ensure(!from || !to || from.id!==to.id,409,'Choose a different judge for reassignment.');
    const rows=teams.map(id=>{
      const t=sql('SELECT * FROM profiles WHERE id=?').get(id);
      ensure(t,404,'Team not found.');
      const a=current(id), old=a.find(x=>x.judge_id===from?.id);
      if (from) ensure(old,409,t.name+' is no longer assigned to this judge.');
      if (to) {
        ensure(t.registration_verified && t.payment_verified,409,t.name+' is not eligible.');
        ensure(t.domain===to.domain || cfg.rules[to.domain]?.includes(t.domain),409,t.name+' is outside the selected domain.');
        ensure(!a.some(x=>x.judge_id===to.id),409,t.name+' is already assigned to '+to.name+'.');
      }
      return {bookings:schedule?.impact(id)??[],records:from?scores?.impact(old.id)??[]:[],id:t.id,name:t.name,external:t.external_team_id,domain:t.domain,existing:a,old:old?.id??null};
    });
    return {action,from,to,rows};
  }
  function preview(user,b) {
    return tx(()=>{
      const input={action:b.action,teams:b.teams,to:b.to,from:b.from};
      const snapshot=plan(input), id=token();
      sql('INSERT INTO previews VALUES(?,?,?,?,?)').run(id,user.key,JSON.stringify(input),JSON.stringify(snapshot),Date.now()+300000);
      return {id,...snapshot};
    });
  }
  function commit(user,b) {
    ensure(typeof b.id==='string',400,'Review the selection first.');
    const result=tx(()=>{
      const p=sql('DELETE FROM previews WHERE id=? AND token_hash=? AND expires_at>? RETURNING *').get(b.id,user.key,Date.now());
      ensure(p,409,'This preview expired or was already used. Review again.');
      const snapshot=plan(JSON.parse(p.plan));
      ensure(JSON.stringify(snapshot)===p.snapshot,409,'Assignments changed during review. Refresh and review again.');
      const {from,to,action,rows}=snapshot, batch=token(), now=Date.now();
      for (const row of rows) {
        schedule?.detach(row.id,user.email);
        if (from) sql('DELETE FROM assignments WHERE id=?').run(row.old);
        const added=to?sql('INSERT INTO assignments(judge_id,team_id,assigned_by,assigned_at) VALUES(?,?,?,?)')
          .run(to.id,row.id,user.email,now).lastInsertRowid:null;
        const audit=sql(`INSERT INTO assignment_audit(batch_id,actor_id,action,team_id,old_judge,new_judge,old_assignment,new_assignment,created_at)
          VALUES(?,?,?,?,?,?,?,?,?)`).run(batch,user.email,action,row.id,from?.id??null,to?.id??null,row.old,added,now);
        for (const j of [from,to].filter(Boolean)) {
          const msg=j===from?'You are no longer assigned to ':'You have been assigned to ';
          const text='Hello '+j.name+',\n\n'+msg+row.name+' ('+row.external+').\nCheck your current assignments in the TechFiesta judge portal.\n'+(cfg.origin||'');
          sql(`INSERT INTO email_jobs(audit_id,recipient,subject,body,status,updated_at,dedupe_key)
            VALUES(?,?,?,?,'pending',?,?)`).run(audit.lastInsertRowid,j.email,'TechFiesta | Assignment update',text,now,batch+'-'+row.id+'-'+j.id);
        }
      }
      return {changed:rows.length,ids:[from?.id,to?.id].filter(Boolean)};
    });
    events.notify(result.ids);schedule?.tick();
    void mailer.drain();
    return {changed:result.changed};
  }
  function history(before) {
    const cursor=Number(before)||Number.MAX_SAFE_INTEGER;
    const events=sql(`SELECT a.id,a.actor_id,a.action,a.created_at,t.name AS team,t.external_team_id,
      j.name AS previous,k.name AS next FROM assignment_audit a JOIN teams t ON t.id=a.team_id
      LEFT JOIN judges j ON a.old_judge=j.id LEFT JOIN judges k ON a.new_judge=k.id
      WHERE a.id<? ORDER BY a.id DESC LIMIT 51`).all(cursor);
    const more=events.length>50;
    if (more) events.pop();
    for(const entry of events) entry.jobs=sql('SELECT id,recipient,status,attempts,last_error FROM email_jobs WHERE audit_id=?').all(entry.id);
    return {events,more};
  }
  function retry(b) {
    ensure(Number.isSafeInteger(b.id),400,'Unknown email.');
    const r=sql("UPDATE email_jobs SET status='pending',updated_at=? WHERE status='failed' AND id=?").run(Date.now(),b.id);
    ensure(r.changes,409,'Only failed emails can be retried.');
    void mailer.drain();
    return {ok:true};
  }
  return {board,preview,commit,history,retry};
}

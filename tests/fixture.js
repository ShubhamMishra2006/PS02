// This fixture is only started by load.js on the loopback interface.
import {portal,settings} from '../server.js';
import {join} from 'node:path';
const cfg={...settings(),database:join(process.argv[2],'bench.sqlite')};
const {store,server}=portal(cfg);
const n=Number(process.argv[3]);
store.tx(()=>{
  const slot=store.sql('SELECT * FROM slots WHERE id=1').get();
  const source=store.sql('SELECT * FROM teams WHERE id=1').get();
  for(let i=1;i<=n;i++) {
    const judge=i+100;
    store.sql('INSERT INTO judges VALUES(?,?,?,?,?,?,1)').run(judge,'L'+i,'Load '+i,'load'+i+'@example.test','Test','Healthcare');
    const teamId=1000+i;
    store.sql('INSERT INTO teams VALUES(?,?,?,?,?,?,?,?,?)').run(teamId,'BENCH-'+i,'Private team '+i,'College',source.problem_id,'Demo',null,1,1);
    store.sql("INSERT INTO team_members(team_id,name,role,email) VALUES(?,?,'Team lead',?)").run(teamId,'Team lead '+i,'lead'+i+'@example.test');
    const mt=store.sql("INSERT INTO meetings(team_id,round,slot_id,starts_at,ends_at,buffer,status,sync_status,calendar_id,google_event_id,request_id,revision,operation,attendees) VALUES(?,'Online',?,?,?,0,'Scheduled','Simulated','fixture',?,?,1,'check','[]')").run(teamId,slot.id,slot.start_at,slot.end_at,'sim'+i,'request'+i);
    store.sql('INSERT INTO meeting_judges VALUES(?,?)').run(mt.lastInsertRowid,judge);
    for(const team of [1,2,teamId])store.sql('INSERT INTO assignments(judge_id,team_id,assigned_by,assigned_at) VALUES(?,?,?,?)')
      .run(judge,team,'fixture',Date.now());
  }
});
server.listen({host:'127.0.0.1',port:0,backlog:4096},()=>process.send(server.address().port));
process.on('disconnect',()=>server.close(()=>process.exit(0)));

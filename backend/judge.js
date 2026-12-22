import { ensure } from './common.js';
import { lstatSync,createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join,extname } from 'node:path';
export function makeJudge({sql},cfg) {
  function filePath(key) {
    return /^[a-z0-9][a-z0-9_.-]{0,149}$/i.test(key) ? join(cfg.files,key) : null;
  }
  // Cache only small file bytes. Never cache the session or the assignment decision.
  const recent=new Map(),limit=16*1024*1024;
  let used=0;
  const version=s=>[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join('/');
  const info=path=>path&&lstatSync(path,{bigint:true,throwIfNoEntry:false});
  async function smallFile(path,stat){
    const key=version(stat);
    let item=recent.get(path);
    if(item){recent.delete(path);used-=item.size}
    if(item?.key!==key){
      item={key,size:Number(stat.size),bytes:readFile(path)};
    }
    recent.set(path,item);
    used+=item.size;
    while(used>limit||recent.size>256){
      const first=recent.keys().next().value;
      used-=recent.get(first).size;
      recent.delete(first);
    }
    try{
      const bytes=await item.bytes;
      const current=info(path);
      if(current?.isFile()&&version(current)===key&&bytes.length===item.size)return bytes;
    }catch{/* A withdrawn or replaced attachment must not be served. */}
    if(recent.get(path)===item){recent.delete(path);used-=item.size}
    ensure(false,404,'The submission changed. Refresh the team page.');
  }
  function list(user) {
    const score=cfg.scores?"'Online · ' || coalesce(e.status,'Not started')":"'Pending'";
    const joinScore=cfg.scores?"LEFT JOIN evaluations e ON e.assignment_id=a.id AND e.round='Online'":"";
    return sql(`SELECT t.id,t.external_team_id,t.name,t.college,t.domain,t.title,t.problem_id,
      a.assigned_at,${score} AS evaluation FROM assignments a JOIN profiles t ON t.id=a.team_id
      ${joinScore} WHERE a.judge_id=? ORDER BY a.assigned_at DESC,t.id`).all(user.judge_id);
  }
  function detail(user,id) {
    const t=sql(`SELECT t.* FROM profiles t JOIN assignments a ON t.id=a.team_id
      WHERE a.judge_id=? AND t.id=?`).get(user.judge_id,id);
    ensure(t,404,'This team is unavailable or has been reassigned.');
    t.members=sql('SELECT name,role,email,phone FROM team_members WHERE team_id=? ORDER BY id').all(id);
    t.files=sql('SELECT id,kind,file_key,uploaded_at FROM submissions WHERE team_id=? ORDER BY file_key').all(id)
      .flatMap(f=>{
        const path=filePath(f.file_key), stat=path && lstatSync(path,{throwIfNoEntry:false});
        return stat?.isFile()?[{id:f.id,kind:f.kind,name:f.file_key,size:stat.size,uploaded:f.uploaded_at}]:[];
      });
    return t;
  }
  async function download(user,id,res) {
    // Never use a client-provided filename or a cached list of assignments.
    const f=sql(`SELECT s.kind,s.file_key FROM submissions s JOIN assignments a ON s.team_id=a.team_id
      WHERE a.judge_id=? AND s.id=?`).get(user.judge_id,id);
    const path=f && filePath(f.file_key);
    const stat=info(path);
    ensure(stat?.isFile(),404,'This attachment is unavailable or access has changed.');
    const preview=f.kind==='preview' && extname(path)==='.png';
    const mime=preview?'image/png':extname(path)==='.pptx'?
      'application/vnd.openxmlformats-officedocument.presentationml.presentation':'application/octet-stream';
    const bytes=stat.size<=524288n?await smallFile(path,stat):null;
    if(bytes)ensure(sql('SELECT 1 FROM submissions s JOIN assignments a ON s.team_id=a.team_id WHERE s.id=? AND s.file_key=? AND a.judge_id=?').get(id,f.file_key,user.judge_id),404,'This attachment is unavailable or access has changed.');
    res.writeHead(200,{'Content-Type':mime,'Content-Length':String(stat.size),
      'Content-Disposition':(preview?'inline':'attachment')+'; filename="'+f.file_key+'"'});
    if(bytes)return res.end(bytes);
    const file=createReadStream(path);
    file.on('error',()=>res.destroy());
    res.on('close',()=>file.destroy());
    file.pipe(res);
  }
  return {list,detail,download};
}

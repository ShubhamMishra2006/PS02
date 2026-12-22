// Exercise the exact Windows demo launcher on Windows, or the demo command elsewhere.
import {spawn,spawnSync} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
const reserve=createServer();
reserve.listen(0,'127.0.0.1');
await once(reserve,'listening');
const port=reserve.address().port;
await new Promise(resolve=>reserve.close(resolve));
const win=process.platform==='win32';
const proc=spawn(win?'cmd.exe':process.execPath,win?['/d','/c','START-WINDOWS.bat']:['server.js','--demo'],{
  cwd:fileURLToPath(new URL('../',import.meta.url)),stdio:'inherit',
  env:{...process.env,PORT:String(port),HOST:'127.0.0.1',CI:'true'}});
const url='http://127.0.0.1:'+port;
const ended=once(proc,'exit');
try{
  for(let i=0;i<100;i++){
    assert.equal(proc.exitCode,null,'Launcher stopped early');
    if(await fetch(url+'/api/health').then(r=>r.ok).catch(()=>false))break;
    await wait(150);
  }
  assert.equal((await (await fetch(url+'/api/me')).json()).demo,true);
  for(const path of ['/','/app.js','/checks.js','/style.css','/assets/busts.webp','/assets/event.webp']){
    const r=await fetch(url+path);assert.equal(r.status,200);if(path==='/'){
      assert((await r.text()).includes('name="application-version" content="5.0.0"'));
    }else if(path==='/app.js'){
      const js=await r.text();
      for(const part of ['renderSphere','loginPanel','loginFields','function startMotion()'])assert(js.includes(part));
    }else if(path==='/style.css'){
      assert((await r.text()).includes('@keyframes rimTwinkle'));
    }else await r.arrayBuffer();
  }
  const post=(path,data)=>fetch(url+'/api/'+path,{method:'POST',headers:{origin:url,'Content-Type':'application/json','X-Portal':'1'},body:JSON.stringify(data)});
  const c=await (await post('auth/request',{email:'admin@techfiesta.test',role:'admin'})).json();
  assert.match(c.code,/^\d{6}$/);
  const r=await post('auth/verify',c);
  assert.equal(r.status,200);assert.match(r.headers.get('set-cookie'),/HttpOnly/);
  const headers={cookie:r.headers.get('set-cookie').split(';')[0]};
  assert.equal((await (await fetch(url+'/api/me',{headers})).json()).user.name,'PRO MAN');
  assert((await (await fetch(url+'/',{headers})).text()).includes('workspace.js'));
  assert((await (await fetch(url+'/api/schedule/overview',{headers})).json()).window);
  console.log('TechFiesta v5.0.0 | Animated sign-in assets, launcher, health and admin sign-in passed on '+process.platform);
} finally {
  if(proc.exitCode===null){
    if(win)spawnSync('taskkill.exe',['/pid',String(proc.pid),'/T','/F']);
    else proc.kill();
  }
  await ended;
}

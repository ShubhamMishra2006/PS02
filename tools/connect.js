// Local-only organizer bootstrap. A new secret route and OAuth state live for one authorization.
import {createServer} from 'node:http';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {loadSettings} from '../backend/config.js';
import {openDB} from '../backend/db.js';
import {calendarClient} from '../backend/calendar.js';
import {token} from '../backend/common.js';

export function createConnector(cfg,store){
  if(!cfg.local||cfg.demo||cfg.host!=='127.0.0.1'||!cfg.googleId||!cfg.googleSecret)
    throw Error('Use the local trial settings and a Web application OAuth client.');
  const google=calendarClient(store,cfg),user={key:token()};
  const start='/start/'+token(),callback='/api/schedule/callback';
  let sent=false,finished=false,checking=false;
  const server=createServer(async(req,res)=>{
    const stop=(code,body)=>{res.writeHead(code,{'Content-Type':'text/plain; charset=utf-8'});res.end(body)};
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'");
    if(req.method!=='GET'||'http://'+req.headers.host!==cfg.origin)return stop(403,'Local test only.');
    if(req.url===start&&!sent){
      sent=true;
      res.writeHead(302,{Location:google.start(user).url});res.end();return;
    }
    if(req.url===callback+'?done'&&finished){
      stop(200,'PS02 organizer connected. Close this tab and return to VS Code. Run npm.cmd run trial or npm.cmd run live.');
      server.close();return;
    }
    if(req.url.startsWith(callback+'?')&&sent&&!checking&&!finished){
      checking=true;
      try{
        await google.finish(user,new URL(req.url,cfg.origin).searchParams);
        finished=true;
        res.writeHead(303,{Location:callback+'?done'});res.end();
        console.log('Organizer authorization saved. Close this tab and return to VS Code.');
        setTimeout(()=>server.close(),5000).unref();
      }catch(e){
        checking=false;
        if(e.status===403&&/invalid authorization/.test(e.message))return stop(403,'Invalid or expired state.');
        const message=e.status?e.message:'Google could not be reached. Check your connection.';
        console.error(message);
        stop(400,message+' Run npm.cmd run connect again.');server.close();
      }
      return;
    }
    stop(404,'Open the one-time local link printed by the VS Code terminal.');
  });
  return {server,start,ok:()=>finished};
}
async function main(){
  const cfg=loadSettings('local'),store=openDB(cfg.database);
  try{
    const {server,start,ok}=createConnector(cfg,store);
    server.listen(cfg.port,cfg.host);
    await once(server,'listening');
    const timer=setTimeout(()=>server.close(),600000);
    console.log('Open this private one-time link in the browser on this laptop. Do not share the link.');
    console.log(cfg.origin+start);
    console.log('Choose the test organizer account and grant the requested permissions. The link expires in 10 minutes.');
    try{await once(server,'close')}finally{clearTimeout(timer)}
    if(!ok())throw Error('Authorization did not finish. Run npm.cmd run connect to try again.');
  }finally{store.db.close()}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
    main().catch(e=>{console.error(e.code==='EADDRINUSE'?'Stop the portal with Ctrl+C before connecting.':e.message);process.exitCode=1});

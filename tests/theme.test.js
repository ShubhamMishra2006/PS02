import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {product} from '../product.js';
import {setup,teamLogin} from './helper.js';

const read=p=>readFileSync(new URL('../frontend/'+p,import.meta.url),'utf8');
const code=read('workspace.js');
const header=code.slice(code.indexOf('const symbols='),code.indexOf('function workspaceStars'));
const tracks=[['judge01','Healthcare','α'],['judge04','FinTech','β'],['judge03','Agriculture','γ'],['judge05','EdTech','δ']];
function draw(user){
 const el={};
 const ctx=vm.createContext({me:{user,demo:true,product},document:{body:{dataset:{}}},icon:()=>'',initials:()=>'PM',esc:s=>s,$:q=>q==='header'?el:{}});
 vm.runInContext(header+'\nchrome()',ctx);
 return {html:el.innerHTML,view:ctx.document.body.dataset.view};
}
test('Four animated domain headers use approved symbols, a statue and correct judge identity',async t=>{
  const {call,login}=await setup(t);
  for(const [id,name,letter] of tracks){
    const cookie=await login(id),user=(await call('me',null,cookie)).data.user;
    assert.equal(user.domain,name);
    const {html,view}=draw(user);
    assert.equal(view,name.toLowerCase());
    assert(html.includes('<strong>'+name+'</strong>')&&html.includes('>'+letter+'</span>'));
    assert(html.includes('class="marble"')&&!html.includes('trackPennant'));
    assert.equal((html.match(/class="trackHero"/g)||[]).length,1);
    const teams=(await call('judge/teams',null,cookie)).data;
    assert(teams.length>0&&teams.every(team=>team.domain===name));
    assert(read('app.js').includes(id+'@techfiesta.test'));
  }
});
test('Team gets its own track, organizer and unknown domains have the event header, logout clears session',async t=>{
 const {call,login}=await setup(t);
 const cookie=await teamLogin(call),team=(await call('me',null,cookie)).data.user;
 assert.equal(team.role,'team');assert.equal(draw(team).view,'healthcare');
 const admin=(await call('me',null,await login('admin'))).data.user;
 for(const user of [admin,{role:'judge',domain:'else'}])assert(!draw(user).html.includes('trackHero'));
 await call('logout',{},cookie);
 assert.equal((await call('me',null,cookie)).data.user,null);
});
test('Approved assets are local and the page is selected by the server session',async t=>{
 const {call,login}=await setup(t);
 for(const asset of ['event.webp','busts.webp','shrine.svg']){
  const r=await call('../assets/'+asset,null,'',200);
  assert(r.headers.get('content-type').startsWith('image/'));assert(r.data.length>512);
 }
 assert(read('style.css').includes('@keyframes rimTwinkle'));
 for(const path of ['../','../index.html','../workspace.html']){
   const body=(await call(path,null,'')).data.toString();
   assert(body.includes('loginPanel')&&!body.includes('id="motion"'));
 }
 assert((await call('../',null,await login())).data.toString().includes('/workspace.js'));
});
test('Demo domains and accessible EdTech example files match the four event tracks',async t=>{
  const {call,login,sql}=await setup(t);
  const names=tracks.map(t=>t[1]).sort();
  for(const source of ['judges','problems'])assert.deepEqual(sql('SELECT DISTINCT domain FROM '+source+' ORDER BY domain').all().map(r=>r.domain),names);
  const cookie=await login('judge05');
  const profile=(await call('judge/teams/11',null,cookie)).data;
  assert.equal(profile.problem_id,'ED-03');
  assert.equal(profile.domain,'EdTech');
  const file=profile.files.find(f=>f.kind==='file');
  const notes=(await call('judge/files/'+file.id,null,cookie)).data;
  assert.match(notes.toString(),/Accessible lessons/);
  await call('judge/files/'+file.id,null,await login('judge03'),404);
});

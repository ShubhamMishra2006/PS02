// Demonstrate the real HTTP API against a disposable local database.
import {setup,teamLogin,pause} from '../tests/helper.js';
import {product} from '../product.js';
import assert from 'node:assert/strict';
let end;
const {call,login}=await setup({after:fn=>end=fn});
const steps=[];
async function capture(cookie,title,hint,page,paths){
  const data={};
  for(const p of ['me',...paths])data[p]=(await call(p,null,cookie)).data;
  steps.push({title,hint,page,data});
  console.log(steps.length+'. '+title+' — '+hint);
  return data;
}
try{
  const a=await login('admin'),j=await login('judge01');
  // Four independent sessions capture the actual home screen of each judge.
  const page='calendar',requests=['schedule/overview'];
  for(const [id,label] of [['01','α Healthcare'],['04','β FinTech'],['03','γ Agriculture'],['05','δ EdTech']]){
    const session=id==='01'?j:await login('judge'+id);
    const snapshot=await capture(session,label,'Choose a track to preview the judge workspace.',page,requests);
    assert.equal(snapshot.me.user.domain,label.slice(2));
  }
  await capture('','Choose a role','Use a registered email and a single-use verification code. The local demo shows the code on screen.','login',[]);
  if(product.schedule){
    const team=await teamLogin(call);
    await capture(team,'Rank time slots','The Team 01 leader chooses preferred times. The list is private and can be revised once per approval before the deadline.','availability',['schedule/overview']);
    const approval=(await call('schedule/request-update',{window:1},team)).data.id;
    await call('schedule/decide',{id:approval,state:'Approved'},a);
    await call('schedule/respond',{window:1,approval,slots:[{id:1,preferred:false},{id:2,preferred:false}],notes:'Ready to present.'},team);
    await call('schedule/invite',{window:1,action:'remind'},a);
    await capture(a,'Collect availability','The organizer can check who responded and remind only those still missing.','availability',['schedule/overview']);
    const p=await capture(a,'Review a proposal','Review suggestions for teams and their judges. Team 03 needs manual confirmation. A conflicting batch is rejected in full.','plan',['schedule/overview','schedule/plan?window=1&edit=0']);
    const choices=p['schedule/plan?window=1&edit=0'].filter(t=>t.suggested);
    await call('schedule/book',{window:1,confirm:true,rows:choices.map(t=>({team:t.id,slot:t.suggested,stamp:t.stamp}))},a);
    await pause(30);
    const cal=await capture(j,'See scheduled calls','PRO MAN can open the meeting details. Calendar and emails are simulated in this tour.','calendar',['schedule/overview']);
    const mt=cal['schedule/overview'].meetings.find(m=>m.team_id===1);
    assert(mt);await call('schedule/change',{action:'Completed',id:mt.id,revision:mt.revision},j);
  }
  console.log('Verified '+product.title+'. Demo database will be removed.');
}finally{await end()}

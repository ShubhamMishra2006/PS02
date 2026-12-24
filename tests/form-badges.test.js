import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,teamLogin} from './helper.js';
async function environment(t){
  const {call,login,sql}=await setup(t);
  const admin=await login('admin'),judge=await login('judge01'),leader=await teamLogin(call),member=await teamLogin(call,1,2);
  const send=async (operation,data,user=admin,status=200)=>(await call('schedule/'+operation,data,user,status)).data;
  const day=n=>new Date(Date.now()+86400000*n).toISOString().slice(0,10);
  const create=async deadline=>(await send('window',{name:'Review',round:'Online',first:day(10),last:day(10),
    start:'10:00',end:'11:00',deadline:day(deadline)+'T10:00'})).id;
  const notify=(window,action='invite')=>send('invite',{window,action});
  const ids=user=>send('pending-forms',null,user);
  const submit=(window,user,status=200)=>send('respond',{window,notes:'Private note',slots:[{
    id:sql('SELECT id FROM slots WHERE window_id=? LIMIT 1').get(window).id,preferred:false}]},user,status);
  return {admin,judge,leader,member,send,create,notify,ids,submit,sql,call,login};
}
test('Pending forms follow sending, deduplicate reminders and clear on response or expiry',async t=>{
  const {judge,leader,member,send,create,notify,ids,submit,sql}=await environment(t);
  const early=await create(3),late=await create(7);
  for(const u of [judge,leader,member])assert.deepEqual(await ids(u),[]);
  await notify(late);
  assert.deepEqual(await ids(judge),[late]);
  await notify(early);
  await notify(late,'remind');
  await notify(late);
  for(const u of [judge,leader,member]){
    assert.deepEqual(await ids(u),[early,late]);
    assert.deepEqual((await send('overview',null,u)).pendingForms,[early,late]);
  }
  await submit(early,member,403);
  assert.deepEqual(await ids(member),[early,late]);
  await submit(early,leader);
  assert.deepEqual(await ids(leader),[late]);
  assert.deepEqual(await ids(member),[late]);
  const v=await send('overview?window='+early,null,member);
  assert(!v.mine&&!JSON.stringify(v).includes('Private note'));
  assert.deepEqual(await ids(judge),[early,late]);
  await send('respond',{window:early,slots:[],notes:'Not available'},judge);
  assert.deepEqual(await ids(judge),[late]);
  await send('request-update',{window:early},judge);
  assert.deepEqual(await ids(judge),[late]);
  sql('UPDATE schedule_windows SET deadline=0 WHERE id=?').run(late);
  for(const u of [judge,leader,member])assert.deepEqual(await ids(u),[]);
});
test('Badges require a session and are limited to the invited judge or the invited team',async t=>{
  const {admin,judge,leader,member,send,create,notify,ids,login,sql,call}=await environment(t);
  const w=await create(4);
  await send('pending-forms',null,'',401);
  await send('pending-forms',null,admin,403);
  await notify(w);
  sql("DELETE FROM email_jobs WHERE category='invite' AND recipient IN ('judge01@techfiesta.test','tf27-001.member1@example.test')").run();
  for(const u of [judge,leader,member]){
    assert.deepEqual(await ids(u),[]);
    assert.deepEqual(await send('pending-forms?id=2&kind=judge&window='+w,null,u),[]);
  }
  assert.deepEqual(await ids(await login('judge02')),[w]);
  assert.deepEqual(await ids(await teamLogin(call,2,2)),[w]);
});
test('A reminder can deliver the form, but sending to an existing respondent never adds a badge',async t=>{
  const {judge,leader,create,notify,ids,submit}=await environment(t);
  const w=await create(5);
  await submit(w,judge);
  await notify(w,'remind');
  assert.deepEqual(await ids(judge),[]);
  assert.deepEqual(await ids(leader),[w]);
  await notify(w);
  assert.deepEqual(await ids(judge),[]);
  assert.deepEqual(await ids(leader),[w]);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {setTimeout as delay} from 'node:timers/promises';
import {product} from '../product.js';
import {setup} from './helper.js';

// Run the shipped sign-in renderer and event handlers with the real disposable HTTP API.
// The DOM below contains only the controls needed by this form. It never uses live email.
const read=name=>readFileSync(new URL('../frontend/'+name,import.meta.url),'utf8');
const source=read('app.js');
const login=source.slice(source.indexOf('let loginRevision='),source.indexOf('async function route()'));
const esc=read('ui.js').split('export const esc=')[1].split('\n')[0];
const fields=(mode='demo',role='judge',challenge=null,email='')=>{
  const state={me:{product,demo:mode==='demo',local:mode==='trial'},challenge,role,email,icon:()=>''};
  return vm.runInNewContext('const esc='+esc+'\n'+login+'\nloginFields()',state);
};
test('The approved temple login keeps the animation and omits pause and preview switches',()=>{
  const markup=read('index.html');
  for(const key of ['class="roof"','class="columns"','id="loginPanel"','class="wheel"','class="stars"','class="sphere"'])assert(markup.includes(key),key);
  for(const key of ['id="motion"','>Pause','data-ps=','class="tracks"'])assert(!markup.includes(key),key);
  const css=read('login.css');
  for(const marker of ['circuit 216s','@keyframes circuit','.email:focus-within','@container','.paused .wheel'])assert(css.includes(marker),marker);
  assert(source.includes('prefers-reduced-motion')&&source.includes('cancelAnimationFrame')&&source.includes('renderSphere('));
  assert(!source.includes("$('#motion"));
  assert(markup.includes('name="application-version" content="5.0.0"'));
});
test('Registered email, role controls and live sign-in with no demo prompts',()=>{
  const roles=product.schedule?['judge','team','admin']:['judge','admin'];
  for(const role of roles){
    const initial=fields('demo',role);
    assert(initial.includes(product.title));
    assert.deepEqual([...initial.matchAll(/data-role="(\w+)"/g)].map(a=>a[1]),roles);
    assert(initial.includes('data-role="'+role+'" aria-pressed="true"'));
    assert(initial.includes('Use demo email')&&initial.includes('type="email"'));
    for(const mode of ['trial','production']){
      const first=fields(mode,role);
      const second=fields(mode,role,{code:'never-in-live'},'sample<inbox>@example.test');
      assert(!first.includes('Use demo email')&&!second.includes('Use code')&&!second.includes('never-in-live'));
      assert(second.includes('&lt;inbox&gt;')&&!second.includes('<inbox>'));
      assert(second.includes('Verify and sign in')&&second.includes('one-time-code')&&second.includes('pattern="[0-9]{6}"'));
      assert(second.includes('Resend code')&&second.includes('Change email'));
    }
  }
});
async function formHarness(t){
  const {call,sql}=await setup(t);
  const state={nodes:{},requests:[],cookie:'',reloads:0};
  const control=(values={})=>({disabled:false,value:'',innerHTML:'',textContent:'',focus(){},select(){},setAttribute(){},...values});
  const panel=control(),help=control(),motion=control();
  const main={
    querySelector:q=>state.nodes[q],
    querySelectorAll:q=>q==='[data-role]'?state.roles:Object.values(state.nodes).filter(x=>x!==panel),
    set innerHTML(v){assert(v.includes('id="loginPanel"'));state.nodes['#loginPanel']=panel}
  };
  Object.defineProperty(panel,'innerHTML',{set(html){
    state.html=html;
    state.nodes={'#loginPanel':panel,'#help':help,'#motion':motion,'button[type=submit]':control()};
    for(const m of html.matchAll(/id="(\w+)"/g))state.nodes['#'+m[1]]=control();
    state.roles=[...html.matchAll(/data-role="(\w+)"/g)].map(m=>control({dataset:{role:m[1]}}));
    for(const r of state.roles)state.nodes['[data-role="'+r.dataset.role+'"]']=r;
  }});
  state.nodes['#loginPanel']=panel;
  const env={main,document:{},location:{reload(){state.reloads++}},icon:()=>'',role:'judge',challenge:null,email:'',interval:0,
    me:(await call('me')).data,$:q=>state.nodes[q],setInterval:fn=>{state.tick=fn;return 1},clearInterval:()=>{},
    api:async(path,body)=>{
      state.requests.push(path);
      const r=await call(path,body,state.cookie,0);
      if(r.status!==200)throw Error(r.data.error);
      if(r.cookie)state.cookie=r.cookie;
      return r.data;
    }
  };
  vm.runInNewContext('const esc='+esc+'\n'+login+'\nstartMotion=()=>()=>{};login();',env);
  async function until(fn){
    for(let i=0;i<300;i++){if(fn())return;await delay(10)}
    assert.fail('Sign-in action did not finish.');
  }
  const submit=()=>state.nodes['#loginForm'].onsubmit({preventDefault(){}});
  const request=async()=>{
    state.nodes['#fill'].onclick();
    submit();submit();
    await until(()=>!!state.nodes['#code']);
    assert.equal(state.requests.length,1);
    assert(state.nodes['#resend'].disabled);
    assert(state.html.includes('Use code'));
  };
  return {state,call,sql,submit,request,until,env};
}
for(const role of (product.schedule?['judge','team','admin']:['judge','admin'])){
  test('Rendered '+role+' controls request and verify a single code and load the correct session',async t=>{
    const {state,call,request,submit,until}=await formHarness(t);
    state.roles.find(el=>el.dataset.role===role).onclick();
    await request();
    state.nodes['#fill'].onclick();
    submit();submit();
    await until(()=>state.reloads===1);
    assert.deepEqual(state.requests,['auth/request','auth/verify']);
    const user=(await call('me',null,state.cookie)).data.user;
    assert.equal(user.role,role);
    await call('logout',{},state.cookie);
    assert.equal((await call('me',null,state.cookie)).data.user,null);
  });
}
test('Incorrect code shows feedback, re-enables controls and allows correction or change of email',async t=>{
  const {state,submit,request,until,env}=await formHarness(t);
  await request();
  state.nodes['#code'].value=env.challenge.code==='000000'?'000001':'000000';
  submit();
  await until(()=>state.nodes['#loginError'].textContent.length>0);
  assert.match(state.nodes['#loginError'].textContent,/Invalid/);
  assert(!state.nodes['button[type=submit]'].disabled&&!state.nodes['#code'].disabled);
  assert.equal(state.reloads,0);
  assert(state.nodes['#resend'].disabled);
  state.nodes['#change'].onclick();
  assert(state.nodes['#email']&&!state.nodes['#code']);
  assert(state.html.includes('judge01@techfiesta.test'));
});
test('Resend waits for the cooldown, invalidates the previous code and signs in with the replacement',async t=>{
  const {state,call,sql,request,submit,until,env}=await formHarness(t);
  await request();
  const previous=env.challenge;
  sql('UPDATE otp_sessions SET created_at=created_at-10000').run();
  previous.until=Date.now()-100;
  state.tick();assert(!state.nodes['#resend'].disabled);
  await state.nodes['#resend'].onclick();
  assert.notEqual(env.challenge.id,previous.id);
  await call('auth/verify',{id:previous.id,code:previous.code},'',401);
  state.nodes['#fill'].onclick();submit();
  await until(()=>state.reloads===1);
  assert.equal((await call('me',null,state.cookie)).data.user.role,'judge');
});

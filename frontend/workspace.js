import {$,main,modal,icon,esc,initials,dialog,api,busy,toast,blank} from './ui.js';
import {dashboard,team} from './judge.js';


let stream;
function changes(){
  if(stream || !window.EventSource)return;
  stream=new EventSource('/api/judge/events');
  let connected=false;
  stream.onopen=()=>{if(connected)route();connected=true};
  stream.onmessage=e=>{
    if(e.data==='expired'){stream.close();location.replace('/');return}
    toast('Your assignments changed. Updating teams.');route();
  };
}
let me,version=0;
const symbols={
  healthcare:['Healthcare','α','Asclepius'],fintech:['FinTech','β','Plutus'],
  agriculture:['Agriculture','γ','Demeter'],edtech:['EdTech','δ','Apollo']
};
function headingArt(name,letter,guardian,group){
  const dots=Array.from({length:36},(_,i)=>`<path transform="rotate(${10*i} 200 200)" d="M200 14v${i%3?4:9}"/>`).join('');
  return `<section class="trackHero" aria-label="${name} ${group}">
   <div class="wrap trackFrame">
    <div class="trackName">
      <span class="greek" aria-hidden="true">${letter}</span>
      <div><small>${group}</small><strong>${name}</strong></div>
    </div>
    <svg class="chart" viewBox="0 0 400 400" fill="none" aria-hidden="true">
     <g stroke="#dbbb78" stroke-width=".75">
       <circle cx="200" cy="200" r="193" opacity=".58"/>
       <circle cx="200" cy="200" r="189" opacity=".31"/>
       <circle cx="200" cy="200" r="173" opacity=".52"/>
       <circle cx="200" cy="200" r="156" opacity=".62" stroke-dasharray="1 6" stroke-width="1.4"/>
       <circle cx="200" cy="200" r="146" opacity=".52"/>
       <g opacity=".72">${dots}</g>
       <path opacity=".33" d="M200 39 339 280H61ZM200 361 61 120H339ZM85 85H315V315H85Z M39 200 200 39 361 200 200 361Z"/>
       <g fill="#ffdf98"><circle cx="61" cy="120" r="3"/><circle cx="339" cy="120" r="3"/><circle cx="61" cy="280" r="3"/><circle cx="339" cy="280" r="3"/></g>
     </g>
    </svg>
    <svg viewBox="0 0 650 210" aria-hidden="true" class="astroLine">
     <g fill="none" stroke="#e5c484" opacity=".3" stroke-width=".85"><path d="m7 93 58 27 58-57 63 37 45-16 32 42 42-14M506 48l45 39 47-16 46 68"/></g>
     <g fill="#f4cf81"><circle cx="7" cy="93" r="1.4"/><circle cx="65" cy="120" r="2"/><circle cx="123" cy="63" r="2.25"/><circle cx="186" cy="100" r="1.5"/><circle cx="231" cy="84" r="2"/><circle cx="263" cy="126" r="1.5"/><circle cx="305" cy="112" r="1.6"/><circle cx="551" cy="87" r="1.8"/><circle cx="598" cy="71" r="1.5"/><circle cx="644" cy="139" r="2"/></g>
     <path fill="#ffe3a6" d="m123 52 1.3 9.5L132 63l-7.7 1.4L123 74l-1.4-9.6L114 63l7.6-1.5zM598 63l1 7 6 1-6 1-1 8-1-8-6-1 6-1z"/>
    </svg>
    <div class="marble" role="img" aria-label="Marble bust of ${guardian}"></div>
   </div>
   <div class="rule" aria-hidden="true"><i></i></div>
  </section>`;
}
function chrome(path=""){
  const u=me.user,p=me.product;
  const admin=u.role==='admin',judge=u.role==='judge';
  const key=(u.domain||'').toLowerCase().trim().replace(/[\s_-]+/g,'');
  const track=!admin&&Object.hasOwn(symbols,key)?symbols[key]:null;
  document.body.dataset.view=track?key:'event';
  const items=[];
  if(p.assignments)items.push(admin?['assignments','Assignments','Users']:['teams','My teams','LayoutGrid']);
  if(p.schedule){
    items.push(['calendar','Calendar','Clock3'],['availability',admin?'Responses':judge?'Slot booking':'Preferred slot','ClipboardList']);
    if(admin)items.push(['plan','Schedule','ListChecks'],['notifications','Mail & activity','Mail']);
  }
  if(p.scores){
    items.push(['scores',admin?'Progress':'Evaluations','Gavel']);
    if(admin)items.push(['rubrics','Rubrics','BookOpen']);
  }
  if(admin&&!me.demo)items.push(['checks','Live checks','ShieldCheck']);
  if(admin&&p.schedule)items.push(['requests','Slot update requests','RefreshCw']);
  let active=path.split('/')[0]||items[0][0];
  active=({team:items[0][0],score:'scores',archive:'scores',history:'assignments'})[active]||active;
  const badge=id=>id==='requests'?'<span id="requestBadge" aria-live="polite" hidden></span>':
    id==='availability'&&!admin?'<span class="formBadge" role="status" hidden></span>':'';
  const section=admin?'Administrator':judge?'Judge · '+esc(u.domain):'Team · '+esc(u.position);
  $('header').innerHTML=`<div class="headRow"><div class="wrap top ${admin?'many':''}">
    <a class="brand" href="#${items[0][0]}" aria-label="TechFiesta ’27 home"><span class="crest" aria-hidden="true"></span><span class="wordmark" aria-hidden="true"></span></a>
    <nav class="appnav" aria-label="Workspace">${items.map(([id,label,key])=>`<a href="#${id}" class="row ${id===active?'current':''}" ${id===active?'aria-current="page"':''}>${icon(key,16)}${label}${badge(id)}</a>`).join('')}</nav>
    <div class="row account"><span class="avatar">${initials(u.name)}</span><div><b>${esc(u.name)}</b><small>${section}</small></div>
    <button class="outline" type="button" id="logout" aria-label="Sign out" title="Sign out">${icon('LogOut',17)}<span>Sign out</span></button></div>
    </div></div>
    ${track?headingArt(...track,judge?'Judging track':'Team track'):''}`;
  $('footer').innerHTML=`<div class="wrap row between"><span>© 2027 TechFiesta</span><span class="row">${icon('ShieldCheck',15)}${esc(p.title)}</span></div>`;
  $('#logout').onclick=e=>busy(e.currentTarget,async()=>{await api('logout',{});location.replace('/')});
}
function workspaceStars(sky){
  const stage=sky,stars=sky.getContext('2d');
  const {PI,sin,cos,sqrt,max,min,abs}=Math,turn=2*PI;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let clock=0,prev=0,frame;
  
const starField=[];
let lastTwinkle=-Infinity;
function paintStars(){
  const W=stage.clientWidth,H=stage.clientHeight,dpr=min(devicePixelRatio||1,2,sqrt(4000000/(W*H)));
  sky.width=W*dpr;sky.height=H*dpr;stars.setTransform(dpr,0,0,dpr,0,0);
  starField.length=0;
  let seed=19427;
  const random=()=>((seed=(seed*16807)%2147483647)/2147483647);
  for(let j=0;j<W*H/3390;j++){
    const x=random()*W,y=random()*H,r=.23+random()**4*1.23;
    const color=random()<.23?'#ffde99':'#e2e9ff';
    const intensity=(.25+.59*random())*(y<H*.64?1:.45);
    starField.push({x,y,r,color,intensity,phase:turn*((j*.618034)%1),speed:turn/(3.1+3.8*((j*.414214)%1))});
  }
  twinkle(clock);
}
// Keep the sky stationary. Each star brightens at its own pace.
function twinkle(now){
  lastTwinkle=now;
  const t=now/1000;
  stars.clearRect(0,0,sky.width,sky.height);
  for(const {x,y,r,color,intensity,phase,speed} of starField){
    const glow=.5+.5*sin(t*speed+phase);
    const strength=min(1,intensity*(.33+1.26*glow));
    const radius=r*(.84+.34*glow);
    stars.fillStyle=color;
    stars.globalAlpha=strength;
    stars.beginPath();stars.arc(x,y,radius,0,turn);stars.fill();
    if(r<.94)continue;
    stars.globalAlpha=strength*.18;
    stars.beginPath();stars.arc(x,y,radius*3,0,turn);stars.fill();
    if(r<1.19)continue;
    const ray=glow**5;
    const length=radius*(1.3+3.2*ray);
    stars.globalAlpha=strength*ray*.75;
    stars.beginPath();
    stars.moveTo(x,y-length);stars.lineTo(x+.65,y-.65);
    stars.lineTo(x+length*.74,y);stars.lineTo(x+.65,y+.65);
    stars.lineTo(x,y+length);stars.lineTo(x-.65,y+.65);
    stars.lineTo(x-length*.74,y);stars.lineTo(x-.65,y-.65);
    stars.closePath();stars.fill();
  }
  stars.globalAlpha=1;
}

  const animate=now=>{
    if(reduced.matches||document.hidden)return;
    clock+=min(140,now-prev);prev=now;
    if(clock-lastTwinkle>=60)twinkle(clock);
    frame=requestAnimationFrame(animate);
  };
  const sync=()=>{
    cancelAnimationFrame(frame);
    if(!reduced.matches&&!document.hidden){prev=performance.now();frame=requestAnimationFrame(animate)}
  };
  document.addEventListener('visibilitychange',sync);
  new ResizeObserver(paintStars).observe(stage);
  paintStars();sync();
  reduced.addEventListener('change',sync);
}

try{workspaceStars($('#night'))}catch{}

// Refresh the small list without replacing the page or interrupting an open draft.
let stopForms;
function watchForms(initial,active){
  const badges=document.querySelectorAll('.formBadge');
  const label=me.user.role==='team'?' for your team':'';
  function show(ids){
    const total=ids.length, title=total+' unanswered preference form'+(total===1?'':'s')+label;
    for(const el of badges){
      el.hidden=!total;
      const count=total?String(total):'';
      if(el.textContent!==count)el.textContent=count;
      el.setAttribute('aria-label',title);
      const link=el.closest('a');
      link.title=total?title:'';
      link.href=total?'#availability/'+ids[0]:'#availability';
    }
    const picker=$('#window');
    if(picker){
      const pending=new Set(ids);
      for(const opt of picker.options){
        const name=opt.dataset.name??=opt.text;
        const text=name+(pending.has(+opt.value)?' · Unanswered':'');
        if(opt.text!==text)opt.text=text;
      }
    }
  }
  let timer,checking=false;
  function later(){
    if(active()&&!document.hidden)timer=setTimeout(check,12000+Math.random()*4000);
  }
  async function check(){
    clearTimeout(timer);
    if(!active()||document.hidden||checking)return;
    checking=true;
    try{
      const ids=await api('schedule/pending-forms');
      if(active())show(ids);
    }catch{/* Keep the previous count during a network interruption. */}
    finally{checking=false;later()}
  }
  document.addEventListener('visibilitychange',check);
  stopForms=()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',check)};
  if(initial){show(initial);later()}else check();
}
async function route(){
 stopForms?.();stopForms=null;
 const id=++version,active=()=>id===version;
 if(modal.open)modal.close();
 try{
  me=await api('me');
  if(!active())return;
  if(!me.user)return location.replace('/');
  if(me.user.role==='judge')changes();
  const current=location.hash.slice(1)||'calendar',page=current.split('/')[0];
  const admin=me.user.role==='admin';
  chrome(current);
  if(admin&&me.product.schedule){
    const badge=$('#requestBadge');
    let last;
    const count=async()=>{
      if(!active())return;
      if(!document.hidden)try{
        const r=await api('schedule/request-count');
        if(!active())return;
        const n=r.judge+r.team;
        badge.hidden=!n;badge.textContent=String(n);
        badge.title=r.judge+' judge requests · '+r.team+' team requests';
        if(page==='requests'&&last!==undefined&&last!==n){
          if(!modal.open&&!main.contains(document.activeElement))return route();
          toast('Requests changed. Refresh to see the latest list.');
        }
        last=n;
      }catch{}
      if(active())setTimeout(count,8000);
    };
    count();
    const tab=$('nav .current');
    if(tab)tab.parentElement.scrollLeft=Math.max(0,tab.offsetLeft-tab.parentElement.offsetLeft-16);
  }
  let pendingForms;
  main.className='wrap workspace';
  if(admin&&!me.demo&&current==='checks'){
    const {checks}=await import('./checks.js');
    if(active())await checks(me,active);
  }else if(['calendar','availability'].includes(page)||(admin&&['plan','notifications','requests'].includes(page))){
    const {schedulePage}=await import('./schedule.js');
    if(active())pendingForms=await schedulePage(me,current,active,route);
  }else if(me.user.role==='judge'&&/^team\/[0-9]+$/.test(current))await team(+current.slice(5),active,me.product);
  else location.replace('/#calendar');
  if(active()&&!admin&&me.product.schedule)watchForms(pendingForms,active);
  if(active())window.scrollTo(0,0);
 }catch(e){
  if(active())main.innerHTML=blank('Unable to open this page',e.message,'CircleAlert')+'<a class="outline" href="/">Return to calendar</a>';
 }
}
window.addEventListener('hashchange',route);
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
window.addEventListener('unhandledrejection',e=>toast(e.reason?.message||'Please try again.'));
route();

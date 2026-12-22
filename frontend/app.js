import {$,main,modal,icon,esc,initials,dialog,api,busy,toast,blank} from './ui.js';
let me,role='judge',challenge,email='',interval;
function help(){
 $('#help').onclick=()=>dialog('Sign-in help',`<p>Choose your role and enter the email registered with the event. The newest code works once and expires in five minutes.</p>
    ${me.demo?`<h3>Demo accounts</h3><p>Choose an account to fill the sign-in form. The code will appear on the next screen.</p>
    ${[['judge01@techfiesta.test','α Healthcare · 3 teams'],['judge04@techfiesta.test','β FinTech · 1 team'],['judge03@techfiesta.test','γ Agriculture · 1 team'],['judge05@techfiesta.test','δ EdTech · 1 team'],['judge02@techfiesta.test','Healthcare · 2 teams'],['judge10@techfiesta.test','EdTech · Empty dashboard'],...(me.product.schedule?[['tf27-001.member1@example.test','Team · Team 01']]:[]),[me.exampleAdmin,'Admin']].map(([mail,desc])=>`<button class="choice" data-mail="${esc(mail)}"><b>${desc}</b><small>${esc(mail)}</small></button>`).join('')}`
    :'<p>Check spam, then use Resend code. If your account is inactive or you cannot access the registered email, contact your TechFiesta coordinator.</p>'}`);
}
modal.addEventListener('click',e=>{
  const el=e.target.closest('[data-mail]');
  if(!el)return;
  email=el.dataset.mail; role=email===me.exampleAdmin?'admin':email.endsWith('@example.test')?'team':'judge';challenge=null;
  modal.close();login();
});

let loginRevision=0;
function startMotion(){
const stage=$('#stage'),sky=$('.stars'),stars=sky.getContext('2d');
const orb=$('.sphere'),oc=orb.getContext('2d'),flame=$('.hearth').getContext('2d');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let paused=reduced.matches,prev=0,clock=0,frame=0;
const {PI,sin,cos,sqrt,max,min,abs}=Math,turn=2*PI;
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
// Orthographic projection of a rotating gilt globe. Shading stays in world space.
const globe=document.createElement('canvas');globe.width=globe.height=88;
const sphere=globe.getContext('2d'),surface=sphere.createImageData(88,88),data=surface.data,points=[];
for(let j=0;j<88;j++)for(let i=0;i<88;i++){
  const x=(i-43.5)/43.5,y=(43.5-j)/43.5,r2=x*x+y*y;if(r2>1)continue;
  const z=sqrt(1-r2),u=x*.963-y*.269,v=x*.269+y*.963;
  const long=Math.atan2(u,z),lat=Math.asin(v);
  const light=max(0,-.47*x+.51*y+.72*z),edge=(1-z)**2;
  const trim=abs(lat)<.036||abs(abs(lat)-.84)<.029;
  const hi=max(0,-.32*x+.42*y+.849*z)**27;
  const tone=.17+light*.77+.48*edge+.17*max(0,-y);
  const offset=4*(i+j*88);data[offset+3]=min(255,255*(1-sqrt(r2))*55);
  points.push([offset,long,tone,trim,hi,x,y,z]);
}
function renderSphere(t){
  oc.clearRect(0,0,200,200);
  const spin=t*turn/6.4;
  for(const [index,long,tone,trim,hi,x,y,z] of points){
    const p=(long-spin)*8,groove=cos(p),seam=groove>.949||trim;
    const spec=min(1,max(0,(.39*sin(spin)-.2)*x+.43*y+(.82+.07*cos(spin))*z))**19;
    const g=tone*(seam ? .51 : .97)+.1*cos(p+.8)+.07*sin(p/4)+min(.65,spec*.48)+hi*.33;
    data[index]=74+203*g;data[index+1]=18+172*g+26*hi;data[index+2]=5+43*g+94*hi+90*min(.5,spec);
  }
  sphere.putImageData(surface,0,0);
  oc.save();oc.translate(100,100);
  const glow=oc.createRadialGradient(0,0,18,0,0,100);
  glow.addColorStop(0,'#fff0a8b0');glow.addColorStop(.5,'#e8811435');glow.addColorStop(1,'#ffa80000');
  oc.fillStyle=glow;oc.fillRect(-100,-100,200,200);
  oc.lineWidth=1.7;oc.strokeStyle='#ffe5a4b8';
  oc.save();oc.rotate(spin*.31);
  for(let i=0;i<32;i++){
    oc.rotate(turn/32);oc.beginPath();oc.moveTo(69,0);oc.lineTo(i%4===0?89:i%2?76:81,0);oc.stroke();
  }
  oc.beginPath();oc.arc(0,0,68,0,turn);oc.stroke();oc.restore();
  const curve=(front,rot,phase,color)=>{
    oc.save();oc.rotate(rot);
    oc.beginPath();oc.strokeStyle=color;oc.lineWidth=2.5;
    oc.ellipse(0,0,78,23,0,front?0:PI,front?PI:turn);oc.stroke();
    const f=(phase%turn+turn)%turn;
    if(front===(f<PI)){
      const a=78*cos(f),b=23*sin(f);
      oc.fillStyle='#fff3bd';oc.shadowColor='#ffcb54';oc.shadowBlur=10;
      oc.beginPath();oc.arc(a,b,front?7:5,0,turn);oc.fill();
    }
    oc.restore();
  };
  const tilt=-.51+sin(spin*.57)*.35;
  curve(false,tilt,t*1.67,'#ffdc8ca4');curve(false,tilt+1.69,2.5-t*1.12,'#fff1c3a3');
  oc.drawImage(globe,-43,-43,86,86);
  curve(true,tilt,t*1.67,'#ffeba7');curve(true,tilt+1.69,2.5-t*1.12,'#ffde7de0');
  oc.restore();
}
function fire(t){
  const c=flame;c.clearRect(0,0,408,300);
  const heat=.9+.05*sin(6.3*t)+.045*sin(11*t);
  c.globalAlpha=heat;
  const halo=c.createRadialGradient(204,215,8,204,215,143);
  halo.addColorStop(0,'#fff7cd');halo.addColorStop(.15,'#ffb3239e');halo.addColorStop(.62,'#ff88012c');halo.addColorStop(1,'#dc530000');
  c.fillStyle=halo;c.fillRect(0,0,408,300);
  const tip=204+7*sin(4*t)+3*sin(7.6*t);
  c.fillStyle='#fff0abac';c.beginPath();c.moveTo(184,252);
  c.bezierCurveTo(165,234,212,174,tip,247-131*heat);
  c.bezierCurveTo(tip+16,180,237,228,221,255);c.fill();
  c.fillStyle='#ffcf72';
  for(let i=0;i<34;i++){
    const f=(t*(.16+(i*21%17)*.014)+i*.618)%1;
    c.globalAlpha=sin(f*PI)*.92;
    c.beginPath();c.arc(204+sin(31.7*i)*(21+f*84)+14*sin(8*f+i),245-f*220,1+i%3*.61,0,turn);c.fill();
  }
  c.globalAlpha=1;
}
function draw(){
  if(clock-lastTwinkle>=48)twinkle(clock);
  renderSphere(clock/1000);fire(clock/1000);
}
function animate(now){
  if(paused||document.hidden)return;
  if(now-prev>=30){clock+=min(now-prev,80);prev=now;draw()}
  frame=requestAnimationFrame(animate);
}
function motion(){
  cancelAnimationFrame(frame);
  stage.classList.toggle('paused',paused||document.hidden);
  if(!paused&&!document.hidden){prev=performance.now();frame=requestAnimationFrame(animate)}
}
document.addEventListener('visibilitychange',motion);
reduced.addEventListener('change',()=>{paused=reduced.matches;motion()});
new ResizeObserver(paintStars).observe(stage);
paintStars();draw();motion();
}
function loginFields(){
  const admin=role==='admin';
  const roles=me.product.schedule?['judge','team','admin']:['judge','admin'];
  const description=admin?'Plan time slots, review preferences and manage bookings.':role==='team'?'Choose preferred times and see your team’s meetings.':'Share your availability and join scheduled meetings.';
  return `<div class="kicker">${esc(me.product.title)}${me.local?' · Real email':''}</div>
    <h1 id="heading">${challenge?(me.demo?'Enter your <em>code.</em>':'Check your <em>email.</em>'):'Welcome <em>back.</em>'}</h1>
    <p id="message" aria-live="polite">${challenge?
      (me.demo?'Use the local demo code for ':'Enter the six-digit code sent to ')+`<strong>${esc(email)}</strong>.`:esc(description)}</p>
    ${!challenge?`<div class="roles" role="group" aria-label="Select role">
      ${roles.map(name=>`<button type="button" data-role="${name}" aria-pressed="${role===name}">${name[0].toUpperCase()+name.slice(1)}</button>`).join('')}
    </div>`:''}
    <form id="loginForm">
      ${challenge?`
        ${me.demo?`<div class="sampleCode"><span>Demo code <b>${esc(challenge.code)}</b></span><button type="button" id="fill">Use code</button></div>`:''}
        <div class="fieldtop"><label for="code">Verification code</label><button type="button" id="change">Change email</button></div>
        <div class="email">${icon('LockKeyhole',18)}<input name="code" id="code" autocomplete="one-time-code" inputmode="numeric" maxlength="6" pattern="[0-9]{6}" placeholder="000000" required aria-describedby="loginError"></div>
        <div class="resend"><button type="button" id="resend">Resend code</button></div>`:
      `<div class="fieldtop"><label for="email">Registered email</label>${me.demo?'<button id="fill" type="button">Use demo email</button>':''}</div>
        <div class="email">${icon('Mail',19)}<input id="email" name="email" type="email" placeholder="you@example.com" autocomplete="email" required value="${esc(email)}" aria-describedby="loginError"></div>`}
      <div class="error" id="loginError" role="alert"></div>
      <button type="submit" class="cta">${challenge?'Verify and sign in':'Send verification code'}<svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 12h18m-6-6 6 6-6 6"/></svg></button>
    </form>
    <div class="guard">${icon('LockKeyhole',15)}${challenge?'Your code expires in 5 minutes.':'Access is limited to registered '+(admin?'admins.':role==='judge'?'judges.':'members.')}</div>`;
}
function login(){
  const revision=++loginRevision;
  clearInterval(interval);
  document.title=me.product.title+' · Sign in · TechFiesta ’27';
  $('#loginPanel').innerHTML=loginFields();
  const form=$('#loginForm'),submit=$('button[type=submit]',form),error=$('#loginError');
  const example=role==='admin'?me.exampleAdmin:role==='team'?'tf27-001.member1@example.test':'judge01@techfiesta.test';
  main.querySelectorAll('[data-role]').forEach(el=>el.onclick=()=>{
    if(role!==el.dataset.role){
      role=el.dataset.role;email='';login();
      $('[data-role="'+role+'"]').focus({preventScroll:true});
    }
  });
  function setPending(flag){
    for(const el of main.querySelectorAll('button,input'))el.disabled=flag;
    $('#help').disabled=flag;
    form.setAttribute('aria-busy',String(flag));
  }
  let pending=false;
  function tick(){
    if(!challenge||revision!==loginRevision||pending)return;
    const s=Math.ceil((challenge.until-Date.now())/1000);
    const resend=$('#resend');
    resend.disabled=s>0;resend.textContent='Resend code'+(s>0?' ('+s+'s)':'');
    if(s<=0)clearInterval(interval);
  }
  async function send(verify){
    if(pending||revision!==loginRevision)return;
    const input=$('#email')?.value.trim()||email;
    const code=$('#code')?.value;
    pending=true;error.textContent='';setPending(true);
    const label=submit.innerHTML;
    submit.textContent=verify?'Verifying…':'Sending code…';
    try{
      if(verify){
        await api('auth/verify',{id:challenge.id,code});
        clearInterval(interval);location.reload();return;
      }
      const next=await api('auth/request',{email:input,role});
      while(next.pending&&revision===loginRevision){
        submit.textContent='Waiting for mail service…';
        await new Promise(r=>setTimeout(r,3500+Math.random()*1800));
        Object.assign(next,await api('auth/status',{id:next.id}));
      }
      if(revision!==loginRevision||me.user)return;
      email=input;challenge={...next,until:Date.now()+next.wait*1000};
      $('#help').disabled=false;login();
    }catch(e){
      if(revision!==loginRevision)return;
      pending=false;setPending(false);submit.innerHTML=label;
      error.textContent=e.message;tick();
      const field=$(challenge?'#code':'#email');
      field.focus();field.select();
    }
  }
  if(me.demo)$('#fill').onclick=()=>{
    const field=$(challenge?'#code':'#email');
    field.value=challenge?challenge.code:example;field.focus();
  };
  if(challenge){
    $('#code').focus();
    $('#change').onclick=()=>{challenge=null;login();$('#email').focus()};
    interval=setInterval(tick,500);tick();
    $('#resend').onclick=()=>send(false);
  }
  form.onsubmit=e=>{e.preventDefault();void send(!!challenge)};
}

async function route(){
  try{
    me=await api('me');
    if(me.user)return location.reload();
    if(me.local)role='admin';
    help();login();
  }catch(e){$('#loginPanel').innerHTML=blank('Could not open sign-in',e.message)+'<button class="cta" id="again">Try again</button>';$('#again').onclick=route}
}
try{startMotion()}catch{document.querySelector('#stage').classList.add('paused')}
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
route();

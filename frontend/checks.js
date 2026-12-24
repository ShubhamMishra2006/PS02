import {$,main,api,busy,esc,icon} from './ui.js';

export async function checks(me,active){
  const g=me.product.schedule?await api('schedule/status'):null;
  if(!active())return;
  const callback=location.origin+'/api/schedule/callback';
  main.innerHTML=`<div class="checksDesk">
    <div class="heading"><div class="eyebrow"><i></i> ${me.local?'Local trial':'Production'} · Administrator</div>
      <h1>Live checks</h1><p>Verify email delivery and test the organizer’s calendar before sending invitations.</p></div>
    <div class="checkGrid">
      <article class="panel section service">
        <div class="flex between"><span class="symbol">${icon('Mail',24)}</span><span class="chip">${me.provider==='gmail'?'Gmail':'Resend'}</span></div>
        <h2>Email delivery</h2>
        <p>${me.provider==='gmail'?'Check whether Gmail accepted the sign-in email for this session.':'Check the latest delivery event for the code you used to sign in.'}</p>
        <div class="serviceNote"><b>Signed in as</b><small>${esc(me.user.email)}</small></div>
        <div class="checkActions"><button id="receipt" class="outline">Check delivery</button></div>
        <div role="status" id="mailResult"></div>
      </article>
      ${g?`<article class="panel section service">
        <div class="flex between"><span class="symbol">${icon('Clock3',24)}</span>
          <span class="chip ${g.connected?'good':'wait'}">${g.connected?'Organizer connected':g.configured?'Awaiting connection':'Setup needed'}</span></div>
        <h2>Google Calendar and Meet</h2>
        <p>${g.connected?'Create a private event for tomorrow, verify its Meet link, move it by one minute and delete it. No guests will be invited. Keep the server running.':g.configured?'Authorize the event organizer to create meetings and generate Meet links.':'Add both Google client settings in .env and restart the server.'}</p>
        <div class="serviceNote"><b>Authorized redirect URI</b><code>${esc(callback)}</code></div>
        <div class="checkActions">
          ${g.configured?`<button class="outline" id="organizer">${g.connected?'Reconnect organizer':'Connect Google Calendar'}</button>`:''}
          ${g.connected?'<button class="primary" id="probe">Run private Meet test</button>':''}
        </div>
        <div role="status" id="googleResult"></div>
      </article>`:''}
    </div></div>`;
  const bind=(button,result,fn)=>{
    const el=$(button),out=$(result);
    if(el)el.onclick=()=>busy(el,async()=>{
      out.textContent='Checking…';
      const text=await fn();
      if(text)out.textContent=text;
    },out);
  };
  bind('#receipt','#mailResult',async()=>{
    const r=await api('checks/delivery',{});
    return me.provider==='gmail'?r.event:'Latest Resend event — '+r.event;
  });
  bind('#organizer','#googleResult',async()=>{
    const g=await api('schedule/connect',{});
    location.assign(g.url);
  });
  bind('#probe','#googleResult',async()=>{
    const v=await api('schedule/probe',{confirm:true});
    if(!v.verified||!v.removed)throw Error('The test could not be confirmed.');
    return 'Verified the Meet link and updated time. The test event was removed.';
  });
}

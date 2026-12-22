import {$,main,api,busy,esc,icon} from './ui.js';

export async function checks(me,active){
  const g=me.product.schedule?await api('schedule/status'):null;
  if(!active())return;
  const callback=location.origin+'/api/schedule/callback';
  main.innerHTML=`<section class="panel verify">
    <div class="eyebrow"><i></i> ${me.local?'Local trial':'Production'} · Administrator</div>
    <h1>Live checks</h1>
    <p>Verify the services used by your event. Only administrators can open this page.</p>
    <article><h2>${icon('Mail',22)} Email delivery</h2>
      <p>You signed in with a real email code. ${me.provider==='gmail'?'Check the Gmail send acknowledgment.':'Check the latest Resend event for that message.'}</p>
      <button id="receipt" class="outline">Check delivery</button>
      <p role="status" id="mailResult"></p>
    </article>
    ${g?`<article>
      <h2>${icon('Clock3',22)} Google Calendar and Meet</h2>
      <p>${g.connected?'Organizer connected.':g.configured?'Authorize your organizer account to create meetings.':'Add both Google client settings in .env, then restart the server.'}</p>
      <p>Authorized redirect URI<br><code>${esc(callback)}</code></p>
      ${g.configured?`<button class="outline" id="organizer">${g.connected?'Reconnect organizer':'Connect Google Calendar'}</button>`:''}
      ${g.connected?`<p>This test creates a private event for tomorrow, checks its Meet link, moves it by one minute and deletes it. It has no guests. Keep the server running until it finishes.</p>
      <button class="primary" id="probe">Run private Meet test</button>`:''}
      <p role="status" id="googleResult"></p>
    </article>`:''}
  </section>`;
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

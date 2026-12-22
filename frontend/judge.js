import {$,main,modal,esc,icon,api,blank,select,search,initials,dialog,link} from './ui.js';
let query='',domain='',problem='';
const codes={Healthcare:'HeartPulse',FinTech:'Wallet',Agriculture:'Leaf',EdTech:'GraduationCap'};
const tag=d=>`<span class="tag">${esc(d)}</span>`;
const fileLink=(f,label)=>`<a class="outline" href="${link(f.id)}" download="${esc(f.name)}">${icon('Download',17)}${esc(label)}</a>`;

export async function dashboard(active) {
  const teams=await api('judge/teams');
  if(!active())return;
  document.title='My teams · TechFiesta ’27';
  const opts=k=>[...new Set(teams.map(t=>t[k]))].sort().map(v=>[v,v]);
  if(!teams.some(t=>t.domain===domain))domain='';
  if(!teams.some(t=>t.problem_id===problem))problem='';
  main.innerHTML=`<div class="heading row between"><div><div class="eyebrow"><i></i>Judge portal</div><h1>My teams <span class="number">${teams.length}</span></h1></div>
    <button id="refresh" class="outline">${icon('RefreshCw',16)}Refresh</button></div>
    ${teams.length?`<div class="filters">${search('search','Search by team, college or problem',query)}
    ${select('domain','Domain',[['','All domains'],...opts('domain')],domain)}
    ${select('problem','Problem statement',[['','All problems'],...opts('problem_id')],problem)}</div><div id="cards" class="cards"></div>`
    :blank('No teams assigned yet','Your teams will appear here when the event admin assigns them to you.')}`;
  $('#refresh').onclick=()=>location.reload();
  if(!teams.length)return;
  function render(){
    query=$('#search').value;domain=$('#domain').value;problem=$('#problem').value;
    const list=teams.filter(t=>(!domain||t.domain===domain)&&(!problem||t.problem_id===problem)
      &&[t.name,t.college,t.external_team_id,t.title,t.problem_id].join(' ').toLowerCase().includes(query.toLowerCase().trim()));
    $('#cards').innerHTML=list.map(t=>`<article class="panel team">
      <div class="row between">${tag(t.domain)}<small>${esc(t.external_team_id)}</small></div>
      <h2>${esc(t.name)}</h2>
      <div class="college">${icon('GraduationCap')}${esc(t.college)}</div>
      <div class="project"><small>Problem statement · ${esc(t.problem_id)}</small><b>${esc(t.title)}</b></div>
      <div class="row between"><small class="row">${icon('Clock3',15)}${esc(t.evaluation)}</small>
      <a class="gold" href="#team/${t.id}">View details</a></div></article>`).join('') || blank('No matching teams','Try another search or change the filters.','Search');
  }
  $('.filters').oninput=render;render();
}
export function preview(t,slides,index) {
  dialog(t.name+' · Presentation',`<div id="slide"></div><div class="row between slideControls">
    <button class="outline" id="prev">${icon('ChevronLeft')}Previous</button><span id="counter" aria-live="polite"></span>
    <button class="outline" id="next">Next${icon('ChevronRight')}</button></div>`,true);
  function show(i) {
    index=Math.max(0,Math.min(slides.length-1,i));
    $('#prev').disabled=!index;
    $('#next').disabled=index===slides.length-1;
    $('#counter').textContent=(index+1)+' / '+slides.length;
    const img=new Image();
    img.alt='Slide '+(index+1)+' of '+slides.length;
    img.onerror=()=>{if(img.isConnected)$('#slide').innerHTML=blank('Slide unavailable','Close the preview and refresh your assignments.')};
    $('#slide').replaceChildren(img);img.src=link(slides[index].id);
  }
  $('#prev').onclick=()=>show(index-1);$('#next').onclick=()=>show(index+1);
  modal.onkeydown=e=>{if(e.key==='ArrowRight')show(index+1);if(e.key==='ArrowLeft')show(index-1)};
  show(index);
}
export async function team(id,active,product){
  const t=await api('judge/teams/'+id);
  if(!active())return;
  document.title=t.name+' · TechFiesta ’27';
  const deck=t.files.find(f=>f.kind==='ppt'),slides=t.files.filter(f=>f.kind==='preview'),files=t.files.filter(f=>f.kind==='file');
  const status=(label,val)=>`<span class="row">${icon(val?'CircleCheck':'Clock3',16)}${label} ${val?'verified':'pending'}</span>`;
  main.innerHTML=`<a class="crumb" href="#calendar">${icon("ChevronLeft",16)}Calendar</a>
    <div class="heading teamHeading"><div class="titleLine"><h1>${esc(t.name)}</h1><div class="college">${icon("GraduationCap",19)}${esc(t.college)}</div></div>
    <div class="row">${tag(t.domain)}<small>${esc(t.external_team_id)}</small></div></div>
    <div class="detail"><div class="stack">
      <section class="panel section"><div class="eyebrow">Problem statement · ${esc(t.problem_id)}</div>
        <h2>${esc(t.title)}</h2><p>${esc(t.description)}</p><hr><h3>Proposed solution</h3><p>${esc(t.abstract)}</p>
        ${t.project_url?.startsWith('https://')?`<a href="${esc(t.project_url)}" target="_blank" rel="noopener noreferrer" class="text">${icon('ExternalLink',16)}Project link${t.project_url.startsWith('https://example.org/')?' (sample)':''}</a>`:''}
      </section>
      <section class="panel section"><h2>Team members</h2>
       ${t.members.map(m=>`<div class="member"><span class="avatar">${initials(m.name)}</span>
       <div><b>${esc(m.name)}</b><small>${esc(m.role)}</small></div>
       <div class="contact"><a href="mailto:${esc(m.email)}">${icon('Mail',15)}${esc(m.email)}</a>
       ${m.phone?`<a href="tel:${esc(m.phone)}">${icon('Phone',15)}${esc(m.phone)}</a>`:''}</div></div>`).join('')}
      </section></div>
      <aside class="stack">
       ${product?.scores?`<a class="gold" href="#scores">${icon('Gavel')} Open evaluations</a>`:''}<section class="panel section submission"><h2>Submission</h2>
      ${deck?`${slides.length?`<button id="cover" aria-label="Open presentation preview"><img src="${link(slides[0].id)}" alt="Presentation cover"></button>`:'<p>No browser preview available. Download the presentation to view it.</p>'}
        <div class="row between"><b>${esc(deck.name)}</b><small>${Math.ceil(deck.size/1024)} KB</small></div>
        <div class="actions">${slides.length?`<button class="primary" id="preview">${icon('Presentation')}Preview</button>`:''}${fileLink(deck,'Download')}</div>`
        :blank('No presentation available','The team has no accessible PPT file. Contact the event coordinator if you need it.','Presentation')}
        ${files.map(f=>`<div class="file">${fileLink(f,f.name)}</div>`).join('')}</section>
        <section class="panel section"><h3>Verification</h3><div class="verify">${status('Registration',t.registration_verified)}${status('Payment',t.payment_verified)}</div></section>
      </aside></div>`;
  if($('#preview'))$('#cover').onclick=$('#preview').onclick=()=>preview(t,slides,0);
}

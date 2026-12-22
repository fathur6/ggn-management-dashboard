'use strict';
const $=id=>document.getElementById(id);
const state={token:null,data:null,page:'tasks',scope:'mine',department:'',query:'',appointment:'',person:'',config:null,detail:null,detailId:null,busy:false,loading:false,epoch:0,detailEpoch:0};
const labels={PLANNING:'Perancangan',ONGOING:'Dalam pelaksanaan',COMPLETED:'Selesai',OVERDUE:'Tertunggak',DUE_TODAY:'Hari ini',DUE_SOON:'Hampir tamat',ON_TRACK:'Mengikut jadual',NO_DEADLINE:'Tiada tarikh',COMPLETED_ON_TIME:'Selesai tepat masa',COMPLETED_LATE:'Selesai lewat',CANCELLED:'Dibatalkan'};
const roles={PPS_ADMIN:'PPS Admin',DEPARTMENT_LEAD:'Ketua jabatan',STAFF:'Staf',VIEWER:'Pembaca'};
const priority={URGENT:'Segera',HIGH:'Tinggi',NORMAL:'Normal',LOW:'Rendah'};
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=String(text);return n;};
function btn(text,cls,handler){const b=el('button',cls,text);b.type='button';if(handler)b.addEventListener('click',handler);return b;}
function append(parent,...nodes){nodes.forEach(n=>{if(n)parent.append(n);});return parent;}
const num=x=>Math.min(100,Math.max(0,Number(x)||0));
const dateFormat=new Intl.DateTimeFormat('ms-MY',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kuala_Lumpur'});
const timeFormat=new Intl.DateTimeFormat('ms-MY',{hour:'numeric',minute:'2-digit',timeZone:'Asia/Kuala_Lumpur'});
const fullDate=new Intl.DateTimeFormat('ms-MY',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Kuala_Lumpur'});
const stamp=new Intl.DateTimeFormat('ms-MY',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit',timeZone:'Asia/Kuala_Lumpur'});
function fmtDate(s){if(!s)return 'Tiada tarikh';const d=new Date(/^\d{4}-\d{2}-\d{2}$/.test(s)?s+'T12:00:00+08:00':s);return isNaN(d)?String(s):dateFormat.format(d);}
function fmtStamp(s){const d=new Date(s);return s&&!isNaN(d)?stamp.format(d):'';}
function safeUrl(url){try{const p=new URL(url);return ['https:','http:'].includes(p.protocol)?p.href:null;}catch{return null;}}
function error(where,message){const node=$(where);node.textContent=message||'';node.hidden=!message;}
let toastTimer;
function toast(message){$('toast').textContent=message;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3500);}
function active(t){return t.recordState==='PUBLISHED'&&t.status!=='COMPLETED';}
function done(t){return t.recordState==='PUBLISHED'&&t.status==='COMPLETED';}
function today(t){return active(t)&&t.dueDate===state.data?.today;}
function health(t){return t.recordState==='CANCELLED'?'CANCELLED':t.deadlineHealth||t.status;}
function badge(t){const h=health(t);return el('span','pill '+(h==='OVERDUE'?'danger':['DUE_TODAY','DUE_SOON'].includes(h)?'warning':done(t)?'done':''),labels[h]||h||'—');}
function bar(t){const p=el('progress','bar');p.max=100;p.value=num(t.progress);p.setAttribute('aria-label','Kemajuan');return append(el('div','progress-row'),p,el('span','progress-label',num(t.progress)+'%'));}
function empty(parent,text){parent.replaceChildren(el('div','empty',text));}
function skeleton(parent){parent.replaceChildren(el('div','loading'),el('div','loading'),el('div','loading'));}
function signout(message='Anda telah log keluar.'){
  state.epoch++;state.detailEpoch++;state.token=null;state.data=null;state.detail=null;state.detailId=null;state.busy=false;state.loading=false;
  if($('task-dialog').open)$('task-dialog').close();
  for(const id of ['tasks','org-list','notifications','detail-body'])$(id).replaceChildren();
  document.querySelectorAll('.task-meter').forEach(m=>m.remove());
  for(const id of ['stat-active','stat-today','stat-overdue','stat-done'])$(id).textContent='—';
  $('greeting').textContent='Tugasan PPS';$('identity').textContent='';$('department').replaceChildren(new Option('Semua jabatan',''));$('search').value='';
  state.query='';state.department='';state.appointment='';state.person='';state.scope='mine';state.page='tasks';
  $('login').hidden=false;$('workspace').hidden=true;$('signout').hidden=true;
  $('login-status').textContent=message;error('global-error','');error('detail-error','');$('toast').hidden=true;
  try{window.google?.accounts?.id?.disableAutoSelect();}catch{}
}
async function api(action,payload={}){
  const token=state.token;if(!token)throw new Error('Sila log masuk.');
  const response=await fetch('/api/task-board',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({action,payload})});
  let value;try{value=await response.json();}catch{throw new Error('Respons pelayan tidak sah.');}
  if(token!==state.token)throw new Error('Sesi telah berubah.');
  if(response.status===401){signout(value.message);throw new Error(value.message||'Sesi tamat.');}
  if(!response.ok||!value.ok)throw new Error(value.message||'Tindakan gagal.');
  return value;
}
async function start(){
  try{
    const response=await fetch('/api/task-board',{cache:'no-store'});const config=await response.json();
    if(!response.ok||!config.ok)throw new Error(config.message||'Integrasi belum tersedia.');
    state.config=config;
    const admin=safeUrl(config.adminUrl);if(admin){$('admin-link').href=admin;$('admin-mobile').href=admin;}
    const until=Date.now()+12000;
    while(!window.google?.accounts?.id&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,150));
    if(!window.google?.accounts?.id)throw new Error('Google Sign-In tidak dapat dimuatkan. Muat semula halaman.');
    google.accounts.id.initialize({client_id:config.clientId,callback:login,hd:'unisza.edu.my',auto_select:false,ux_mode:'popup'});
    google.accounts.id.renderButton($('google-button'),{theme:'outline',size:'large',text:'signin_with',shape:'rectangular',width:240});
    $('login-status').textContent='';
  }catch(e){$('login-status').textContent=e.message;}
}
async function login(result){
  if(!result.credential){$('login-status').textContent='Log masuk tidak berjaya. Sila cuba lagi.';return;}
  state.epoch++;state.token=result.credential;$('login-status').textContent='Mengesahkan akses UniSZA…';
  try{
    const data=await api('bootstrap');
    state.data=data;$('login').hidden=true;$('workspace').hidden=false;$('signout').hidden=false;
    populateDepartments();navigate('tasks','mine');render();
  }catch(e){signout(e.message);}
}
async function load({manual=false}={}){
  if(!state.token||state.loading)return;
  const epoch=state.epoch;state.loading=true;$('refresh').disabled=true;$('sync-label').textContent='Mengemas kini…';
  try{const data=await api('bootstrap');if(epoch!==state.epoch)return;state.data=data;populateDepartments();render();error('global-error','');if(manual)toast('Data dikemas kini.');}
  catch(e){if(epoch===state.epoch){error('global-error',e.message);$('sync-label').textContent='Muat semula gagal';}}
  finally{if(epoch===state.epoch){state.loading=false;$('refresh').disabled=false;}}
}
function populateDepartments(){
  const ds=state.data?.org?.departments||[];
  $('department').replaceChildren(new Option('Semua jabatan',''),...ds.map(d=>new Option(d.nameMY,d.departmentId)));
  if(!ds.some(d=>d.departmentId===state.department))state.department='';
  $('department').value=state.department;
}
function render(){
  const data=state.data;if(!data)return;
  const me=data.org.me||{};
  $('date-label').textContent=fullDate.format(new Date());
  $('greeting').textContent=me.displayName?'Hai, '+me.displayName:'Tugasan PPS';
  $('identity').textContent=[roles[me.role]||me.role,me.department].filter(Boolean).join(' · ');
  $('sync-label').textContent='Diselaras '+timeFormat.format(new Date(data.updatedAt));
  const tasks=data.tasks||[];
  $('stat-active').textContent=tasks.filter(active).length;$('stat-today').textContent=tasks.filter(today).length;
  $('stat-overdue').textContent=tasks.filter(t=>active(t)&&t.deadlineHealth==='OVERDUE').length;$('stat-done').textContent=tasks.filter(done).length;
  const total=tasks.filter(t=>active(t)||done(t)).length;
  for(const id of ['active','today','overdue','done']){
    const value=$('stat-'+id), card=value.closest('.metric');
    const meter=card.querySelector('.task-meter')||el('progress','task-meter');
    meter.max=total||1;meter.value=Number(value.textContent);
    meter.setAttribute('aria-hidden','true');card.append(meter);
  }
  $('unread').textContent=String(data.unread||0);$('unread').hidden=!data.unread;
  if(state.page==='tasks'||state.page==='archive')renderTasks();
  if(state.page==='org')renderOrg();
  if(state.page==='notifications')renderNotifications();
}
function navigate(page,scope){
  state.page=page;state.appointment='';state.person='';
  if(scope)state.scope=scope;
  document.querySelectorAll('[data-page]').forEach(n=>{if(n.dataset.page===page)n.setAttribute('aria-current','page');else n.removeAttribute('aria-current');});
  $('task-view').hidden=!['tasks','archive'].includes(page);$('org-view').hidden=page!=='org';$('notifications-view').hidden=page!=='notifications';
  $('scope-tabs').hidden=page==='archive';
  render();
}
function renderTasks(){
  let tasks=state.data.tasks||[];
  const archived=state.page==='archive';
  tasks=tasks.filter(archived?done:active);
  if(!archived){
    if(state.scope==='mine')tasks=tasks.filter(t=>t.isRecipient||t.isIssuer);
    if(state.scope==='today')tasks=tasks.filter(today);
    if(state.scope==='overdue')tasks=tasks.filter(t=>t.deadlineHealth==='OVERDUE');
    if(state.appointment)tasks=tasks.filter(t=>t.assignment?.recipientAppointmentId===state.appointment);
  }
  if(state.department)tasks=tasks.filter(t=>t.ownerDepartmentId===state.department||t.issuerDepartmentId===state.department);
  const q=state.query.trim().toLowerCase();
  if(q)tasks=tasks.filter(t=>[t.title,t.taskCode,t.description,t.assignment?.recipientName,t.issuerName,t.departmentName].some(v=>String(v||'').toLowerCase().includes(q)));
  const titles={mine:'Tugasan saya',all:'Semua tugasan',today:'Tugasan hari ini',overdue:'Tugasan tertunggak'};
  $('list-title').textContent=archived?'Arkib tugasan':state.person?'Tugasan · '+state.person:titles[state.scope]||'Tugasan';
  $('list-count').textContent=tasks.length+' tugasan';
  document.querySelectorAll('[data-scope]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.scope===state.scope&&!state.appointment)));
  if(!tasks.length){empty($('tasks'),archived?'Tiada tugasan selesai untuk paparan ini.':'Tiada tugasan dalam paparan ini.');return;}
  $('tasks').replaceChildren(...tasks.map(taskCard));
}
function taskCard(t){
  const b=btn('', 'task-card',()=>openDetail(t.taskId));b.setAttribute('aria-label','Buka tugasan '+t.title);
  const top=append(el('div','card-top'),el('span','code',[t.taskCode,t.departmentName].filter(Boolean).join(' · ')),badge(t));
  const meta=el('div','card-meta');
  append(meta,el('span','',t.assignment?.recipientName||'Belum ditugaskan'),el('span','',fmtDate(t.dueDate)+(t.dueTime?' · '+t.dueTime:'')),el('span','',labels[t.status]||t.status),['HIGH','URGENT'].includes(t.priority)?el('span','',priority[t.priority]):null);
  return append(b,top,el('strong','card-title',t.title||'Tugasan'),meta,bar(t));
}
function statusStrip(tasks){
  const strip=el('span','status-strip');
  const open=tasks.filter(active);
  const counts=[open.length,open.filter(t=>t.deadlineHealth==='OVERDUE').length,tasks.filter(done).length];
  ['Aktif','Tertunggak','Siap'].forEach((label,i)=>{
    const zone=append(el('span','zone'),el('b','',counts[i]),el('span','',label));
    zone.dataset.count=String(counts[i]);
    zone.style.setProperty('--task-count',String(counts[i]));
    strip.append(zone);
  });
  return strip;
}
function renderOrg(){
  const org=state.data.org, tasks=state.data.tasks||[];
  const positions=new Map(org.positions.map(p=>[p.positionId,p]));
  const container=$('org-list');container.replaceChildren();
  for(const dept of org.departments){
    const section=append(el('section','org-dept'),el('h3','',dept.nameMY));
    const nodes=org.nodes.filter(n=>n.departmentId===dept.departmentId).sort((a,b)=>(Number(a.displayOrder)||0)-(Number(b.displayOrder)||0));
    const ids=new Set(nodes.map(n=>n.nodeId));const visited=new Set();
    function branch(node){
      if(visited.has(node.nodeId))return null;visited.add(node.nodeId);
      const position=positions.get(node.positionId);
      const appointment=org.appointments.find(a=>a.positionId===node.positionId&&a.departmentId===dept.departmentId&&!a.vacant);
      const assigned=appointment?tasks.filter(t=>t.assignment?.recipientAppointmentId===appointment.appointmentId):[];
      const b=btn('','org-node',()=>{
        state.query='';$('search').value='';state.department='';$('department').value='';
        navigate('tasks','all');state.appointment=appointment.appointmentId;state.person=appointment.displayName||position?.titleMY||'Pegawai';renderTasks();
      });
      b.disabled=!appointment;
      append(b,el('strong','',position?.titleMY||'Jawatan'),el('span','small',appointment?(appointment.displayName||'Pegawai') :'Kosong'));
      if(appointment)b.append(statusStrip(assigned));
      const wrap=append(el('div','org-branch'),b);
      nodes.filter(n=>n.parentNodeId===node.nodeId).forEach(n=>append(wrap,branch(n)));
      return wrap;
    }
    nodes.filter(n=>!n.parentNodeId||!ids.has(n.parentNodeId)).forEach(n=>append(section,branch(n)));
    nodes.filter(n=>!visited.has(n.nodeId)).forEach(n=>append(section,branch(n)));
    if(!nodes.length)append(section,el('p','small','Tiada struktur aktif.'));
    append(container,section);
  }
  if(!org.departments.length)empty(container,'Tiada jabatan aktif.');
}
function renderNotifications(){
  const notices=state.data.notifications||[];
  $('notification-label').textContent=(state.data.unread||0)+' belum dibaca';
  $('mark-all').disabled=!state.data.unread;
  if(!notices.length){empty($('notifications'),'Tiada notifikasi.');return;}
  $('notifications').replaceChildren(...notices.map(n=>{
    const b=btn('','notice'+(n.isRead?'':' unread'),async()=>{
      if(!n.isRead)try{await api('notificationsRead',{ids:[n.notificationId]});n.isRead=true;state.data.unread=Math.max(0,(state.data.unread||0)-1);render();}catch(e){error('global-error',e.message);}
      if(n.taskId)openDetail(n.taskId);
    });
    return append(b,el('strong','',n.title||'Notifikasi'),el('p','',n.message||''),el('time','',fmtStamp(n.createdAt)));
  }));
}
async function openDetail(id){
  if(!state.token)return;
  const epoch=++state.detailEpoch;state.detailId=id;state.detail=null;error('detail-error','');$('detail-title').textContent='Memuatkan tugasan…';skeleton($('detail-body'));
  if(!$('task-dialog').open)$('task-dialog').showModal();
  try{const d=await api('detail',{taskId:id});if(epoch!==state.detailEpoch)return;state.detail=d;renderDetail();}
  catch(e){if(epoch===state.detailEpoch){$('detail-title').textContent='Tugasan';$('detail-body').replaceChildren();error('detail-error',e.message);}}
}
function section(title){const s=el('section','detail-section');if(title)s.append(el('h3','',title));return s;}
function fact(label,value){return append(el('div','fact'),el('small','',label),el('strong','',value||'—'));}
function labeledField(label,input){const l=el('label','small');l.textContent=label;l.append(input);return l;}
function setBusy(busy){
  state.busy=busy;
  $('detail-body').querySelectorAll('button,input,textarea').forEach(n=>{
    if(busy){n.dataset.wasDisabled=String(n.disabled);n.disabled=true;}
    else if(Object.hasOwn(n.dataset,'wasDisabled')){n.disabled=n.dataset.wasDisabled==='true';delete n.dataset.wasDisabled;}
  });
}
async function mutate(action,payload){
  if(state.busy||!state.detail)return;
  const id=state.detail.task.taskId, epoch=state.detailEpoch;error('detail-error','');setBusy(true);
  let written=false;
  try{
    await api(action,{taskId:id,...payload});written=true;toast('Perubahan disimpan.');
    if(epoch===state.detailEpoch&&$('task-dialog').open){const data=await api('detail',{taskId:id});if(epoch===state.detailEpoch){state.detail=data;renderDetail();}}
    await load();
  }catch(e){if(epoch===state.detailEpoch){error('detail-error',written?'Perubahan disimpan, tetapi paparan belum diselaraskan. Tutup dan buka semula.':e.message);}if(written)await load();}
  finally{state.busy=false;if(epoch===state.detailEpoch)setBusy(false);}
}
function renderDetail(){
  const d=state.detail,t=d.task,p=d.permissions||{};const body=$('detail-body');body.replaceChildren();$('detail-title').textContent=t.title||'Tugasan';
  const summary=section('');
  append(summary,append(el('div','card-top'),el('span','code',t.taskCode||''),badge(t)),bar(t));
  const facts=append(el('div','detail-grid'),fact('Pegawai',t.assignment?.recipientName),fact('Pemberi arahan',t.issuerName),fact('Tarikh akhir',fmtDate(t.dueDate)+(t.dueTime?' · '+t.dueTime:'')),fact('Keutamaan',priority[t.priority]||t.priority),fact('Status',labels[t.status]||t.status),fact('Pengakuan',t.assignment?.acknowledgedAt?'Diakui · '+fmtStamp(t.assignment.acknowledgedAt):'Belum diakui'));
  append(summary,facts,t.description?el('p','',t.description):null);body.append(summary);
  if(p.progress||p.complete||p.acknowledge){
    const s=section('Kemas kini tugasan'),form=el('div','form-grid');const note=el('textarea');note.maxLength=1000;note.placeholder='Catatan kemajuan (pilihan)';note.rows=2;
    if(p.progress){
      const range=el('input');range.type='range';range.min=0;range.max=99;range.value=Math.min(num(t.progress),99);range.setAttribute('aria-label','Kemajuan baharu');
      const value=el('strong','progress-label',range.value+'%');range.addEventListener('input',()=>value.textContent=range.value+'%');
      append(form,append(el('div','range-row'),range,value),labeledField('Catatan',note),btn('Simpan kemajuan','primary',()=>mutate('progress',{progress:Number(range.value),note:note.value,version:t.version})));
    }
    const row=el('div','action-buttons');
    if(p.acknowledge)row.append(btn('Akui arahan','secondary',()=>mutate('acknowledge',{version:t.version})));
    if(p.complete)row.append(btn('Tandakan selesai','secondary',()=>{if(window.confirm('Tandakan tugasan ini selesai pada 100%?'))mutate('complete',{version:t.version,note:note.value});}));
    append(form,row);s.append(form);body.append(s);
  }
  const checklist=d.checklist||[],cs=section('Checklist · '+checklist.filter(c=>c.done).length+'/'+checklist.length);
  for(const item of checklist){
    const row=el('label','check-row'+(item.done?' done':''));const checkbox=el('input');checkbox.type='checkbox';checkbox.checked=!!item.done;checkbox.disabled=!p.checklist;
    const desc=el('span','',item.text||'');
    if(item.doneByName)desc.append(el('small','',item.doneByName));
    checkbox.addEventListener('change',()=>{const next=checkbox.checked;checkbox.checked=!!item.done;mutate('checklistSet',{itemId:item.itemId,done:next});});
    append(row,checkbox,desc);cs.append(row);
  }
  if(!checklist.length)cs.append(el('p','small','Belum ada item checklist.'));
  if(p.checklist){const input=el('input');input.placeholder='Tambah item checklist';input.maxLength=300;input.setAttribute('aria-label','Item checklist baharu');const b=btn('Tambah','primary',()=>{if(input.value.trim())mutate('checklistAdd',{text:input.value.trim()});});append(cs,append(el('div','form-row'),input,b));}
  body.append(cs);
  const ls=section('Pautan lampiran');
  const links=(d.links||[]).filter(x=>safeUrl(x.url));
  for(const link of links){const a=el('a','link-row',link.title||link.url);a.href=safeUrl(link.url);a.target='_blank';a.rel='noopener noreferrer';ls.append(a);}
  if(!links.length)ls.append(el('p','small','Tiada pautan.' ));
  body.append(ls);
  const comments=section('Komen · '+(d.comments||[]).length);
  for(const c of d.comments||[]){append(comments,append(el('div','comment'),el('strong','',c.authorName||'Pegawai'),el('div','small',fmtStamp(c.createdAt)),el('p','',c.message||'')));}
  if(!(d.comments||[]).length)comments.append(el('p','small','Belum ada komen.'));
  if(p.comment){const input=el('textarea');input.rows=2;input.maxLength=4000;input.placeholder='Tulis komen atau soalan';input.setAttribute('aria-label','Komen baharu');append(comments,append(el('div','form-grid'),input,btn('Hantar komen','primary',()=>{if(input.value.trim())mutate('comment',{message:input.value.trim()});})));}
  body.append(comments);
  const history=section('Sejarah kemajuan');
  for(const c of [...(d.history||[])].reverse()){append(history,append(el('div','comment'),el('strong','',num(c.previousProgress)+'% → '+num(c.newProgress)+'%'),el('div','small',fmtStamp(c.updatedAt)),el('p','',c.updateNote||labels[c.newStatus]||'')));}
  if(!(d.history||[]).length)history.append(el('p','small','Tiada rekod kemajuan.'));
  body.append(history);
}
$('refresh').addEventListener('click',()=>load({manual:true}));
$('signout').addEventListener('click',()=>signout());
$('detail-close').addEventListener('click',()=>$('task-dialog').close());
$('task-dialog').addEventListener('close',()=>{state.detailEpoch++;state.detailId=null;state.detail=null;$('detail-body').replaceChildren();error('detail-error','');});
document.querySelectorAll('[data-page]').forEach(b=>b.addEventListener('click',()=>navigate(b.dataset.page,b.dataset.page==='tasks'?'mine':undefined)));
document.querySelectorAll('[data-scope]').forEach(b=>b.addEventListener('click',()=>navigate('tasks',b.dataset.scope)));
document.querySelectorAll('[data-metric]').forEach(b=>b.addEventListener('click',()=>{
  $('search').value='';$('department').value='';state.query='';state.department='';
  if(b.dataset.metric==='archive')navigate('archive');else navigate('tasks',b.dataset.metric);
}));
$('search').addEventListener('input',e=>{state.query=e.target.value;renderTasks();});
$('department').addEventListener('change',e=>{state.department=e.target.value;renderTasks();});
$('mark-all').addEventListener('click',async()=>{
  $('mark-all').disabled=true;
  try{await api('notificationsRead',{ids:['ALL']});state.data.notifications.forEach(n=>n.isRead=true);state.data.unread=0;render();toast('Semua notifikasi ditanda dibaca.');}
  catch(e){error('global-error',e.message);$('mark-all').disabled=false;}
});
try{document.documentElement.classList.toggle('dark',localStorage.getItem('ggn-theme')==='dark');}catch{}
$('theme').addEventListener('click',()=>{const dark=document.documentElement.classList.toggle('dark');try{localStorage.setItem('ggn-theme',dark?'dark':'light');}catch{}});
setInterval(()=>{if(!document.hidden&&!state.busy&&state.token)load();},180000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state.token&&!state.busy&&Date.now()-new Date(state.data?.updatedAt).getTime()>180000)load();});
start();

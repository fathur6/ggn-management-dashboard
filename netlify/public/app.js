'use strict';
const $=id=>document.getElementById(id);
const state={token:null,data:null,page:'tasks',scope:'mine',department:'',query:'',appointment:'',person:'',config:null,detail:null,detailId:null,busy:false,loading:false,epoch:0,detailEpoch:0,orgView:'auto',orgCollapsed:new Set()};
const labels={PLANNING:'Perancangan',ONGOING:'Dalam pelaksanaan',COMPLETED:'Selesai',OVERDUE:'Lewat',DUE_TODAY:'Hari ini',DUE_SOON:'Hampir tamat',ON_TRACK:'Mengikut jadual',NO_DEADLINE:'Tiada tarikh',COMPLETED_ON_TIME:'Selesai tepat masa',COMPLETED_LATE:'Selesai lewat',CANCELLED:'Dibatalkan'};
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
  state.orgCollapsed.clear();state.orgView='auto';
  state.epoch++;state.detailEpoch++;state.token=null;state.data=null;state.detail=null;state.detailId=null;state.busy=false;state.loading=false;
  if($('task-dialog').open)$('task-dialog').close();
  for(const id of ['tasks','org-list','notifications','detail-body','personal-summary'])$(id).replaceChildren();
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
  const allTasks=state.data.tasks||[];
  const archived=state.page==='archive';
  const personal=!archived&&state.scope==='mine'&&!state.appointment;
  const summary=$('personal-summary');
  summary.hidden=!personal;
  summary.replaceChildren();
  if(personal)summary.append(statusStrip(allTasks.filter(t=>t.isRecipient||t.isIssuer)));
  let tasks=allTasks.filter(archived?done:active);
  if(!archived){
    if(state.scope==='mine')tasks=tasks.filter(t=>t.isRecipient||t.isIssuer);
    if(state.scope==='today')tasks=tasks.filter(today);
    if(state.scope==='overdue')tasks=tasks.filter(t=>t.deadlineHealth==='OVERDUE');
    if(state.appointment)tasks=tasks.filter(t=>t.assignment?.recipientAppointmentId===state.appointment);
  }
  if(state.department)tasks=tasks.filter(t=>t.ownerDepartmentId===state.department||t.issuerDepartmentId===state.department);
  const q=state.query.trim().toLowerCase();
  if(q)tasks=tasks.filter(t=>[t.title,t.taskCode,t.description,t.assignment?.recipientName,t.issuerName,t.departmentName].some(v=>String(v||'').toLowerCase().includes(q)));
  const titles={mine:'Tugasan saya',all:'Semua tugasan',today:'Tugasan hari ini',overdue:'Tugasan lewat'};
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
  ['Aktif','Lewat','Siap'].forEach((label,i)=>{
    const zone=append(el('span','zone'),el('b','',counts[i]),el('span','',label));
    zone.dataset.count=String(counts[i]);
    zone.style.setProperty('--task-count',String(counts[i]));
    strip.append(zone);
  });
  return strip;
}
const orgScreen=window.matchMedia('(min-width:1024px)');
function applyOrgLayout(){
  const container=$('org-list');
  const layout=state.orgView==='auto'?(orgScreen.matches?'chart':'list'):state.orgView;
  const changed=container.dataset.layout!==layout;
  container.dataset.layout=layout;
  if(changed&&layout==='chart')container.querySelectorAll('.org-viewport').forEach(v=>{v.scrollLeft=Math.max(0,(v.scrollWidth-v.clientWidth)/2);});
  container.querySelectorAll('[data-org-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.orgView===state.orgView)));
}
orgScreen.addEventListener('change',applyOrgLayout);
function renderOrg(){
  const org=state.data.org, tasks=state.data.tasks||[];
  const positions=new Map(org.positions.map(p=>[p.positionId,p]));
  const tasksByAppointment=new Map();
  for(const task of tasks){
    const id=task.assignment?.recipientAppointmentId;
    if(id){if(!tasksByAppointment.has(id))tasksByAppointment.set(id,[]);tasksByAppointment.get(id).push(task);}
  }
  const container=$('org-list');
  const oldScroll=new Map([...container.querySelectorAll('.org-viewport')].map(v=>[v.dataset.departmentId,v.scrollLeft]));
  container.replaceChildren();
  const toolbar=el('div','org-toolbar');
  const options=el('div','org-view-options');options.setAttribute('role','group');options.setAttribute('aria-label','Paparan organisasi');
  for(const [mode,label] of [['auto','Auto'],['chart','Carta'],['list','Senarai']]){
    const control=btn(label,'org-view-button',()=>{state.orgView=mode;applyOrgLayout();});
    control.dataset.orgView=mode;options.append(control);
  }
  append(toolbar,options,el('span','small org-chart-hint','Leret melintang untuk melihat carta penuh.'));
  container.append(toolbar);
  let branchSerial=0;
  for(const dept of org.departments){
    const section=el('section','org-dept');
    const nodes=org.nodes.filter(n=>n.departmentId===dept.departmentId).sort((a,b)=>(Number(a.displayOrder)||0)-(Number(b.displayOrder)||0));
    const ids=new Set(nodes.map(n=>n.nodeId));const visited=new Set();
    const childMap=new Map();
    for(const n of nodes){if(!childMap.has(n.parentNodeId))childMap.set(n.parentNodeId,[]);childMap.get(n.parentNodeId).push(n);}
    const appointments=new Map();
    for(const a of org.appointments){if(a.departmentId===dept.departmentId&&!a.vacant&&!appointments.has(a.positionId))appointments.set(a.positionId,a);}
    const officerIds=new Set(nodes.map(n=>appointments.get(n.positionId)?.appointmentId).filter(Boolean));
    const relevant=[...officerIds].flatMap(id=>tasksByAppointment.get(id)||[]);
    const open=relevant.filter(active), overdue=open.filter(t=>t.deadlineHealth==='OVERDUE').length;
    append(section,append(el('div','org-dept-head'),el('h3','',dept.nameMY),el('p','small org-dept-summary',officerIds.size+' pegawai · '+open.length+' aktif · '+overdue+' lewat · '+relevant.filter(done).length+' siap')));
    const viewport=el('div','org-viewport');viewport.dataset.departmentId=String(dept.departmentId);viewport.tabIndex=0;viewport.setAttribute('role','region');viewport.setAttribute('aria-label','Carta '+dept.nameMY);
    const tree=el('ul','org-tree');
    function branch(node){
      if(visited.has(node.nodeId))return null;visited.add(node.nodeId);
      const position=positions.get(node.positionId);
      const appointment=appointments.get(node.positionId);
      const title=position?.titleMY||'Jawatan';
      const name=appointment?(appointment.displayName||'Pegawai'):'Kosong';
      const assigned=appointment?tasksByAppointment.get(appointment.appointmentId)||[]:[];
      const group=el('div','org-card-wrap');
      const b=btn('','org-node',()=>{
        state.query='';$('search').value='';state.department='';$('department').value='';
        navigate('tasks','all');state.appointment=appointment.appointmentId;state.person=appointment.displayName||title;renderTasks();
      });
      b.disabled=!appointment;
      const avatar=el('span','org-avatar',title.slice(0,1).toUpperCase());avatar.setAttribute('aria-hidden','true');
      append(b,append(el('span','org-person'),avatar,append(el('span','org-person-text'),el('strong','',title),el('span','small',name))));
      if(appointment)append(b,statusStrip(assigned),el('span','org-open','Lihat tugasan →'));
      group.append(b);
      const wrap=append(el('li','org-branch'),group);
      const children=el('ul','org-children');
      for(const n of childMap.get(node.nodeId)||[])append(children,branch(n));
      if(children.childElementCount){
        group.classList.add('has-children');
        const key=String(dept.departmentId)+':'+String(node.nodeId);
        children.id='org-children-'+(++branchSerial);
        const toggle=btn('','org-toggle',()=>{
          if(state.orgCollapsed.has(key))state.orgCollapsed.delete(key);else state.orgCollapsed.add(key);
          sync();
        });
        toggle.setAttribute('aria-controls',children.id);
        function sync(){
          const collapsed=state.orgCollapsed.has(key);
          children.hidden=collapsed;
          toggle.textContent=collapsed?'+':'−';
          toggle.setAttribute('aria-expanded',String(!collapsed));
          toggle.setAttribute('aria-label',(collapsed?'Buka ':'Kecilkan ')+'cabang '+title);
        }
        sync();group.append(toggle);wrap.append(children);
      }
      return wrap;
    }
    nodes.filter(n=>!n.parentNodeId||!ids.has(n.parentNodeId)).forEach(n=>append(tree,branch(n)));
    nodes.filter(n=>!visited.has(n.nodeId)).forEach(n=>append(tree,branch(n)));
    if(nodes.length)append(section,append(viewport,tree));
    else append(section,el('p','small','Tiada struktur aktif.'));
    append(container,section);
  }
  if(!org.departments.length)empty(container,'Tiada jabatan aktif.');
  applyOrgLayout();
  if(container.dataset.layout==='chart')container.querySelectorAll('.org-viewport').forEach(v=>{
    v.scrollLeft=oldScroll.has(v.dataset.departmentId)?oldScroll.get(v.dataset.departmentId):Math.max(0,(v.scrollWidth-v.clientWidth)/2);
  });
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
  try{const d=await api('detail',{taskId:id});if(epoch!==state.detailEpoch)return;state.detail=d;renderDetail();loadDetailAttachments(d,epoch);}
  catch(e){if(epoch===state.detailEpoch){$('detail-title').textContent='Tugasan';$('detail-body').replaceChildren();error('detail-error',e.message);}}
}
function section(title){const s=el('section','detail-section');if(title)s.append(el('h3','',title));return s;}
function fact(label,value){return append(el('div','fact'),el('small','',label),el('strong','',value||'—'));}
function labeledField(label,input){const l=el('label','small');l.textContent=label;l.append(input);return l;}
function setBusy(busy){
  state.busy=busy;
  $('detail-body').querySelectorAll('button,input,textarea,select').forEach(n=>{
    if(busy){if(!Object.hasOwn(n.dataset,'wasDisabled'))n.dataset.wasDisabled=String(n.disabled);n.disabled=true;}
    else if(Object.hasOwn(n.dataset,'wasDisabled')){n.disabled=n.dataset.wasDisabled==='true';delete n.dataset.wasDisabled;}
  });
}
async function mutate(action,payload){
  if(state.busy||!state.detail)return;
  const id=state.detail.task.taskId, epoch=state.detailEpoch;error('detail-error','');setBusy(true);
  let written=false;
  try{
    await api(action,{taskId:id,...payload});written=true;toast('Perubahan disimpan.');
    if(epoch===state.detailEpoch&&$('task-dialog').open){const data=await api('detail',{taskId:id});if(epoch===state.detailEpoch){state.detail=data;renderDetail();setBusy(true);loadDetailAttachments(data,epoch);}}
    await load();
  }catch(e){if(epoch===state.detailEpoch){error('detail-error',written?'Perubahan disimpan, tetapi paparan belum diselaraskan. Tutup dan buka semula.':e.message);}if(written)await load();}
  finally{state.busy=false;if(epoch===state.detailEpoch)setBusy(false);}
}

function detailInput(type,value='',maxLength){const n=el(type==='textarea'?'textarea':'input');if(type!=='textarea')n.type=type;else n.rows=4;n.value=value||'';if(maxLength)n.maxLength=maxLength;return n;}
function detailSelect(options,value){const n=el('select');n.replaceChildren(...options.map(x=>new Option(x.label,x.value)));n.value=value||'';return n;}
function detailPanel(body,title,fields,buttonText,onSave){
  body.querySelector('.detail-editor')?.remove();
  const panel=section(title);panel.classList.add('detail-editor');const form=el('form','form-grid');
  append(form,...fields,append(el('div','action-buttons'),btn('Batal','secondary',()=>panel.remove()),Object.assign(el('button','primary',buttonText),{type:'submit'})));
  form.addEventListener('submit',e=>{e.preventDefault();if(!state.busy)onSave();});
  panel.append(form);body.insertBefore(panel,body.children[1]||null);panel.scrollIntoView({block:'nearest',behavior:'smooth'});return panel;
}
function openDelegation(body,d){
  const t=d.task,options=d.delegation?.options||[],broad=d.delegation?.scope==='ALL';
  if(!options.length){error('detail-error','Tiada pegawai yang layak menerima delegasi.');return;}
  const select=detailSelect([{label:broad?'Pilih mana-mana staf PPS':'Pilih pegawai bawahan',value:''},...options.map(x=>({value:x.appointmentId,label:[x.name,x.position,x.department].filter(Boolean).join(' · ')}))],'');select.required=true;
  const note=detailInput('textarea','',500);note.placeholder='Nota delegasi (pilihan)';
  detailPanel(body,'Delegasi tugasan',[el('p','small',(broad?'Pilih mana-mana staf PPS tanpa mengira portfolio atau peringkat jawatan. ':'Pilih pegawai bawahan yang layak. ')+'Penerima baharu akan mengambil alih tugasan. Kemajuan dikekalkan dan penerima perlu mengakui arahan semula. Lampiran sedia ada mungkin memerlukan perkongsian semula.'),labeledField(broad?'Pegawai PPS':'Pegawai bawahan',select),labeledField('Nota',note)],'Delegasi',()=>{
    const option=options.find(x=>x.appointmentId===select.value);if(!option)return;
    if(window.confirm('Delegasikan tugasan kepada '+option.name+'?'))mutate('delegate',{version:t.version,toAppointmentId:select.value,note:note.value});
  });
}
function openEdit(body,d){
  const t=d.task, title=detailInput('text',t.title,200),desc=detailInput('textarea',t.description,4000),date=detailInput('date',t.dueDate),time=detailInput('time',t.dueTime),pr=detailSelect(Object.entries(priority).map(([value,label])=>({value,label})),t.priority||'NORMAL');
  title.required=desc.required=date.required=true;
  const choices=(d.projects||[]).map(x=>({value:x.id,label:x.title+(x.department?' · '+x.department:'')}));
  if(t.relatedProjectId&&!choices.some(x=>x.value===t.relatedProjectId))choices.push({value:t.relatedProjectId,label:d.relatedProjectTitle||t.relatedProjectId});
  const project=detailSelect([{value:'',label:'Tiada kaitan'},...choices],t.relatedProjectId);
  detailPanel(body,'Sunting arahan',[labeledField('Tajuk',title),labeledField('Arahan / keterangan',desc),labeledField('Keutamaan',pr),labeledField('Tarikh akhir',date),labeledField('Masa (pilihan)',time),labeledField('Projek taktikal',project)],'Simpan arahan',()=>{
    if(!title.value.trim()||!desc.value.trim())return error('detail-error','Tajuk dan keterangan diperlukan.');
    mutate('edit',{version:t.version,title:title.value.trim(),description:desc.value.trim(),priority:pr.value,dueDate:date.value,dueTime:time.value,relatedProjectId:project.value});
  });
}
function openReason(body,t,action){
  const reason=detailInput('textarea','',500);reason.required=true;const cancel=action==='cancel';
  detailPanel(body,cancel?'Batal tugasan':'Buka semula tugasan',[labeledField('Sebab',reason)],cancel?'Sahkan pembatalan':'Buka semula',()=>{
    if(!reason.value.trim())return error('detail-error','Sebab diperlukan.');
    if(window.confirm(cancel?'Batal tugasan ini?':'Buka semula tugasan ini?'))mutate(action,{version:t.version,reason:reason.value.trim()});
  });
}
function fileData(file){return new Promise((resolve,reject)=>{const r=new FileReader();r.onerror=()=>reject(new Error('Fail tidak dapat dibaca.'));r.onload=()=>resolve(String(r.result).split(',')[1]);r.readAsDataURL(file);});}
async function loadDetailAttachments(d,epoch){
  if(!d.permissions?.attachmentRead)return;
  try{
    const result=await api('attachments',{taskId:d.task.taskId});
    if(epoch!==state.detailEpoch||state.detail!==d)return;
    d.attachments=result.attachments||[];renderAttachmentList(d);
  }catch(e){if(epoch===state.detailEpoch&&state.detail===d){d.attachmentError=e.message;renderAttachmentList(d);}}
}
function renderAttachmentList(d){
  const box=$('attachment-files');if(!box)return;box.replaceChildren();
  const list=d.attachments||[];
  if(d.attachmentError){box.append(el('p','small','Fail tidak dapat dimuatkan: '+d.attachmentError));return;}
  if(!d.attachments){box.append(el('p','small','Memuatkan fail…'));return;}
  for(const file of list){const url=safeUrl(file.url);if(!url)continue;const a=el('a','link-row',file.fileName||'Fail');a.href=url;a.target='_blank';a.rel='noopener noreferrer';box.append(a);}
  if(!list.length)box.append(el('p','small','Belum ada fail.'));
  const heading=$('attachment-heading');if(heading)heading.textContent='Lampiran ('+((d.links||[]).length+list.length)+')';
}
function renderAttachments(body,d){
  const p=d.permissions||{},ls=section('Lampiran ('+(d.links||[]).length+')');ls.querySelector('h3').id='attachment-heading';
  for(const link of d.links||[]){const url=safeUrl(link.url);if(!url)continue;const a=el('a','link-row',link.title||link.url);a.href=url;a.target='_blank';a.rel='noopener noreferrer';ls.append(a);}
  if(!(d.links||[]).length)ls.append(el('p','small','Belum ada pautan.'));
  if(p.attachmentRead){const files=el('div','attachment-files');files.id='attachment-files';ls.append(files);}
  if(p.attachmentWrite){
    const actions=el('div','action-buttons');
    const linkForm=el('form','form-grid');linkForm.hidden=true;
    const title=detailInput('text','',200),url=detailInput('url','',2000);url.required=true;
    append(linkForm,labeledField('Nama pautan (pilihan)',title),labeledField('URL (Google Drive / OneDrive)',url),Object.assign(el('button','primary','Tambah pautan'),{type:'submit'}));
    linkForm.addEventListener('submit',e=>{e.preventDefault();if(!safeUrl(url.value))return error('detail-error','URL mesti bermula dengan http:// atau https://.');mutate('linkAdd',{title:title.value.trim(),url:url.value.trim()});});
    const file=el('input');file.type='file';file.setAttribute('aria-label','Pilih fail lampiran');file.hidden=true;
    const upload=btn('+ Fail','primary',()=>file.click());
    file.addEventListener('change',async()=>{const f=file.files?.[0];if(!f)return;if(f.size>2*1024*1024||f.size===0){file.value='';return error('detail-error','Fail mesti antara 1 bait hingga 2 MB.');}if(!window.confirm('Muat naik '+f.name+' dan kongsi dengan pemberi, penerima dan PPS?')){file.value='';return;}
      try{const data=await fileData(f);if(state.detail!==d)return;await mutate('attachmentUpload',{fileName:f.name,mimeType:f.type,dataBase64:data});}catch(e){error('detail-error',e.message);}finally{file.value='';}
    });
    append(actions,btn('+ Pautan','secondary',()=>{linkForm.hidden=!linkForm.hidden;}),upload,file);
    append(ls,actions,linkForm,el('p','small','Fail maksimum 2 MB melalui aplikasi. Fail dikongsi mengikut fungsi sedia ada PPS; pautan tidak mengubah kebenaran Drive atau OneDrive.'));
  }
  body.append(ls);if(p.attachmentRead)renderAttachmentList(d);
}
function checklistStats(items){
  const total=items.reduce((sum,item)=>sum+Math.round(num(item.percent)),0);
  const checked=items.filter(item=>item.done);
  return {total,checked:checked.length,progress:Math.min(100,checked.reduce((sum,item)=>sum+Math.round(num(item.percent)),0)),weighted:total>0};
}
function checklistPercentInput(value,label){
  const n=el('input');n.type='number';n.inputMode='numeric';n.min='0';n.max='100';n.step='1';n.value=String(value);n.setAttribute('aria-label',label);return n;
}
function validChecklistPercent(input){
  const value=input.value.trim()===''?0:Number(input.value);
  if(input.validity.badInput||!Number.isFinite(value)||value<0||value>100){error('detail-error','Peratus item mesti antara 0 dan 100.');return null;}
  return Math.round(value);
}
function weightedChecklist(d){
  const t=d.task,p=d.permissions||{},items=d.checklist||[],stats=checklistStats(items),editable=!!p.checklist,bridgeReady=Number(d.bridgeVersion)>=3;
  const cs=section('Senarai semak kemajuan');
  const totals=append(el('div','checklist-summary'),el('span','small',stats.checked+'/'+items.length+' item siap'),el('strong',stats.total===100?'check-total good':'check-total warning','Jumlah: '+stats.total+'%'));
  cs.append(totals);
  if(stats.weighted){append(cs,el('p','small','Kemajuan dikira secara automatik daripada jumlah % item yang ditanda (maksimum 100%).'),bar(t));}
  else if(items.length)cs.append(el('p','small','Tetapkan peratus item untuk mengira kemajuan secara automatik.'));
  if(editable&&!bridgeReady)cs.append(el('p','checklist-warning','Kemas kini backend PPS diperlukan untuk menambah, menyunting peratus atau memadam item. Item sedia ada masih boleh ditanda.'));
  const me=state.data?.org?.me||{};
  for(const item of items){
    const row=el('div','weighted-check-row'+(item.done?' checked':''));
    const checkbox=el('input');checkbox.type='checkbox';checkbox.checked=!!item.done;checkbox.disabled=!editable;checkbox.setAttribute('aria-label','Tandakan '+item.text);
    checkbox.addEventListener('change',()=>{const done=checkbox.checked;checkbox.checked=!!item.done;mutate('checklistSet',{itemId:item.itemId,done});});
    const percent=checklistPercentInput(Math.round(num(item.percent)),'Peratus untuk '+item.text);percent.disabled=!editable||!bridgeReady;
    const percentGroup=append(el('div','check-percent'),percent,el('span','small','%'));
    const desc=append(el('div','check-description'),el('span','check-text',item.text||''));
    if(item.done)desc.append(el('small','small','Siap oleh: '+(item.doneByName||item.doneBy||'—')));
    const controls=el('div','check-controls');
    if(editable&&bridgeReady){
      const save=btn('Simpan %','secondary check-save',()=>{const value=validChecklistPercent(percent);if(value!==null&&value!==Math.round(num(item.percent)))mutate('checklistSet',{itemId:item.itemId,percent:value});});
      save.hidden=true;percent.addEventListener('input',()=>{save.hidden=false;});
      percent.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();save.click();}});
      controls.append(save);
      const canDelete=t.isIssuer||t.isRecipient||me.role==='PPS_ADMIN'||(me.email&&String(item.createdBy||'').toLowerCase()===String(me.email).toLowerCase());
      if(canDelete)controls.append(btn('Padam','check-delete',()=>{if(window.confirm('Padam item checklist ini?'))mutate('checklistDelete',{itemId:item.itemId});}));
    }
    append(row,checkbox,percentGroup,desc,controls.childElementCount?controls:null);cs.append(row);
  }
  if(!items.length)cs.append(el('p','small','Belum ada item checklist.'));
  if(editable&&bridgeReady){
    const input=el('input');input.placeholder='Tambah item checklist';input.maxLength=300;input.setAttribute('aria-label','Item checklist baharu');
    const percent=checklistPercentInput(10,'Peratus item baharu');
    const add=btn('Tambah','primary',()=>{const value=validChecklistPercent(percent);if(input.value.trim()&&value!==null)mutate('checklistAdd',{text:input.value.trim(),percent:value});});
    append(cs,append(el('div','weighted-check-add'),input,append(el('div','check-percent'),percent,el('span','small','%')),add));
  }
  return cs;
}
function renderDetail(){
  const d=state.detail,t=d.task,p=d.permissions||{};const body=$('detail-body');body.replaceChildren();$('detail-title').textContent=t.title||'Tugasan';
  const summary=section('');
  const titlebar=append(el('div','card-top'),el('span','code',t.taskCode||''),badge(t));
  const tags=append(el('div','detail-tags'),el('span','pill',labels[t.status]||t.status||'—'),el('span','pill',priority[t.priority]||t.priority||'—'));
  const actions=el('div','action-buttons detail-top-actions');
  if(p.delegate){const b=btn('Delegasi','primary',()=>openDelegation(body,d));if(!d.delegation?.options?.length){b.disabled=true;b.title='Tiada pegawai yang layak menerima delegasi';}actions.append(b);}
  if(p.edit)actions.append(btn('Sunting arahan','secondary',()=>openEdit(body,d)));
  const people=append(el('div','detail-people'),append(el('div','detail-person'),el('small','','DIKELUARKAN OLEH'),el('strong','',t.issuerName||'—'),el('span','small',t.issuerPosition||'')),el('span','detail-arrow','→'),append(el('div','detail-person'),el('small','','DITUGASKAN KEPADA'),el('strong','',t.assignment?.recipientName||'—'),el('span','small',t.assignment?.recipientPosition||'')));
  append(summary,titlebar,tags,actions,t.description?el('p','detail-description',t.description):null,people,append(el('div','detail-grid'),fact('Tarikh arahan',fmtDate(t.issuedAt)),fact('Tarikh akhir',fmtDate(t.dueDate)+(t.dueTime?' · '+t.dueTime:'')),fact('Kemajuan',num(t.progress)+'%'),fact('Akaun diakui',t.assignment?.acknowledgedAt?'Diakui · '+fmtStamp(t.assignment.acknowledgedAt):'Belum'),fact('Projek taktikal',d.relatedProjectTitle||t.relatedProjectId)),bar(t));body.append(summary);
  if(!d.bridgeVersion)body.append(el('p','small','Fungsi delegasi, sunting arahan dan fail memerlukan kemas kini backend PPS.'));
  if(p.progress||p.complete||p.acknowledge||p.cancel||p.reopen){
    const s=section('Kemas kini kemajuan'),form=el('div','form-grid');const note=el('textarea');note.maxLength=1000;note.placeholder='Catatan kemajuan (pilihan)';note.rows=2;
    if(p.progress&&checklistStats(d.checklist||[]).weighted){form.append(el('p','small','Kemajuan dikemas kini melalui senarai semak di bawah.'),bar(t));}
    else if(p.progress){
      const range=el('input');range.type='range';range.min=0;range.max=99;range.value=Math.min(num(t.progress),99);range.setAttribute('aria-label','Kemajuan baharu');
      const value=el('strong','progress-label',range.value+'%');range.addEventListener('input',()=>value.textContent=range.value+'%');
      append(form,append(el('div','range-row'),range,value),labeledField('Catatan',note),btn('Simpan kemajuan','primary',()=>mutate('progress',{progress:Number(range.value),note:note.value,version:t.version})));
    }
    const row=el('div','action-buttons');
    if(p.acknowledge)row.append(btn('Akui arahan','secondary',()=>mutate('acknowledge',{version:t.version})));
    if(p.complete)row.append(btn('Tandakan selesai','success-button',()=>{if(window.confirm('Tandakan tugasan ini selesai pada 100%?'))mutate('complete',{version:t.version,note:note.value});}));
    if(p.cancel)row.append(btn('Batal tugasan','danger-button',()=>openReason(body,t,'cancel')));
    if(p.reopen)row.append(btn('Buka semula','secondary',()=>openReason(body,t,'reopen')));
    append(form,row);s.append(form);body.append(s);
  }
  body.append(weightedChecklist(d));
  renderAttachments(body,d);
  const comments=section('Perbincangan · '+(d.comments||[]).length);
  for(const c of d.comments||[]){append(comments,append(el('div','comment'),el('strong','',c.authorName||'Pegawai'),el('div','small',fmtStamp(c.createdAt)),el('p','',c.message||'')));}
  if(!(d.comments||[]).length)comments.append(el('p','small','Belum ada komen.'));
  if(p.comment){const input=el('textarea');input.rows=2;input.maxLength=4000;input.placeholder='Tulis komen atau soalan';input.setAttribute('aria-label','Komen baharu');append(comments,append(el('div','form-grid'),input,btn('Hantar komen','primary',()=>{if(input.value.trim())mutate('comment',{message:input.value.trim()});})));}
  body.append(comments);
  const history=section('Sejarah aktiviti');
  for(const c of [...(d.history||[])].reverse()){append(history,append(el('div','comment'),el('strong','',num(c.previousProgress)+'% → '+num(c.newProgress)+'%'),el('div','small',[c.updatedBy,fmtStamp(c.updatedAt)].filter(Boolean).join(' · ')),el('p','',c.updateNote||labels[c.newStatus]||'')));}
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

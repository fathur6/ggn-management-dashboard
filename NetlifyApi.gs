/**
 * Netlify server-to-server bridge. No browser-callable generic RPC.
 * Set NETLIFY_BRIDGE_SECRET to the same random secret as the Netlify Function.
 * Deploy only after staging review; original doGet / HtmlService is unchanged.
 */
let NETLIFY_REQUEST_IDENTITY_ = null;
const NETLIFY_ACTIONS_ = ['bootstrap','detail','acknowledge','progress','complete','checklistAdd','checklistSet','comment','notificationsRead','delegate','edit','cancel','reopen','attachments','attachmentUpload','linkAdd'];
const NETLIFY_UPLOAD_MAX_ = 2 * 1024 * 1024;
const NETLIFY_ENVELOPE_MAX_ = 3 * 1024 * 1024;

function netlifyJson_(payload) {
  return ContentService.createTextOutput(JSON.stringify(jsonSafe_(payload))).setMimeType(ContentService.MimeType.JSON);
}

function netlifyEqual_(a,b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i=0;i<a.length;i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Verify the exact signed UTF-8 body before parsing its trusted claims.
function netlifyAuthenticate_(envelope) {
  const secret = PropertiesService.getScriptProperties().getProperty('NETLIFY_BRIDGE_SECRET');
  if (!secret || secret.length < 32) throw new Error('Bridge not configured');
  if (!envelope || typeof envelope.body !== 'string' || envelope.body.length > NETLIFY_ENVELOPE_MAX_ || !/^[a-f0-9]{64}$/.test(envelope.signature || '')) throw new Error('Invalid envelope');
  const digest = Utilities.computeHmacSha256Signature(envelope.body,secret,Utilities.Charset.UTF_8)
    .map(function(b){return ('0'+((b+256)%256).toString(16)).slice(-2);}).join('');
  if (!netlifyEqual_(digest,envelope.signature)) throw new Error('Invalid signature');
  const body = JSON.parse(envelope.body);
  if (body.v !== 1 || !Number.isSafeInteger(body.ts) || Math.abs(Date.now()-body.ts)>90000 ||
      !/^[a-f0-9]{32}$/.test(body.nonce || '') || NETLIFY_ACTIONS_.indexOf(body.action)===-1) throw new Error('Invalid or expired request');
  if (body.action !== 'attachmentUpload' && envelope.body.length > 20000) throw new Error('Invalid request');
  const email = clean_(body.email).toLowerCase();
  if (!isAllowedEmail_(email)) throw new Error('Invalid identity');
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const cache = CacheService.getScriptCache();
    const key = 'netlify-nonce:' + body.nonce;
    if (cache.get(key)) throw new Error('Repeated request');
    cache.put(key,'1',240);
  } finally { lock.releaseLock(); }
  const ss = openExecutionSpreadsheet_();
  const people = ss.getSheetByName('People');
  const person = people && findPerson_(people,email);
  if (!person || !person.active) throw new Error('Inactive workspace user');
  assertRole_(person.role);
  return {body:body,identity:{email:email,role:person.role}};
}

function netlifyVisibleTask_(view, context) {
  return view.recordState !== 'DRAFT' || view.isIssuer || context.role === 'PPS_ADMIN';
}

function netlifyBootstrap_() {
  const org = getOrganisationBootstrap();
  const context = orgIdentity_();
  const tasks = getOperationalTasks({includeCompleted:true}).tasks.filter(function(t){return netlifyVisibleTask_(t,context);});
  const notifications = getOrganisationalNotifications();
  // No People directory dump; appointments already carry the board's display names.
  return {ok:true,org:{me:org.me,departments:org.departments,positions:org.positions,nodes:org.nodes,appointments:org.appointments},
    tasks:tasks,notifications:notifications.notifications,unread:notifications.unread,updatedAt:now_(),today:isoToday_()};
}

function netlifyTaskContext_(id) {
  const context = orgIdentity_();
  assertOrgReady_(context.ss);
  const record = orgFind_(loadOperationalTasks_(context.ss),'taskId',required_(id,'taskId'));
  if (!record) throw new Error('Tugasan tidak dijumpai.');
  const task = taskView_(record,{email:context.identity.email},{});
  if (!netlifyVisibleTask_(task,context)) throw new Error('Tugasan tidak dijumpai.');
  const active = task.recordState === 'PUBLISHED' && task.status !== 'COMPLETED';
  const writable = context.role !== 'VIEWER';
  const owner = task.isRecipient || context.role === 'PPS_ADMIN';
  const issuer = task.isIssuer || context.role === 'PPS_ADMIN';
  const participant = task.isIssuer || task.isRecipient || context.role === 'PPS_ADMIN';
  // Match the existing comment endpoint: participant or PPS Admin.
  const manager = context.role === 'DEPARTMENT_LEAD' && clean_(task.ownerDepartmentId) === clean_(context.department);
  return {task:task,context:context,permissions:{
    delegate:writable && active && owner && !!task.assignment,
    edit:writable && active && issuer,
    cancel:writable && active && issuer,
    reopen:writable && task.recordState === 'PUBLISHED' && task.status === 'COMPLETED' && context.role === 'PPS_ADMIN',
    attachmentRead:participant,
    attachmentWrite:writable && task.recordState === 'PUBLISHED' && participant,
    progress:writable && active && owner,
    complete:writable && active && owner,
    acknowledge:writable && active && task.isRecipient && !!task.assignment && !task.assignment.acknowledgedAt,
    checklist:writable && active,
    comment:writable && task.recordState === 'PUBLISHED' && (task.isIssuer || task.isRecipient || context.role === 'PPS_ADMIN' || manager)
  }};
}

function netlifyRequire_(allowed) {
  if (!allowed) throw new Error('Anda tidak dibenarkan melakukan tindakan ini.');
}

function netlifyDispatch_(action,payload) {
  payload = payload || {};
  if (action === 'bootstrap') return netlifyBootstrap_();
  if (action === 'notificationsRead') {
    if (!Array.isArray(payload.ids) || !payload.ids.length || payload.ids.length>50 || payload.ids.some(function(id){return typeof id!=='string'||id.length>120;})) throw new Error('Notifikasi tidak sah.');
    return markOrganisationalNotificationsRead(payload.ids);
  }
  const id = required_(payload.taskId,'taskId');
  const access = netlifyTaskContext_(id);
  const p = access.permissions;
  switch(action) {
    case 'detail': {
      const detail = getOperationalTaskDetail(id);
      detail.permissions = p;
      detail.bridgeVersion = 2;
      if (!p.delegate) detail.delegation = {canDelegate:false,options:[]};
      if (!p.attachmentRead) detail.links = [];
      // Project choices include the current project even if it was completed.
      if (p.edit || detail.task.relatedProjectId) {
        const rows = readLegacyProjects_(access.context.ss);
        const related = clean_(detail.task.relatedProjectId);
        detail.relatedProjectTitle = ((rows.filter(function(r){return clean_(r.sourceId) === related;})[0] || {}).title) || '';
        if (p.edit) detail.projects = rows.filter(function(r){
          return r.title && (Number(String(r.progress).replace('%','')) < 100 || clean_(r.sourceId) === related);
        }).map(function(r){return {id:r.sourceId,title:r.title,department:r.department};});
      }
      return detail;
    }
    case 'delegate':
      netlifyRequire_(p.delegate);
      return delegateOperationalTask({taskId:id,expectedVersion:payload.version,toAppointmentId:payload.toAppointmentId,note:clean_(payload.note).slice(0,500)});
    case 'edit': {
      netlifyRequire_(p.edit);
      const title = required_(payload.title,'title');
      const description = required_(payload.description,'description');
      if (title.length>200 || description.length>4000) throw new Error('Tajuk atau keterangan terlalu panjang.');
      const projectId = clean_(payload.relatedProjectId);
      if (projectId && projectId !== clean_(access.task.relatedProjectId) && !readLegacyProjects_(access.context.ss).some(function(r){return clean_(r.sourceId)===projectId;})) throw new Error('Projek tidak sah.');
      return updateOperationalTask({taskId:id,version:payload.version,title:title,description:description,priority:payload.priority,dueDate:payload.dueDate,dueTime:payload.dueTime,relatedProjectId:projectId});
    }
    case 'cancel':
      netlifyRequire_(p.cancel);
      return cancelOperationalTask(id,required_(payload.reason,'reason').slice(0,500),payload.version);
    case 'reopen':
      netlifyRequire_(p.reopen);
      return reopenOperationalTask(id,required_(payload.reason,'reason').slice(0,500),payload.version);
    case 'attachments':
      netlifyRequire_(p.attachmentRead);
      return getTaskAttachments(id);
    case 'linkAdd':
      netlifyRequire_(p.attachmentWrite);
      return addTaskLink({taskId:id,title:clean_(payload.title).slice(0,200),url:payload.url});
    case 'attachmentUpload': {
      netlifyRequire_(p.attachmentWrite);
      const data = payload.dataBase64;
      if (typeof data !== 'string' || !data || data.length > Math.ceil(NETLIFY_UPLOAD_MAX_/3)*4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length%4 !== 0 || (data.length/4*3-(data.endsWith('==')?2:data.endsWith('=')?1:0))>NETLIFY_UPLOAD_MAX_) throw new Error('Saiz fail maksimum 2 MB.');
      const name = required_(payload.fileName,'fileName').slice(0,180);
      const mime = clean_(payload.mimeType).slice(0,120) || 'application/octet-stream';
      return uploadTaskAttachment({taskId:id,fileName:name,mimeType:mime,dataBase64:data});
    }
    case 'acknowledge':
      netlifyRequire_(p.acknowledge);
      return acknowledgeOperationalTask(id,payload.version);
    case 'progress':
      netlifyRequire_(p.progress);
      if (typeof payload.progress !== 'number'||!Number.isInteger(payload.progress)||payload.progress<0||payload.progress>99) throw new Error('Kemajuan mesti antara 0 dan 99.');
      return updateOperationalTaskProgress(id,payload.progress,clean_(payload.note).slice(0,1000),payload.version);
    case 'complete':
      netlifyRequire_(p.complete);
      return completeOperationalTask(id,clean_(payload.note).slice(0,1000),payload.version);
    case 'checklistAdd':
      netlifyRequire_(p.checklist);
      return addChecklistItem({taskId:id,text:payload.text});
    case 'checklistSet':
      netlifyRequire_(p.checklist);
      if (typeof payload.done!=='boolean') throw new Error('Status checklist tidak sah.');
      return setChecklistItem({taskId:id,itemId:payload.itemId,done:payload.done});
    case 'comment':
      netlifyRequire_(p.comment);
      return addOperationalTaskComment(id,payload.message);
    default: throw new Error('Tindakan tidak sah.');
  }
}

function doPost(e) {
  let verified;
  try {
    const raw = e && e.postData && e.postData.contents;
    if (!raw || raw.length>NETLIFY_ENVELOPE_MAX_+4096) throw new Error('Invalid request');
    verified = netlifyAuthenticate_(JSON.parse(raw));
  } catch (err) {
    return netlifyJson_({ok:false,code:'FORBIDDEN',message:'Akses tidak dibenarkan. Hubungi PPS Admin jika akaun anda aktif.'});
  }
  NETLIFY_REQUEST_IDENTITY_ = verified.identity;
  try {
    return netlifyJson_(netlifyDispatch_(verified.body.action,verified.body.payload));
  } catch (err) {
    // Authenticated workspace user; return the existing domain validation message.
    return netlifyJson_({ok:false,code:'ACTION_FAILED',message:clean_(err.message).slice(0,350)||'Tindakan gagal.'});
  } finally {
    NETLIFY_REQUEST_IDENTITY_ = null;
  }
}

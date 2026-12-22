import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHmac} from 'node:crypto';
import vm from 'node:vm';

const source=readFileSync(new URL('../../NetlifyApi.gs',import.meta.url),'utf8');
const secret='mock-only-not-a-real-secret-1234567890';
const now=Date.now();
function harness(role='STAFF',recipient=true) {
  const cache=new Map(), calls=[];
  const context={role,identity:{email:'staff@unisza.edu.my',role},department:'Akademik',ss:{}};
  const task={taskId:'T1',recordState:'PUBLISHED',status:'ONGOING',isIssuer:false,isRecipient:recipient,ownerDepartmentId:'AKD',assignment:{acknowledgedAt:''},version:1};
  const sandbox={
    Utilities:{computeHmacSha256Signature:(body,key)=>Array.from(createHmac('sha256',key).update(body).digest(),x=>x>127?x-256:x),Charset:{UTF_8:'UTF-8'}},
    PropertiesService:{getScriptProperties:()=>({getProperty:()=>secret})},
    CacheService:{getScriptCache:()=>({get:k=>cache.get(k),put:(k,v)=>cache.set(k,v)})},
    LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},
    ContentService:{MimeType:{JSON:'json'},createTextOutput:text=>({setMimeType:()=>JSON.parse(text)})},
    jsonSafe_:x=>x, clean_:x=>String(x??'').trim(), isAllowedEmail_:email=>email.endsWith('@unisza.edu.my'),
    openExecutionSpreadsheet_:()=>({getSheetByName:()=>({})}),findPerson_:()=>({active:true,role}),assertRole_:()=>{},
    orgIdentity_:()=>context,assertOrgReady_:()=>{},loadOperationalTasks_:()=>[task],orgFind_:()=>task,taskView_:t=>t,
    required_:x=>{if(!x)throw Error('required');return x;},getOperationalTaskDetail:()=>({ok:true,task}),
    acknowledgeOperationalTask:()=>({ok:true}),updateOperationalTaskProgress:(...args)=>{calls.push(args);return {ok:true};},
    completeOperationalTask:()=>({ok:true}),addChecklistItem:()=>({ok:true}),setChecklistItem:()=>({ok:true}),
    addOperationalTaskComment:()=>({ok:true}),markOrganisationalNotificationsRead:()=>({ok:true})
  };
  vm.createContext(sandbox);vm.runInContext(source,sandbox);
  let counter=0;
  const envelope=(action,payload={},overrides={})=>{
    const body=JSON.stringify({v:1,ts:now,nonce:String(++counter).padStart(32,'0'),email:context.identity.email,action,payload,...overrides});
    return {body,signature:createHmac('sha256',secret).update(body).digest('hex')};
  };
  const send=e=>sandbox.doPost({postData:{contents:JSON.stringify(e)}});
  return {envelope,send,calls,task};
}
test('unsigned and tampered envelopes are rejected',()=>{
  const h=harness();const e=h.envelope('detail',{taskId:'T1'});e.signature='0'.repeat(64);assert.equal(h.send(e).code,'FORBIDDEN');
});
test('expired and wrong-domain claims are rejected',()=>{
  const h=harness();assert.equal(h.send(h.envelope('detail',{taskId:'T1'},{ts:now-200000})).code,'FORBIDDEN');
  assert.equal(h.send(h.envelope('detail',{taskId:'T1'},{email:'staff@gmail.com'})).code,'FORBIDDEN');
});
test('a signed arbitrary function name is not dispatched',()=>{
  const h=harness();assert.equal(h.send(h.envelope('deletePosition')).code,'FORBIDDEN');
});
test('valid signed request is single-use while nonce is cached',()=>{
  const h=harness();const e=h.envelope('detail',{taskId:'T1'});assert.equal(h.send(e).ok,true);assert.equal(h.send(e).code,'FORBIDDEN');
});
test('recipient may update progress; arguments preserve expected version',()=>{
  const h=harness();assert.equal(h.send(h.envelope('progress',{taskId:'T1',progress:42,version:1,note:'test'})).ok,true);
  assert.deepEqual(h.calls[0],['T1',42,'test',1]);
});
test('unassigned staff and VIEWER cannot update progress',()=>{
  for(const [role,assigned] of [['STAFF',false],['VIEWER',true]]){const h=harness(role,assigned);assert.equal(h.send(h.envelope('progress',{taskId:'T1',progress:42,version:1})).ok,false);assert.equal(h.calls.length,0);}
});
test('PPS admin can update progress; 100% requires completion',()=>{
  const h=harness('PPS_ADMIN',false);assert.equal(h.send(h.envelope('progress',{taskId:'T1',progress:22,version:1})).ok,true);
  assert.equal(h.send(h.envelope('progress',{taskId:'T1',progress:100,version:1})).ok,false);
});
test('VIEWER cannot add checklist entries; unassigned staff cannot comment',()=>{
  const viewer=harness('VIEWER');assert.equal(viewer.send(viewer.envelope('checklistAdd',{taskId:'T1',text:'test'})).ok,false);
  const staff=harness('STAFF',false);assert.equal(staff.send(staff.envelope('comment',{taskId:'T1',message:'test'})).ok,false);
});
test('another officer cannot read a draft',()=>{
  const h=harness('STAFF',false);h.task.recordState='DRAFT';assert.equal(h.send(h.envelope('detail',{taskId:'T1'})).ok,false);
});

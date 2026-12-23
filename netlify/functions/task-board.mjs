import {OAuth2Client} from 'google-auth-library';
import {createHmac,randomBytes} from 'node:crypto';

const verifier = new OAuth2Client();
const actions = new Set(['bootstrap','detail','acknowledge','progress','complete','checklistAdd','checklistSet','checklistDelete','comment','notificationsRead','delegate','edit','cancel','reopen','attachments','attachmentUpload','linkAdd']);
const header = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const reply = (status,body) => new Response(JSON.stringify(body),{status,headers:header});
const fail = (status,message) => reply(status,{ok:false,message});

export default async function handler(request) {
  const clientId = process.env.GOOGLE_WEB_CLIENT_ID;
  const secret = process.env.GGN_BRIDGE_SECRET;
  const gasUrl = process.env.GAS_API_URL;
  const adminUrl = process.env.GGN_ADMIN_URL || 'https://go.ggnpps.workers.dev/task-dashboard';
  if (!clientId || !secret || secret.length<32 || !gasUrl || !/^https:\/\/script\.google\.com\/(?:a\/macros\/unisza\.edu\.my\/|macros\/)s\/[A-Za-z0-9_-]+\/exec$/.test(gasUrl)) {
    return fail(503,'Integrasi belum dikonfigurasi. Hubungi PPS Admin.');
  }
  if (request.method==='GET') return reply(200,{ok:true,clientId,adminUrl});
  if (request.method!=='POST') return fail(405,'Kaedah tidak disokong.');
  const origin = request.headers.get('origin');
  if (origin && origin!==new URL(request.url).origin) return fail(403,'Asal permintaan tidak sah.');
  const token = request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_.-]+)$/)?.[1];
  if (!token || token.length>7000) return fail(401,'Sila log masuk semula.');
  let identity;
  try {
    const ticket=await verifier.verifyIdToken({idToken:token,audience:clientId});
    identity=ticket.getPayload();
    if (!identity || identity.email_verified!==true || identity.hd!=='unisza.edu.my' ||
        typeof identity.email!=='string' || !identity.email.toLowerCase().endsWith('@unisza.edu.my')) {
      return fail(403,'Gunakan akaun Google UniSZA yang sah.');
    }
  } catch {return fail(401,'Sesi tamat atau tidak sah. Sila log masuk semula.');}
  let input;
  try {
    const raw=await request.text();
    if(raw.length>3*1024*1024)return fail(413,'Permintaan terlalu panjang.');
    input=JSON.parse(raw);
    if(!input || !actions.has(input.action) || (input.payload!==undefined &&
        (!input.payload || typeof input.payload!=='object'||Array.isArray(input.payload))))return fail(400,'Tindakan tidak sah.');
    if(input.action!=='attachmentUpload'&&raw.length>10000)return fail(413,'Permintaan terlalu panjang.');
  } catch {return fail(400,'Permintaan tidak sah.');}
  const body=JSON.stringify({v:1,ts:Date.now(),nonce:randomBytes(16).toString('hex'),email:identity.email.toLowerCase(),action:input.action,payload:input.payload||{}});
  const signature=createHmac('sha256',secret).update(body,'utf8').digest('hex');
  // Read-only calls can take longer during Apps Script cold starts. Leave
  // time for token verification and response handling within Netlify's limit.
  const readOnly = ['bootstrap','detail','attachments'].includes(input.action);
  const timeoutMs = readOnly || input.action==='attachmentUpload' ? 50000 : 25000;
  const started = Date.now();
  const diagnostic = (reason,status) => console.warn(JSON.stringify({
    event:'gas_bridge_failure',action:input.action,reason,status,elapsedMs:Date.now()-started,timeoutMs
  }));
  try {
    const response=await fetch(gasUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({body,signature}),redirect:'follow',signal:AbortSignal.timeout(timeoutMs)});
    if (!response.ok) {
      diagnostic('upstream_http',response.status);
      return fail(502,'Pelayan tugasan tidak dapat dihubungi.');
    }
    let result;
    try {result=await response.json();}
    catch(err) {
      // Body reads can also time out; preserve timeout / ambiguous-write handling.
      if(err?.name==='TimeoutError'||err?.name==='AbortError')throw err;
      diagnostic('invalid_json',response.status);
      return fail(502,readOnly?'Respons pelayan tidak sah. Sila cuba muat semula.':'Respons pelayan tidak sah. Semak dahulu sebelum mengulangi perubahan.');
    }
    if (!result || typeof result.ok!=='boolean') {
      diagnostic('invalid_response',response.status);
      return fail(502,readOnly?'Respons pelayan tidak sah. Sila cuba muat semula.':'Respons pelayan tidak sah. Semak dahulu sebelum mengulangi perubahan.');
    }
    return reply(result.ok?200:(result.code==='FORBIDDEN'?403:409),result);
  } catch(err) {
    const timedOut = err?.name==='TimeoutError'||err?.name==='AbortError';
    diagnostic(timedOut?'timeout':'network_error');
    if(readOnly&&timedOut)return fail(504,'Apps Script mengambil masa terlalu lama. Sila cuba semula.');
    return fail(502,readOnly?'Sambungan ke Apps Script gagal. Sila cuba semula.':'Sambungan ke Apps Script gagal. Semak dahulu sebelum mengulangi perubahan.');
  }
}

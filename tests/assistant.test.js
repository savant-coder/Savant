/**
 * Savant AI API tests. Requires TEST_DATABASE_URL pointing to a disposable
 * PostgreSQL database. Gemini calls are mocked; these tests never spend API credits.
 */
require('dotenv').config();
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

if (!process.env.TEST_DATABASE_URL) {
  test('Savant AI integration tests require TEST_DATABASE_URL', { skip: 'Set TEST_DATABASE_URL to a disposable database.' }, () => {});
} else {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.NODE_ENV = 'test';
  process.env.CAPTCHA_TEST_BYPASS = 'true';
  process.env.SESSION_SECRET ||= 'savant-ai-integration-test-secret-at-least-32';
  process.env.ADMIN_EMAILS = '';
  delete process.env.EMAIL_USER;
  delete process.env.EMAIL_APP_PASSWORD;
  delete process.env.BREVO_API_KEY;

  const { app,pool }=require('../server');
  const { migrate }=require('../src/db');
  const { setProviderForTests,AIServiceError }=require('../services/ai');
  const config=require('../src/config');
  const cryptoId=crypto.randomUUID().slice(0,8);
  const password='SavantTest!12345', captcha='test-captcha-pass';
  const emails=[],clients=[];
  let server,base;
  before(async()=>{await migrate();server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));base='http://127.0.0.1:'+server.address().port;});
  after(async()=>{if(emails.length)await pool.query('delete from public.users where email=any($1)',[emails]);server?.closeAllConnections?.();if(server)await new Promise(r=>server.close(r));await pool.end();});
  function client(){let cookie='';const call=async(method,path,body)=>{const r=await fetch(base+path,{method,headers:{'content-type':'application/json',origin:base,...(cookie?{cookie}:{})},body:body===undefined?undefined:JSON.stringify(body)});const c=r.headers.get('set-cookie');if(c)cookie=c.split(';')[0];return{status:r.status,data:await r.json().catch(()=>({}))};};call.cookie=()=>cookie;clients.push(call);return call;}
  async function user(label){const c=client(),email='ai-'+label+'-'+cryptoId+'@example.test';emails.push(email);const reg=await c('POST','/api/auth/register',{name:'AI Test User',email,college:'Test College',course:'BA',city:'Pune',password,confirmPassword:password,captchaToken:captcha});assert.equal(reg.status,202,JSON.stringify(reg.data));const verified=await c('POST','/api/auth/verify-email',{email,code:reg.data.devCode});assert.equal(verified.status,201,JSON.stringify(verified.data));return c;}
  test('assistant endpoints require auth and isolate conversation ownership',async()=>{
    const anonymous=client();assert.equal((await anonymous('GET','/api/assistant/conversations')).status,401);
    const a=await user('owner'),b=await user('other'),made=await a('POST','/api/assistant/conversations',{});
    assert.equal(made.status,201);const id=made.data.conversation.id;
    assert.equal((await b('GET','/api/assistant/conversations/'+id)).status,404);
    assert.equal((await b('DELETE','/api/assistant/conversations/'+id)).status,404);
    assert.equal((await a('GET','/api/assistant/conversations/'+id)).status,200);
    assert.equal((await a('DELETE','/api/assistant/conversations/'+id)).status,200);
  });
  test('mocked provider reply persists and a retry with the same request ID is idempotent',async()=>{
    const c=await user('persist'),made=await c('POST','/api/assistant/conversations',{}),id=made.data.conversation.id,requestId=crypto.randomUUID();
    let calls=0;setProviderForTests({async generateTurn(){calls++;return{text:'Here is a safe answer.',functionCall:null};},async finishTurn(){throw new Error('not used');}});
    const body={content:'How do I explore opportunities?',requestId};
    const first=await c('POST',`/api/assistant/conversations/${id}/messages`,body),again=await c('POST',`/api/assistant/conversations/${id}/messages`,body);
    assert.equal(first.status,200,JSON.stringify(first.data));assert.equal(again.status,200);assert.equal(calls,1);
    const history=await c('GET',`/api/assistant/conversations/${id}`);assert.deepEqual(history.data.messages.map(x=>x.role),['user','assistant']);assert.equal(history.data.messages[1].content,'Here is a safe answer.');
  });
  test('invalid tool names are rejected and provider errors are safely surfaced',async()=>{
    const c=await user('errors'),made=await c('POST','/api/assistant/conversations',{}),id=made.data.conversation.id;
    setProviderForTests({async generateTurn(){return{text:'',functionCall:{name:'arbitrary_sql',args:{query:'select 1'}}};},async finishTurn(){return{text:'should not run'};}});
    const invalid=await c('POST',`/api/assistant/conversations/${id}/messages`,{content:'Find my things',requestId:crypto.randomUUID()});
    assert.equal(invalid.status,400);assert.equal(invalid.data.code,'INVALID_TOOL_CALL');
    setProviderForTests({async generateTurn(){throw new AIServiceError('safe temporary failure','UPSTREAM');},async finishTurn(){}});
    const failed=await c('POST',`/api/assistant/conversations/${id}/messages`,{content:'General Savant help please',requestId:crypto.randomUUID()});
    assert.equal(failed.status,503);assert.doesNotMatch(JSON.stringify(failed.data),/select 1|api[_ -]?key/i);
  });
  test('per-user message limit is enforced',async()=>{
    const c=await user('limit'),made=await c('POST','/api/assistant/conversations',{}),id=made.data.conversation.id;
    setProviderForTests({async generateTurn(){return{text:'ok',functionCall:null};},async finishTurn(){}});
    let last;
    for(let i=0;i<16;i++)last=await c('POST',`/api/assistant/conversations/${id}/messages`,{content:'A short help request',requestId:crypto.randomUUID()});
    assert.equal(last.status,429);
  });
  test('private UPI and QR are owner-only except for the accepted arrangement payer',async()=>{
    const emailStart=emails.length;
    const payer=await user('payer'),payee=await user('payee'),other=await user('outsider');
    const payerEmail=emails[emailStart],payeeEmail=emails[emailStart+1];
    const users=await pool.query('select id,email from public.users where email=any($1)',[[payerEmail,payeeEmail]]);
    const payerId=users.rows.find(x=>x.email===payerEmail).id,payeeId=users.rows.find(x=>x.email===payeeEmail).id;
    const listing=await pool.query("insert into public.gigs(owner_id,title,category,budget,location,description,status) values($1,'Audit fixture','Tutoring',100,'Pune','Disposable payment privacy fixture','Open') returning id",[payeeId]);
    const request=await pool.query("insert into public.proposals(user_id,target_id,target_kind,message,detail,status) values($1,$2,'gigs','Please consider me','Test request','Pending') returning id",[payerId,listing.rows[0].id]);
    const accepted=await payee('PATCH',`/api/requests/proposals/${request.rows[0].id}`,{status:'Accepted'});
    assert.equal(accepted.status,200,JSON.stringify(accepted.data));
    const arrangement=await pool.query("select id from public.payment_arrangements where request_source='proposals' and request_id=$1 and payer_id=$2 and payee_id=$3",[request.rows[0].id,payerId,payeeId]);
    assert.equal(arrangement.rowCount,1,'accepted request creates the payer/payee-bound arrangement');
    const arrangementId=arrangement.rows[0].id,qr=Buffer.from([137,80,78,71,13,10,26,10]);
    await pool.query('insert into public.payment_profiles(user_id,upi_id,qr_bytes,qr_mime) values($1,$2,$3,$4)',[payeeId,'payee@bank',qr,'image/png']);
    const ownerDetails=await payee('GET','/api/account/payment-details');
    assert.equal(ownerDetails.data.details.upi_id,'payee@bank');
    const payerDetails=await payer('GET',`/api/payments/${arrangementId}/details`);
    assert.equal(payerDetails.status,200);assert.equal(payerDetails.data.details.upi_id,'payee@bank');
    const raw=async(call,path)=>fetch(base+path,{headers:{origin:base,cookie:call.cookie()}});
    const ownQr=await raw(payee,`/api/account/payment-details/qr`),payerQr=await raw(payer,`/api/payments/${arrangementId}/qr`);
    assert.equal(ownQr.status,200);assert.deepEqual(Buffer.from(await ownQr.arrayBuffer()),qr);
    assert.equal(payerQr.status,200);assert.deepEqual(Buffer.from(await payerQr.arrayBuffer()),qr);
    assert.equal((await payer('GET','/api/account/payment-details')).data.details.upi_id||'', '');
    assert.equal((await payee('GET',`/api/payments/${arrangementId}/details`)).status,403,'recipient cannot use the payer-only arrangement endpoint');
    assert.equal((await other('GET',`/api/payments/${arrangementId}/details`)).status,404,'unrelated user cannot access arrangement details');
    assert.equal((await raw(other,`/api/payments/${arrangementId}/qr`)).status,404,'unrelated user cannot access QR');
    await pool.query("update public.proposals set status='Declined' where id=$1",[request.rows[0].id]);
    assert.equal((await payer('GET',`/api/payments/${arrangementId}/details`)).status,404,'payer access ends if the source request is no longer accepted');
    assert.equal((await raw(payer,`/api/payments/${arrangementId}/qr`)).status,404,'QR access also requires the source request to remain accepted');
  });
  test('complaint preparation creates a draft and does not submit a complaint',async()=>{
    const c=await user('complaint'),made=await c('POST','/api/assistant/conversations',{}),id=made.data.conversation.id;
    const before=await pool.query('select count(*)::int n from public.complaints where user_id=(select id from public.users where email=$1)',[emails.at(-1)]);
    setProviderForTests({async generateTurn(){return{text:'',functionCall:{name:'prepare_complaint',args:{category:'Technical issue',subject:'Need help',description:'The page is not loading.'}}};},async finishTurn(){return{text:'Review and submit this draft if you want support to receive it.'};}});
    const requestId=crypto.randomUUID();
    const body={content:'I want to report an issue',requestId};
    const response=await c('POST',`/api/assistant/conversations/${id}/messages`,body);
    assert.equal(response.status,200,JSON.stringify(response.data));assert.ok(response.data.pendingAction);
    const after=await pool.query('select count(*)::int n from public.complaints where user_id=(select id from public.users where email=$1)',[emails.at(-1)]);
    assert.equal(after.rows[0].n,before.rows[0].n,'drafting must not file a complaint');
    const messageId=response.data.message.id;
    assert.equal((await c('PATCH',`/api/assistant/conversations/${id}/messages/${messageId}/action`,{dismissPendingAction:false})).status,400,'cancellation requires an explicit confirmation payload');
    assert.ok((await c('GET',`/api/assistant/conversations/${id}`)).data.messages[1].metadata.pendingAction,'invalid cancellation leaves the reviewable draft intact');
    assert.equal((await c('PATCH',`/api/assistant/conversations/${id}/messages/${messageId}/action`,{dismissPendingAction:true})).status,200);
    const replay=await c('POST',`/api/assistant/conversations/${id}/messages`,body);
    assert.equal(replay.status,200);assert.equal(replay.data.pendingAction,undefined);
    assert.equal(replay.data.message.metadata.pendingAction,undefined,'cancelled draft cannot be restored by idempotent replay');
    const persisted=await c('GET',`/api/assistant/conversations/${id}`);
    assert.equal(persisted.data.messages[1].metadata.pendingAction,undefined);
    const afterCancel=await pool.query('select count(*)::int n from public.complaints where user_id=(select id from public.users where email=$1)',[emails.at(-1)]);
    assert.equal(afterCancel.rows[0].n,before.rows[0].n,'cancelling must leave no submitted complaint');
  });
}

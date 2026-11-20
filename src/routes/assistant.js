const express = require('express');
const crypto = require('node:crypto');
const { pool, withTransaction } = require('../db');
const { asyncRoute, HttpError, rateLimit } = require('../middleware');
const { generateTurn, finishTurn, AIServiceError } = require('../../services/ai');
const { declarations, executeTool, ToolRegistryError, SYSTEM_INSTRUCTION } = require('../../services/ai/tools');

const router = express.Router();
const sendLimiter = rateLimit({windowMs:15*60*1000,max:15,key:req=>'assistant:'+req.user.id,message:'Savant AI is getting a lot of requests from your account. Try again in a few minutes.'});
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function validId(id){if(!UUID.test(String(id||'')))throw new HttpError(400,'Invalid conversation ID.');}
function integer(value,fallback,min,max){const n=Number.parseInt(value,10);return Number.isFinite(n)?Math.min(max,Math.max(min,n)):fallback;}
function hasSecrets(text){
  return /\b(?:password|passcode|otp|one[- ]time code|upi\s*pin|card\s*pin|cvv|cvc|api\s*key|session\s*token)\b\s*(?::|=|is)?\s*\S+/i.test(text)
    || /\b\d{13,19}\b/.test(text) || /\b\d{6}\b/.test(text);
}
function conversation(row){return {id:row.id,title:row.title,createdAt:row.created_at,updatedAt:row.updated_at};}
function message(row){return {id:String(row.id),role:row.role,content:row.content,metadata:row.metadata||{},createdAt:row.created_at};}
function safeText(text){return String(text||'').trim().slice(0,4000);}
async function ownedConversation(id,userId,client=pool){const r=await client.query('select * from public.ai_conversations where id=$1 and user_id=$2',[id,userId]);if(!r.rows[0])throw new HttpError(404,'Conversation not found.');return r.rows[0];}

router.get('/conversations',asyncRoute(async(req,res)=>{
  const limit=integer(req.query.limit,20,1,50),before=req.query.before;
  let r;
  if(before){
    const date=new Date(String(before));
    if(Number.isNaN(date.valueOf()))throw new HttpError(400,'Invalid conversation cursor.');
    r=await pool.query('select id,title,created_at,updated_at from public.ai_conversations where user_id=$1 and created_at<$2 order by created_at desc,id desc limit $3',[req.user.id,date,limit+1]);
  }else r=await pool.query('select id,title,created_at,updated_at from public.ai_conversations where user_id=$1 order by created_at desc,id desc limit $2',[req.user.id,limit+1]);
  const hasMore=r.rows.length>limit,items=r.rows.slice(0,limit);
  res.json({conversations:items.map(conversation),hasMore,nextCursor:hasMore?items[items.length-1].created_at:null});
}));
router.post('/conversations',asyncRoute(async(req,res)=>{
  const title=String(req.body&&req.body.title||'').replace(/\s+/g,' ').trim().slice(0,100)||'New conversation';
  const r=await pool.query('insert into public.ai_conversations(user_id,title) values($1,$2) returning id,title,created_at,updated_at',[req.user.id,title]);
  res.status(201).json({conversation:conversation(r.rows[0]),messages:[]});
}));
router.get('/conversations/:id',asyncRoute(async(req,res)=>{
  validId(req.params.id);
  const c=await ownedConversation(req.params.id,req.user.id);
  const r=await pool.query('select id,role,content,metadata,created_at from public.ai_messages where conversation_id=$1 order by id desc limit 31',[c.id]);
  const hasMore=r.rows.length>30,items=r.rows.slice(0,30).reverse();
  res.json({conversation:conversation(c),messages:items.map(message),hasMore,olderCursor:hasMore?String(items[0].id):null});
}));
router.get('/conversations/:id/messages',asyncRoute(async(req,res)=>{
  validId(req.params.id);await ownedConversation(req.params.id,req.user.id);
  const limit=integer(req.query.limit,30,1,50),before=String(req.query.before||'');
  if(before&&!/^\d{1,20}$/.test(before))throw new HttpError(400,'Invalid message cursor.');
  const q=before
    ? await pool.query('select id,role,content,metadata,created_at from public.ai_messages where conversation_id=$1 and id<$2 order by id desc limit $3',[req.params.id,before,limit+1])
    : await pool.query('select id,role,content,metadata,created_at from public.ai_messages where conversation_id=$1 order by id desc limit $2',[req.params.id,limit+1]);
  const hasMore=q.rows.length>limit,items=q.rows.slice(0,limit).reverse();
  res.json({messages:items.map(message),hasMore,olderCursor:hasMore?String(items[0].id):null});
}));
router.patch('/conversations/:id/messages/:messageId/action',asyncRoute(async(req,res)=>{
  validId(req.params.id);
  if(!/^\d{1,20}$/.test(String(req.params.messageId)))throw new HttpError(400,'Invalid message ID.');
  if(!req.body||req.body.dismissPendingAction!==true)throw new HttpError(400,'Confirm that you want to cancel this draft.');
  await withTransaction(async client=>{
    await ownedConversation(req.params.id,req.user.id,client);
    const q=await client.query("update public.ai_messages set metadata=metadata-'pendingAction' where id=$1 and conversation_id=$2 and role='assistant' and metadata ? 'pendingAction' returning id",[req.params.messageId,req.params.id]);
    if(!q.rowCount)throw new HttpError(404,'Complaint draft not found.');
    // Clear the idempotent turn response as well, so a replay cannot restore a cancelled action.
    await client.query("update public.ai_turns set result=jsonb_set(result-'pendingAction','{message,metadata}',coalesce(result#>'{message,metadata}','{}'::jsonb)-'pendingAction',true),updated_at=now() where conversation_id=$1 and result#>>'{message,id}'=$2",[req.params.id,req.params.messageId]);
  });
  res.json({ok:true});
}));
router.delete('/conversations/:id',asyncRoute(async(req,res)=>{
  validId(req.params.id);
  const q=await pool.query('delete from public.ai_conversations where id=$1 and user_id=$2 returning id',[req.params.id,req.user.id]);
  if(!q.rowCount)throw new HttpError(404,'Conversation not found.');
  res.json({ok:true});
}));

router.post('/conversations/:id/messages',sendLimiter,asyncRoute(async(req,res)=>{
  validId(req.params.id);
  const content=typeof (req.body&&req.body.content)==='string'?req.body.content.trim():'';
  const requestId=String(req.body&&req.body.requestId||'');
  if(!content||content.length>2000)throw new HttpError(400,'Write a message between 1 and 2,000 characters.');
  if(hasSecrets(content))throw new HttpError(400,'Please remove passwords, one-time codes, banking credentials, card numbers, and API keys before sending.');
  if(!UUID.test(requestId))throw new HttpError(400,'Refresh the chat and try again.');

  const claim=await withTransaction(async client=>{
    const q=await client.query('select id,title,busy_until from public.ai_conversations where id=$1 and user_id=$2 for update',[req.params.id,req.user.id]);
    const c=q.rows[0];if(!c)throw new HttpError(404,'Conversation not found.');
    const existing=await client.query('select status,result,updated_at from public.ai_turns where conversation_id=$1 and request_id=$2 for update',[c.id,requestId]);
    if(existing.rows[0]&&existing.rows[0].status==='done')return {done:true,result:existing.rows[0].result};
    if(c.busy_until&&new Date(c.busy_until)>new Date())throw new HttpError(409,'A reply is already being prepared in this conversation.');
    if(existing.rows[0]&&existing.rows[0].status==='processing'&&Date.now()-new Date(existing.rows[0].updated_at||0).valueOf()<120000)throw new HttpError(409,'That message is already being processed.');
    if(existing.rows[0])await client.query("update public.ai_turns set status='processing',result=null,updated_at=now() where conversation_id=$1 and request_id=$2",[c.id,requestId]);
    else await client.query("insert into public.ai_turns(conversation_id,user_id,request_id,status) values($1,$2,$3,'processing')",[c.id,req.user.id,requestId]);
    await client.query("update public.ai_conversations set busy_until=now()+interval '2 minutes',updated_at=now() where id=$1",[c.id]);
    return {done:false,conversation:c};
  });
  if(claim.done)return res.json(claim.result);

  const c=claim.conversation;
  try{
    const h=await pool.query('select role,content from public.ai_messages where conversation_id=$1 order by id desc limit 12',[c.id]);
    const history=h.rows.reverse().map(x=>({role:x.role,content:x.content}));
    const generated=await generateTurn({history,userMessage:content,systemInstruction:SYSTEM_INSTRUCTION,toolDeclarations:declarations});
    let answer=safeText(generated.text),metadata={};
    if(generated.functionCall){
      const call=generated.functionCall;
      if(!call||typeof call.name!=='string'||!call.args||typeof call.args!=='object'||Array.isArray(call.args))throw new ToolRegistryError('The assistant returned an invalid tool call.');
      const result=await executeTool(call.name,call.args,req.user.id);
      if(result&&result.pendingAction)metadata.pendingAction=result.pendingAction;
      const final=await finishTurn({history,userMessage:content,modelContent:generated.modelContent,functionName:call.name,functionResult:result,systemInstruction:SYSTEM_INSTRUCTION});
      answer=safeText(final.text);
    }
    if(!answer)answer='I’m here to help. Could you rephrase that?';
    const saved=await withTransaction(async client=>{
      const u=await client.query('select id from public.ai_conversations where id=$1 and user_id=$2 for update',[c.id,req.user.id]);
      if(!u.rowCount)throw new HttpError(404,'Conversation not found.');
      await client.query('insert into public.ai_messages(conversation_id,role,content,metadata) values($1,$2,$3,$4)',[c.id,'user',content,{}]);
      const a=await client.query('insert into public.ai_messages(conversation_id,role,content,metadata) values($1,$2,$3,$4) returning id,role,content,metadata,created_at',[c.id,'assistant',answer,metadata]);
      const item=message(a.rows[0]);
      const result={message:item,conversationId:c.id,pendingAction:metadata.pendingAction||null};
      await client.query("update public.ai_turns set status='done',result=$3,updated_at=now() where conversation_id=$1 and request_id=$2",[c.id,requestId,result]);
      await client.query('update public.ai_conversations set busy_until=null,title=case when title=\'New conversation\' then $2 else title end,updated_at=now() where id=$1',[c.id,content.replace(/\s+/g,' ').slice(0,100)]);
      return result;
    });
    res.json(saved);
  }catch(error){
    await withTransaction(async client=>{
      await client.query("update public.ai_turns set status='failed',updated_at=now() where conversation_id=$1 and request_id=$2",[c.id,requestId]).catch(()=>{});
      await client.query('update public.ai_conversations set busy_until=null where id=$1 and user_id=$2',[c.id,req.user.id]).catch(()=>{});
    }).catch(()=>{});
    if(error instanceof ToolRegistryError)return res.status(error.status||400).json({error:error.message,code:'INVALID_TOOL_CALL'});
    if(error instanceof AIServiceError)return res.status(error.status||503).json({error:error.message,code:error.code});
    throw error;
  }
}));

module.exports=router;

import { get, post, del, patch } from './api.js';

const STORAGE='savant-ai-active:';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const htmlEscape=esc;

export function activeConversation(userId){try{return localStorage.getItem(STORAGE+userId)||'';}catch{return '';}}
export function setActiveConversation(userId,id){try{localStorage.setItem(STORAGE+userId,id);}catch{}}
export async function listConversations(options={}){const q=new URLSearchParams();q.set('limit',String(options.limit||20));if(options.before)q.set('before',options.before);return get('/api/assistant/conversations?'+q.toString());}
export async function createConversation(userId){const r=await post('/api/assistant/conversations',{});setActiveConversation(userId,r.conversation.id);return r;}
export async function loadConversation(id){return get('/api/assistant/conversations/'+encodeURIComponent(id));}
export async function loadOlderMessages(id,before){return get('/api/assistant/conversations/'+encodeURIComponent(id)+'/messages?limit=30&before='+encodeURIComponent(before));}
export async function sendAssistantMessage(id,content,requestId=crypto.randomUUID()){return post('/api/assistant/conversations/'+encodeURIComponent(id)+'/messages',{content,requestId});}
export async function deleteConversation(id){return del('/api/assistant/conversations/'+encodeURIComponent(id));}
export async function cancelPendingAction(conversationId,messageId){return patch('/api/assistant/conversations/'+encodeURIComponent(conversationId)+'/messages/'+encodeURIComponent(messageId)+'/action',{dismissPendingAction:true});}

export function renderMessages(messages){
  const actions={};
  if(!messages?.length)return '<div class="ai-empty"><div class="ai-empty-mark">✦</div><h3>What can I help you with?</h3><p>I can answer questions about Savant and look up your own applications, requests, and payment statuses.</p></div>';
  return messages.map(m=>{
    const pending=m.metadata&&m.metadata.pendingAction;
    let card='';
    if(pending&&pending.type==='complaint'){
      actions[String(m.id)]=pending;
      card='<section class="ai-confirm-card"><strong>Review before submitting</strong><dl><dt>Category</dt><dd>'+esc(pending.category)+'</dd><dt>Subject</dt><dd>'+esc(pending.subject)+'</dd><dt>Details</dt><dd>'+esc(pending.description).replace(/\n/g,'<br>')+'</dd>'+(pending.paymentArrangementId?'<dt>Related payment</dt><dd>'+esc(pending.paymentArrangementId)+'</dd>':'')+'</dl><p>Submit this complaint to Savant support?</p><div class="row"><button class="btn btn-primary btn-sm" data-ai-confirm="'+esc(m.id)+'">Submit complaint</button><button class="btn btn-sm" data-ai-cancel="'+esc(m.id)+'">Cancel</button></div><div class="ai-action-status small" role="status"></div></section>';
    }
    return '<article class="ai-message '+(m.role==='user'?'from-user':'from-assistant')+'" data-message-id="'+esc(m.id)+'"><div class="ai-message-label">'+(m.role==='user'?'You':'Savant AI')+'</div><div class="ai-message-body">'+esc(m.content).replace(/\n/g,'<br>')+'</div>'+card+'</article>';
  }).join('');
}
export function attachPendingActionHandlers(root,conversationId,onChange=()=>{}){
  if(root.dataset.aiActionsBound)return;root.dataset.aiActionsBound='1';
  root.addEventListener('click',async event=>{
    const cancel=event.target.closest('[data-ai-cancel]');
    const confirm=event.target.closest('[data-ai-confirm]');
    if(!cancel&&!confirm)return;
    const button=cancel||confirm,id=button.dataset.aiCancel||button.dataset.aiConfirm,card=button.closest('.ai-confirm-card'),status=card?.querySelector('.ai-action-status');
    const msg=root.querySelector('[data-message-id="'+CSS.escape(id)+'"]');
    const action=msg&&root.__aiPendingActions&&root.__aiPendingActions[id];
    if(!action||!card)return;
    card.querySelectorAll('button').forEach(b=>b.disabled=true);
    if(cancel){
      try{await cancelPendingAction(typeof conversationId==='function'?conversationId():conversationId,id);status.textContent='Draft cancelled.';card.querySelectorAll('button').forEach(b=>b.remove());delete root.__aiPendingActions[id];}
      catch(error){status.textContent=error.message;card.querySelectorAll('button').forEach(b=>b.disabled=false);}
      return;
    }
    status.textContent='Submitting…';
    try{
      const result=await post('/api/complaints',{category:action.category,subject:action.subject,description:action.description,paymentArrangementId:action.paymentArrangementId||null,idempotencyKey:action.idempotencyKey});
      status.textContent='Complaint submitted: '+result.complaint.reference+'. Support will review your case.';
      card.querySelectorAll('button').forEach(b=>b.remove());delete root.__aiPendingActions[id];onChange(result);
    }catch(error){status.textContent=error.message||'The complaint was not submitted. Please try again.';card.querySelectorAll('button').forEach(b=>b.disabled=false);}
  });
}
export function drawMessages(root,messages){
  root.__aiPendingActions=Object.fromEntries((messages||[]).filter(m=>m.metadata?.pendingAction).map(m=>[String(m.id),m.metadata.pendingAction]));
  root.innerHTML=renderMessages(messages);
  root.scrollTop=root.scrollHeight;
}

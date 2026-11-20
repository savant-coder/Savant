import { get, post, del } from './api.js';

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

export function renderMessages(messages){
  if(!messages?.length)return '<div class="ai-empty"><div class="ai-empty-mark">✦</div><h3>What can I help you with?</h3><p>Ask me about Savant, finding opportunities, competitions, tutors, studying, productivity, or student life. I’ll be clear when I cannot access live account information.</p></div>';
  return messages.map(m=>'<article class="ai-message '+(m.role==='user'?'from-user':'from-assistant')+'" data-message-id="'+esc(m.id)+'"><div class="ai-message-label">'+(m.role==='user'?'You':'Savant AI')+'</div><div class="ai-message-body">'+esc(m.content).replace(/\n/g,'<br>')+'</div></article>').join('');
}
export function attachPendingActionHandlers(){/* Presentation mode is read-only: no action handlers. */}
export function drawMessages(root,messages){
  root.innerHTML=renderMessages(messages);
  root.scrollTop=root.scrollHeight;
}

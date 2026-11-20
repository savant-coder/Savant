import { state } from './core/state.js';
import { get } from './core/api.js';
import { activeConversation,setActiveConversation,listConversations,createConversation,loadConversation,sendAssistantMessage,drawMessages,attachPendingActionHandlers } from './core/assistant.js';

export function mountAssistantWidget(){
  if(!state.user||document.getElementById('ai-widget-root'))return;
  const root=document.createElement('div');root.id='ai-widget-root';
  root.innerHTML='<button class="ai-widget-launch" type="button" aria-label="Open Savant AI">✦ <span>Ask Savant AI</span></button><section class="ai-widget-panel" hidden aria-label="Savant AI chat"><header><div><b>Savant AI</b><small>Private help for your Savant account</small></div><div><a href="#/assistant" class="btn btn-sm">Full chat</a><button type="button" class="btn btn-icon btn-sm" data-ai-widget-close aria-label="Close">×</button></div></header><div class="ai-chat-messages" data-ai-widget-messages aria-live="polite"></div><div class="ai-error" data-ai-widget-error role="alert" hidden></div><form data-ai-widget-form class="ai-composer"><textarea name="content" rows="2" maxlength="2000" placeholder="Ask Savant AI…" required></textarea><button class="btn btn-primary" type="submit">Send</button></form></section>';
  document.body.append(root);
  const panel=root.querySelector('.ai-widget-panel'),messages=root.querySelector('[data-ai-widget-messages]'),form=root.querySelector('form'),error=root.querySelector('[data-ai-widget-error]'),input=form.elements.content;
  let current='',busy=false,pendingTurn=null;
  const open=async()=>{panel.hidden=false;root.querySelector('.ai-widget-launch').setAttribute('aria-expanded','true');try{
    const stored=activeConversation(state.user.id);if(stored&&stored!==current)current=stored;
    if(current){try{await get('/api/assistant/conversations/'+encodeURIComponent(current));}catch{current='';}}
    if(!current){const list=await listConversations({limit:1});current=list.conversations[0]?.id||'';if(!current){const made=await createConversation(state.user.id);current=made.conversation.id;}}
    setActiveConversation(state.user.id,current);const r=await loadConversation(current);drawMessages(messages,r.messages||[]);
  }catch(e){error.textContent=e.message||'Savant AI is unavailable.';error.hidden=false;}input.focus();};
  root.querySelector('.ai-widget-launch').addEventListener('click',open);
  root.querySelector('[data-ai-widget-close]').addEventListener('click',()=>{panel.hidden=true;});
  attachPendingActionHandlers(messages,()=>current);
  form.addEventListener('submit',async e=>{e.preventDefault();const content=input.value.trim();if(!content||busy)return;busy=true;error.hidden=true;form.querySelector('button').disabled=true;
    messages.insertAdjacentHTML('beforeend','<div class="ai-typing" role="status">Savant AI is thinking…</div>');
    if(!pendingTurn||pendingTurn.conversationId!==current||pendingTurn.content!==content)pendingTurn={conversationId:current,content,requestId:crypto.randomUUID()};
    try{await sendAssistantMessage(current,content,pendingTurn.requestId);pendingTurn=null;const r=await loadConversation(current);drawMessages(messages,r.messages||[]);input.value='';}
    catch(err){error.textContent=err.message||'Savant AI is unavailable. Please try again.';error.hidden=false;const r=await loadConversation(current).catch(()=>null);if(r)drawMessages(messages,r.messages||[]);}
    finally{busy=false;form.querySelector('button').disabled=false;input.focus();}
  });
}

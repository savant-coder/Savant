import { $, esc } from '../core/dom.js';
import { get } from '../core/api.js';
import { state } from '../core/state.js';
import {
  activeConversation, setActiveConversation, listConversations, createConversation,
  loadConversation, loadOlderMessages, sendAssistantMessage, deleteConversation,
  drawMessages, attachPendingActionHandlers, htmlEscape
} from '../core/assistant.js';

const PROMPTS=['What is Savant and how do I use it?','How can I find student opportunities?','How can I find a tutor?','Help me make a study plan.','What are some ways to improve my productivity?'];
const safe=htmlEscape;
export async function renderAssistant({el,isCurrent}){
  el.innerHTML='<div class="page-head ai-page-head"><div><p class="eyebrow">YOUR STUDENT COMPANION</p><h1>Savant AI</h1><p class="muted">Ask about Savant, student opportunities, studying, and student life.</p></div><button class="btn btn-primary" id="ai-new">New conversation</button></div><div class="ai-page-layout"><aside class="ai-history card"><div class="card-head"><div><h2>Conversations</h2><p>Chats are kept for this signed-in session.</p></div></div><div id="ai-conversation-list" class="list"></div><button class="btn btn-sm" id="ai-more-conversations" hidden>Load older conversations</button></aside><section class="card ai-page-chat"><div class="ai-page-chat-head"><div><b>Savant AI</b><div class="small muted">Gemini-powered · read-only demo</div></div><a class="btn btn-sm" href="#/dashboard">Explore Savant</a></div><div class="ai-chat-messages" id="ai-page-messages" aria-live="polite"></div><div id="ai-page-older" class="ai-older-wrap"></div><div class="ai-suggestions" id="ai-page-suggestions">'+PROMPTS.map((p,i)=>'<button type="button" class="ai-suggestion" data-prompt="'+i+'">'+safe(p)+'</button>').join('')+'</div><div class="ai-error" id="ai-page-error" role="alert" hidden></div><form id="ai-page-form" class="ai-composer"><textarea name="content" rows="2" maxlength="2000" required placeholder="Ask Savant AI…"></textarea><button class="btn btn-primary" type="submit">Send</button><div class="ai-composer-note">Read-only demo: Savant AI cannot change accounts or submit requests. Never share passwords, OTPs, payment PINs, card details, or API keys.</div></form></section></div>';
  const listEl=$('#ai-conversation-list',el),messagesEl=$('#ai-page-messages',el),form=$('#ai-page-form',el),input=form.elements.content,errorEl=$('#ai-page-error',el);
  let currentId='',messages=[],conversationCursor=null,conversationHasMore=false,olderCursor=null,hasOlder=false,loading=false,pendingTurn=null;
  function paintList(items){
    listEl.innerHTML=items.map(c=>'<div class="ai-conversation-item '+(c.id===currentId?'active':'')+'" data-conversation="'+safe(c.id)+'"><button class="ai-conversation-select"><span>'+safe(c.title||'New conversation')+'</span><small>'+new Date(c.updatedAt).toLocaleDateString()+'</small></button><button class="btn btn-ghost btn-icon btn-sm" data-delete-conversation="'+safe(c.id)+'" aria-label="Delete conversation">×</button></div>').join('')||'<p class="small muted ai-no-conversations">No conversations yet.</p>';
  }
  let conversationItems=[];
  async function refreshList(append=false){
    const r=await listConversations({limit:20,before:append?conversationCursor:undefined});
    conversationItems=append?conversationItems.concat(r.conversations):r.conversations;
    conversationCursor=r.nextCursor;conversationHasMore=r.hasMore;
    $('#ai-more-conversations',el).hidden=!conversationHasMore;
    paintList(conversationItems);
  }
  async function openConversation(id){
    currentId=id;setActiveConversation(state.user.id,id);
    const r=await loadConversation(id);if(!isCurrent())return;
    messages=r.messages||[];olderCursor=r.olderCursor;hasOlder=r.hasMore;
    drawMessages(messagesEl,messages);$('#ai-page-older',el).innerHTML=hasOlder?'<button class="btn btn-sm" id="ai-load-older">Load older messages</button>':'';
    $('#ai-page-suggestions',el).hidden=messages.length>0;
    paintList(conversationItems);
  }
  async function newConversation(){
    const r=await createConversation(state.user.id);
    currentId=r.conversation.id;messages=[];setActiveConversation(state.user.id,currentId);
    await refreshList();await openConversation(currentId);input.focus();
  }
  attachPendingActionHandlers(messagesEl,()=>currentId,async()=>{try{await refreshList();}catch{}});
  $('#ai-new',el).addEventListener('click',()=>newConversation().catch(e=>showError(e)));
  $('#ai-more-conversations',el).addEventListener('click',()=>refreshList(true).catch(e=>showError(e)));
  listEl.addEventListener('click',async event=>{
    const del=event.target.closest('[data-delete-conversation]');
    if(del){event.stopPropagation();const id=del.dataset.deleteConversation;if(!window.confirm('Delete this conversation permanently?'))return;try{await deleteConversation(id);if(currentId===id){currentId='';messages=[];drawMessages(messagesEl,[]);$('#ai-page-suggestions',el).hidden=false;}await refreshList();}catch(e){showError(e);}return;}
    const item=event.target.closest('[data-conversation]');if(item)try{await openConversation(item.dataset.conversation);}catch(e){showError(e);}
  });
  el.querySelector('#ai-page-suggestions').addEventListener('click',event=>{const b=event.target.closest('[data-prompt]');if(b){input.value=PROMPTS[Number(b.dataset.prompt)]||'';input.focus();}});
  $('#ai-page-older',el).addEventListener('click',async event=>{if(event.target.id!=='ai-load-older'||!olderCursor)return;const r=await loadOlderMessages(currentId,olderCursor);messages=[...r.messages,...messages];olderCursor=r.olderCursor;hasOlder=r.hasMore;drawMessages(messagesEl,messages);$('#ai-page-older',el).innerHTML=hasOlder?'<button class="btn btn-sm" id="ai-load-older">Load older messages</button>':'';});
  function showError(e){errorEl.textContent=e.message||'Savant AI could not answer. Please try again.';errorEl.hidden=false;}
  form.addEventListener('submit',async event=>{
    event.preventDefault();const content=input.value.trim();if(!content||loading)return;
    if(!currentId){try{await newConversation();}catch(e){showError(e);return;}}
    if(!pendingTurn||pendingTurn.conversationId!==currentId||pendingTurn.content!==content)pendingTurn={conversationId:currentId,content,requestId:crypto.randomUUID()};
    loading=true;errorEl.hidden=true;form.querySelector('button[type=submit]').disabled=true;
    $('#ai-page-suggestions',el).hidden=true;
    const temp={id:'pending-'+crypto.randomUUID(),role:'user',content,metadata:{}};
    drawMessages(messagesEl,[...messages,temp]);messagesEl.insertAdjacentHTML('beforeend','<div class="ai-typing" role="status"><i></i><i></i><i></i><span>Savant AI is thinking</span></div>');
    try{await sendAssistantMessage(currentId,content,pendingTurn.requestId);pendingTurn=null;const r=await loadConversation(currentId);messages=r.messages||[];olderCursor=r.olderCursor;hasOlder=r.hasMore;drawMessages(messagesEl,messages);$('#ai-page-older',el).innerHTML=hasOlder?'<button class="btn btn-sm" id="ai-load-older">Load older messages</button>':'';await refreshList();input.value='';}
    catch(e){drawMessages(messagesEl,messages);showError(e);}
    finally{loading=false;form.querySelector('button[type=submit]').disabled=false;input.focus();}
  });
  input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();form.requestSubmit();}});
  try{
    await refreshList();
    const preferred=activeConversation(state.user.id);
    const found=conversationItems.find(c=>c.id===preferred)||conversationItems[0];
    if(found)await openConversation(found.id);else {messages=[];drawMessages(messagesEl,[]);}
  }catch(e){showError(e);}
  return ()=>{};
}

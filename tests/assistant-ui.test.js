const { test }=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');

test('assistant UI exposes loading, errors, safe prompts, and read-only presentation mode',()=>{
  const page=fs.readFileSync(path.join(root,'public/js/pages/assistant.js'),'utf8');
  const widget=fs.readFileSync(path.join(root,'public/js/assistant-widget.js'),'utf8');
  const shared=fs.readFileSync(path.join(root,'public/js/core/assistant.js'),'utf8');
  const route=fs.readFileSync(path.join(root,'src/routes/assistant.js'),'utf8');
  const schema=fs.readFileSync(path.join(root,'supabase/schema.sql'),'utf8');
  const css=fs.readFileSync(path.join(root,'public/css/styles.css'),'utf8');
  assert.match(page,/aria-live="polite"/);assert.match(page,/Savant AI is thinking/);assert.match(page,/role="alert"/);
  assert.match(page,/Chats are kept for this signed-in session/);assert.match(widget,/Ask Savant AI/);
  assert.match(page,/read-only demo/);assert.match(shared,/htmlEscape/);
  assert.match(route,/req\.session\.savantAI/);assert.match(route,/toolDeclarations:\s*\[\]/);
  assert.match(route,/generateTurn/);assert.doesNotMatch(route,/ai_conversations|ai_messages|ai_turns|executeTool|\/api\/complaints/);
  assert.doesNotMatch(schema,/public\.ai_(conversations|messages|turns)/);
  assert.match(css,/@media\(max-width:850px\)/);assert.match(css,/@media\(max-width:560px\)/);assert.match(css,/ai-widget-panel/);
});

test('Profile Settings retains private UPI ID and QR upload controls',()=>{
  const profile=fs.readFileSync(path.join(root,'public/js/pages/profile.js'),'utf8');
  assert.match(profile,/Private UPI payment details/);assert.match(profile,/data-profile-qr/);
  assert.match(profile,/data-save-qr/);assert.match(profile,/data-remove-qr/);
  assert.match(profile,/payment-details\/qr/);assert.match(profile,/payer in an accepted arrangement/);
});

const { test }=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');

test('assistant UI exposes loading, errors, private history, and explicit complaint submission',()=>{
  const page=fs.readFileSync(path.join(root,'public/js/pages/assistant.js'),'utf8');
  const widget=fs.readFileSync(path.join(root,'public/js/assistant-widget.js'),'utf8');
  const shared=fs.readFileSync(path.join(root,'public/js/core/assistant.js'),'utf8');
  const tools=fs.readFileSync(path.join(root,'services/ai/tools.js'),'utf8');
  const route=fs.readFileSync(path.join(root,'src/routes/assistant.js'),'utf8');
  const schema=fs.readFileSync(path.join(root,'supabase/schema.sql'),'utf8');
  const css=fs.readFileSync(path.join(root,'public/css/styles.css'),'utf8');
  assert.match(page,/aria-live="polite"/);assert.match(page,/Savant AI is thinking/);assert.match(page,/role="alert"/);
  assert.match(page,/Your chats are private to your account/);assert.match(widget,/Ask Savant AI/);
  assert.match(shared,/Submit complaint/);assert.match(shared,/post\('\/api\/complaints'/);
  assert.match(shared,/cancelPendingAction/);assert.match(shared,/htmlEscape/);
  assert.match(route,/dismissPendingAction!==true/);assert.match(route,/result#>>'{message,id}'/);
  assert.match(css,/@media\(max-width:850px\)/);assert.match(css,/@media\(max-width:560px\)/);assert.match(css,/ai-widget-panel/);
  assert.doesNotMatch(tools,/mode ilike \$2/);assert.match(tools,/Tutors do not have a location field/);
});

test('Profile Settings exposes private UPI ID and QR upload controls',()=>{
  const profile=fs.readFileSync(path.join(root,'public/js/pages/profile.js'),'utf8');
  assert.match(profile,/Private UPI payment details/);assert.match(profile,/data-profile-qr/);
  assert.match(profile,/data-save-qr/);assert.match(profile,/data-remove-qr/);
  assert.match(profile,/payment-details\/qr/);assert.match(profile,/payer in an accepted arrangement/);
});

test('AI schema and migration are matching, additive and repeatable',()=>{
  const schema=fs.readFileSync(path.join(root,'supabase/schema.sql'),'utf8');
  const migration=fs.readFileSync(path.join(root,'supabase/migrations/20261120_savant_ai.sql'),'utf8').trim();
  assert.ok(schema.trimEnd().endsWith(migration),'startup schema includes the same AI migration');
  assert.match(migration,/create table if not exists public\.ai_conversations/);
  assert.match(migration,/create table if not exists public\.ai_messages/);
  assert.match(migration,/create table if not exists public\.ai_turns/);
  assert.match(migration,/enable row level security/);
  assert.doesNotMatch(migration,/\b(drop|truncate|delete from)\b/i);
  assert.doesNotMatch(schema,/\\n-- Backfill/);
});

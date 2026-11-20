const { test }=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');

test('assistant UI exposes loading, errors, private history, and explicit complaint submission',()=>{
  const page=fs.readFileSync(path.join(root,'public/js/pages/assistant.js'),'utf8');
  const widget=fs.readFileSync(path.join(root,'public/js/assistant-widget.js'),'utf8');
  const shared=fs.readFileSync(path.join(root,'public/js/core/assistant.js'),'utf8');
  assert.match(page,/aria-live="polite"/);assert.match(page,/Savant AI is thinking/);assert.match(page,/role="alert"/);
  assert.match(page,/Your chats are private to your account/);assert.match(widget,/Ask Savant AI/);
  assert.match(shared,/Submit complaint/);assert.match(shared,/post\('\/api\/complaints'/);
  assert.match(shared,/cancelPendingAction/);assert.match(shared,/htmlEscape/);
});

test('Profile Settings exposes private UPI ID and QR upload controls',()=>{
  const profile=fs.readFileSync(path.join(root,'public/js/pages/profile.js'),'utf8');
  assert.match(profile,/Private UPI payment details/);assert.match(profile,/data-profile-qr/);
  assert.match(profile,/data-save-qr/);assert.match(profile,/data-remove-qr/);
  assert.match(profile,/payment-details\/qr/);assert.match(profile,/payer in an accepted arrangement/);
});

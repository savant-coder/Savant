const { test }=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');

test('assistant API is authenticated, session-backed, bounded, and read-only',()=>{
  const route=fs.readFileSync(path.join(root,'src/routes/assistant.js'),'utf8');
  const server=fs.readFileSync(path.join(root,'server.js'),'utf8');
  assert.match(server,/app\.use\('\/api', requireAuth\)/);
  assert.match(server,/app\.use\('\/api\/assistant', require\('\.\/src\/routes\/assistant'\)\)/);
  assert.match(route,/req\.session\.savantAI/);
  assert.match(route,/MAX_CONVERSATIONS = 5/);
  assert.match(route,/MAX_MESSAGES = 30/);
  assert.match(route,/MAX_HISTORY = 12/);
  assert.match(route,/sendLimiter/);
  assert.match(route,/hasSecrets/);
  assert.match(route,/generateTurn/);
  assert.match(route,/toolDeclarations:\s*\[\]/);
  assert.doesNotMatch(route,/ai_conversations|ai_messages|ai_turns|executeTool|prepare_complaint|payments-complaints|\/api\/complaints/);
});

test('assistant response generation does not require a tool round trip',()=>{
  const route=fs.readFileSync(path.join(root,'src/routes/assistant.js'),'utf8');
  assert.match(route,/const answer = safeText\(generated\.text\)/);
  assert.match(route,/c\.requests\[requestId\] = result/);
  assert.match(route,/c\.messages\.push\(userMessage, assistantMessage\)/);
  assert.match(route,/finally \{/);
});

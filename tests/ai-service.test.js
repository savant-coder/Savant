const { test }=require('node:test');
const assert=require('node:assert/strict');
process.env.DATABASE_URL ||= 'postgresql://localhost/savant_test';
process.env.SESSION_SECRET ||= 'savant-unit-test-session-secret-long-enough';
process.env.NODE_ENV='test';
const { createGeminiService,AIServiceError }=require('../services/ai/gemini');

test('missing Gemini configuration fails closed without exposing credentials',async()=>{
  const service=createGeminiService({apiKey:'',model:''});
  await assert.rejects(service.generateTurn({history:[],userMessage:'hello',systemInstruction:'safe',toolDeclarations:[]}),error=>{
    assert.ok(error instanceof AIServiceError);assert.equal(error.code,'NOT_CONFIGURED');assert.doesNotMatch(error.message,/key|secret/i);return true;
  });
});

test('Gemini provider normalizes function calls and makes a second tool-free response',async()=>{
  const calls=[];
  const client={models:{generateContent:async request=>{
    calls.push(request);
    return calls.length===1
      ? {text:'',functionCalls:[{name:'get_my_profile_summary',args:{}}],candidates:[{content:{parts:[{functionCall:{name:'get_my_profile_summary',args:{}}}]}}]}
      : {text:'Your profile is ready.',functionCalls:[],candidates:[{content:{parts:[{text:'Your profile is ready.'}]}}]};
  }}};
  const service=createGeminiService({apiKey:'test-key',model:'test-model',client});
  const first=await service.generateTurn({history:[],userMessage:'Help my profile',systemInstruction:'safe',toolDeclarations:[{name:'get_my_profile_summary'}]});
  assert.equal(first.functionCall.name,'get_my_profile_summary');assert.equal(calls[0].config.tools.length,1);
  const final=await service.finishTurn({history:[],userMessage:'Help my profile',modelContent:first.modelContent,functionName:first.functionCall.name,functionResult:{profile:{course:'BA'}},systemInstruction:'safe'});
  assert.equal(final.text,'Your profile is ready.');assert.equal(calls[1].config.tools,undefined);
});

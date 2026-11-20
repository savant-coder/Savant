const config = require('../../src/config');

class AIServiceError extends Error {
  constructor(message, code = 'AI_UNAVAILABLE', status = 503) {
    super(message);
    this.name = 'AIServiceError';
    this.code = code;
    this.status = status;
  }
}

function safeErrorCode(error) {
  const status = Number(error && (error.status || error.statusCode));
  if (status === 429) return 'RATE_LIMITED';
  if (status === 401 || status === 403) return 'CREDENTIALS';
  if (status >= 500 && status <= 599) return 'UPSTREAM';
  if (error && error.name === 'TimeoutError') return 'TIMEOUT';
  return 'UPSTREAM';
}

function modelContents(history, userMessage) {
  return [...history, { role: 'user', content: userMessage }].map(m => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: String(m.content || '').slice(0, 4000) }]
  }));
}

function createGeminiService(options = {}) {
  const apiKey = options.apiKey === undefined ? config.ai.apiKey : options.apiKey;
  const model = options.model === undefined ? config.ai.model : options.model;
  let clientPromise;
  async function getClient() {
    if (!apiKey || !model) throw new AIServiceError('Savant AI is not configured yet.', 'NOT_CONFIGURED');
    if (options.client) return options.client;
    if (!clientPromise) clientPromise = (async () => {
      const { GoogleGenAI } = await import('@google/genai');
      return new GoogleGenAI({ apiKey });
    })();
    return clientPromise;
  }
  async function call(contents, systemInstruction, toolDeclarations = []) {
    try {
      const client = await getClient();
      const config = {
        systemInstruction,
        maxOutputTokens: 700,
        temperature: 0.35,
        httpOptions: { timeout: 25000 },
        abortSignal: AbortSignal.timeout(25000)
      };
      if (toolDeclarations.length) {
        config.tools = [{ functionDeclarations: toolDeclarations }];
        config.toolConfig = { functionCallingConfig: { mode: 'AUTO', allowedFunctionNames: toolDeclarations.map(t => t.name) } };
      }
      const response = await client.models.generateContent({ model, contents, config });
      const text = typeof response.text === 'string' ? response.text.trim() : '';
      const functionCalls = Array.isArray(response.functionCalls) ? response.functionCalls : [];
      return { text, functionCalls, modelContent: response.candidates && response.candidates[0] && response.candidates[0].content };
    } catch (error) {
      if (error instanceof AIServiceError) throw error;
      const code = safeErrorCode(error);
      // Log only a short classification. Provider messages may contain user or request data.
      console.error('[ai] Gemini request failed:', code);
      throw new AIServiceError('Savant AI is temporarily unavailable. Please try again shortly.', code);
    }
  }
  return {
    async generateTurn({ history, userMessage, systemInstruction, toolDeclarations }) {
      const contents = modelContents(history, userMessage);
      const result = await call(contents, systemInstruction, toolDeclarations);
      if (result.functionCalls.length > 1) throw new AIServiceError('The assistant returned an unsupported tool response.', 'MALFORMED_RESPONSE');
      return {
        text: result.text,
        functionCall: result.functionCalls[0] || null,
        modelContent: result.modelContent
      };
    },
    async finishTurn({ history, userMessage, modelContent, functionName, functionResult, systemInstruction }) {
      const contents = modelContents(history, userMessage);
      if (!modelContent || !Array.isArray(modelContent.parts)) throw new AIServiceError('The assistant returned an incomplete response.', 'MALFORMED_RESPONSE');
      contents.push({ role: 'model', parts: modelContent.parts });
      contents.push({ role: 'user', parts: [{ functionResponse: { name: functionName, response: { result: functionResult } } }] });
      const result = await call(contents, systemInstruction);
      if (!result.text) throw new AIServiceError('The assistant returned an empty response.', 'MALFORMED_RESPONSE');
      return { text: result.text };
    }
  };
}

module.exports = { createGeminiService, AIServiceError };

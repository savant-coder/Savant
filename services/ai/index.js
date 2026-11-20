const config = require('../../src/config');
const { createGeminiService, AIServiceError } = require('./gemini');

let testProvider = null;
function setProviderForTests(provider) {
  if (!config.isTest) throw new Error('Test provider injection is available only in test mode.');
  testProvider = provider;
}
function provider() {
  if (config.isTest && testProvider) return testProvider;
  if (config.ai.provider === 'gemini') return createGeminiService();
  throw new AIServiceError('Savant AI is not available right now.', 'PROVIDER_UNAVAILABLE');
}
async function generateTurn(input) { return provider().generateTurn(input); }
async function finishTurn(input) { return provider().finishTurn(input); }

module.exports = { generateTurn, finishTurn, setProviderForTests, AIServiceError };

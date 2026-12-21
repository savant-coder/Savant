/** Remove credentials and payment secrets before text is stored or sent to the AI provider. */
function redactSecrets(text) {
  let out = String(text);
  const before = out;
  out = out.replace(/\\b(?:\\d[ -]?){13,19}\\b/g, '[card number removed]');
  out = out.replace(/\\b(password|passcode|passwd|pwd)\\b(\\s*(?:is|was|=|:)\\s*|\\s+)("[^"]+"|'[^']+'|\\S+)/gi, '$1$2[removed]');
  out = out.replace(/\\b(otp|one[- ]time (?:password|code)|verification code|upi pin|mpin|pin|cvv|cvc)\\b([^\\d\\n]{0,24})(\\d{3,8})\\b/gi, '$1$2[removed]');
  out = out.replace(/\\bAIza[\\w-]{20,}\\b/g, '[key removed]');
  out = out.replace(/\\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{20,}\\b/g, '[key removed]');
  return { text: out, redacted: out !== before };
}

module.exports = { redactSecrets };

const test = require('node:test');
const assert = require('node:assert/strict');
const { sameOrigin } = require('../shared/origin');

function request(headers = {}, protocol = 'https') {
  return {
    protocol,
    get(name) {
      return headers[name.toLowerCase()] || '';
    }
  };
}

test('matches the supplied Origin against the request host and protocol', () => {
  assert.equal(sameOrigin(request({ origin: 'https://app.example.com', host: 'app.example.com' })), true);
});

test('uses Referer when Origin is absent', () => {
  assert.equal(sameOrigin(request({ referer: 'https://app.example.com/page', host: 'app.example.com' })), true);
});

test('returns null when neither Origin nor Referer is present', () => {
  assert.equal(sameOrigin(request({ host: 'app.example.com' })), null);
});

test('rejects a different host, scheme, or malformed source', () => {
  assert.equal(sameOrigin(request({ origin: 'https://evil.example', host: 'app.example.com' })), false);
  assert.equal(sameOrigin(request({ origin: 'http://app.example.com', host: 'app.example.com' })), false);
  assert.equal(sameOrigin(request({ origin: 'not a url', host: 'app.example.com' })), false);
});

test('rejects cross-site Fetch Metadata even when origins match', () => {
  assert.equal(sameOrigin(request({
    origin: 'https://app.example.com',
    host: 'app.example.com',
    'sec-fetch-site': 'cross-site'
  })), false);
});

test('accepts same-origin Fetch Metadata and absent Fetch Metadata', () => {
  assert.equal(sameOrigin(request({
    origin: 'https://app.example.com',
    host: 'app.example.com',
    'sec-fetch-site': 'same-origin'
  })), true);
  assert.equal(sameOrigin(request({ origin: 'https://app.example.com', host: 'app.example.com' })), true);
});

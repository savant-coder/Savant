'use strict';

const crypto = require('node:crypto');

/** Constant-time comparison of two hexadecimal digests of equal byte length. */
function sameHash(a, b) {
  const left = Buffer.from(String(a || ''), 'hex');
  const right = Buffer.from(String(b || ''), 'hex');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

module.exports = { sameHash };

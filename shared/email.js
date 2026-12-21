'use strict';

/** Normalize user-supplied email addresses before validation and database lookup. */
function normaliseEmail(email) {
  return String(email || '').trim().toLowerCase();
}

module.exports = { normaliseEmail };

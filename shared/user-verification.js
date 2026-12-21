'use strict';

/** College-looking email domains count as verified students (e.g. .edu, .ac.in, .edu.in). */
const COLLEGE_DOMAIN = /@([\w-]+\.)*(edu|ac\.[a-z]{2}|edu\.[a-z]{2})$/i;

function verificationOf(user) {
  if (user.verified_at || COLLEGE_DOMAIN.test(String(user.email || ''))) return 'verified';
  return user.email_verified_at ? 'email' : null;
}

module.exports = { verificationOf, COLLEGE_DOMAIN };

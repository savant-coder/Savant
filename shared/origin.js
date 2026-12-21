'use strict';

/**
 * Compare the browser-supplied Origin (or Referer fallback) with the request
 * origin. A missing source is unknown; malformed or cross-site values fail.
 */
function sameOrigin(req) {
  const source = req.get('origin') || req.get('referer');
  if (!source) return null;
  try {
    const sourceOrigin = new URL(source).origin;
    const requestOrigin = new URL(`${req.protocol}://${req.get('host')}`).origin;
    const fetchSite = req.get('sec-fetch-site');
    return sourceOrigin === requestOrigin && (!fetchSite || fetchSite === 'same-origin');
  } catch {
    return false;
  }
}

module.exports = { sameOrigin };

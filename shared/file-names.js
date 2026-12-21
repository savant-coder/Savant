'use strict';

/**
 * Reduce a client-supplied CV filename to a short, display-safe PDF filename.
 * This is for presentation only; it is not used as a filesystem path.
 */
function safePdfFilename(input) {
  return String(input || 'CV.pdf').replace(/[^\\w .()-]/g, '').slice(0, 120) || 'CV.pdf';
}

module.exports = { safePdfFilename };

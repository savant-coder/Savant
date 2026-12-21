'use strict';

/** Return the SQL visibility predicate for a resource and the current viewer. */
function visibility(kind, definition, user) {
  if (definition.private) return 't.owner_id=$1';
  if (definition.moderated && user.role !== 'admin') return "(t.status='Approved' or t.owner_id=$1)";
  return 'true';
}

module.exports = { visibility };

'use strict';

/** Format a Date using its local calendar components as YYYY-MM-DD. */
function toDateString(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

module.exports = { toDateString };

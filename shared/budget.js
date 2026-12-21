'use strict';

const MAX_MONTHLY_BUDGET = 10000000;

/** Return a normalized monthly budget, or null when it is outside the accepted range. */
function parseMonthlyBudget(input) {
  const budget = Number(input);
  if (!Number.isFinite(budget) || budget < 0 || budget > MAX_MONTHLY_BUDGET) return null;
  return budget;
}

module.exports = { parseMonthlyBudget, MAX_MONTHLY_BUDGET };

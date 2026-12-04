const levels = ['Beginner', 'Intermediate', 'Advanced'];
const mealTypes = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function requiredText(value, label, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    fail(400, `${label} must contain 1 to ${max} characters.`);
  }
  return value.trim();
}

function number(value, label, min, max, integer = true) {
  const parsed = typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN;
  if (!Number.isFinite(parsed) || parsed < min || parsed > max || (integer && !Number.isInteger(parsed))) {
    fail(400, `${label} must be ${integer ? 'a whole number' : 'a number'} between ${min} and ${max}.`);
  }
  return parsed;
}

function id(value) {
  return number(value, 'ID', 1, 2147483647);
}

function found(result, label) {
  if (!result.rows.length) fail(404, `${label} not found.`);
  return result.rows[0];
}

module.exports = { levels, mealTypes, fail, requiredText, number, id, found };

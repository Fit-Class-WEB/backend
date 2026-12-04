const jwt = require('jsonwebtoken');
const { pool } = require('../config/db');
const { fail } = require('../utils/validation');

async function authenticate(req, res, next) {
  const [scheme, token, extra] = (req.get('Authorization') || '').split(' ');
  if (scheme !== 'Bearer' || !token || extra) fail(401, 'Please sign in.');
  let claims;
  try {
    claims = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    fail(401, 'Your session has expired. Sign in again.');
  }

  const { rows } = await pool.query('SELECT user_id, name, email FROM users WHERE user_id = $1', [claims.user_id]);
  if (!rows.length) fail(401, 'This account is no longer available.');
  req.user = rows[0];
  next();
}

module.exports = authenticate;

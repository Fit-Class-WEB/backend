const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { pool } = require('../config/db');
const authenticate = require('../middleware/authMiddleware');
const { requiredText, fail } = require('../utils/validation');

const router = express.Router();

function emailAddress(value) {
  const email = requiredText(value, 'Email', 255).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a valid email address.');
  return email;
}

function session(user) {
  const token = jwt.sign({ user_id: user.user_id }, process.env.JWT_SECRET, { expiresIn: '1d' });
  return { token, user };
}

router.post('/register', async (req, res) => {
  const { name, email, password, confirm_password } = req.body || {};
  const validName = requiredText(name, 'Full name', 100);
  const validEmail = emailAddress(email);
  if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
    fail(400, 'Enter a password with at least 8 characters and at most 72 bytes.');
  }
  if (password !== confirm_password) fail(400, 'The passwords must match.');

  const hash = await bcrypt.hash(password, 12);
  const { rows } = await pool.query(`
    INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)
    ON CONFLICT (email) DO NOTHING RETURNING user_id, name, email`, [validName, validEmail, hash]);
  if (!rows.length) fail(409, 'An account already uses this email.');
  res.status(201).json(session(rows[0]));
});

router.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  const validEmail = emailAddress(email);
  if (typeof password !== 'string' || !password || Buffer.byteLength(password, 'utf8') > 72) {
    fail(401, 'Email or password is incorrect.');
  }
  const { rows: [user] } = await pool.query('SELECT user_id, name, email, password_hash FROM users WHERE email = $1', [validEmail]);
  if (!user || !(await bcrypt.compare(password, user.password_hash))) fail(401, 'Email or password is incorrect.');
  res.json(session({ user_id: user.user_id, name: user.name, email: user.email }));
});

router.use(authenticate);
router.get('/me', (req, res) => res.json(req.user));

router.put('/account', async (req, res) => {
  const name = requiredText(req.body?.name, 'Full name', 100);
  const { rows: [user] } = await pool.query(
    'UPDATE users SET name = $1 WHERE user_id = $2 RETURNING user_id, name, email', [name, req.user.user_id]);
  if (!user) fail(404, 'Account not found.');
  res.json(user);
});

router.delete('/account', async (req, res) => {
  await pool.query('DELETE FROM users WHERE user_id = $1', [req.user.user_id]);
  res.sendStatus(204);
});

module.exports = router;

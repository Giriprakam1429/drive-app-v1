const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { rateLimit } = require('express-rate-limit');
const config = require('./config');
const { pool } = require('./db');
const rules = require('./rules');

const router = express.Router();
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many attempts. Try again in 15 minutes.' },
});

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

function credentials(body) {
  const email = String(body?.email || '').trim().toLowerCase();
  const password = String(body?.password || '');
  return { email, password };
}

// Returns the user row when email + password match, otherwise null.
async function checkPassword(email, password) {
  const [[user]] = await pool.execute('SELECT * FROM users WHERE email = ?', [email]);
  const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
  return user && ok ? user : null;
}

function startSession(res, user) {
  const token = jwt.sign({ uid: user.id, email: user.email, use: 'session' }, config.jwtSecret, { expiresIn: '8h' });
  res.cookie('session', token, {
    httpOnly: true, sameSite: 'strict', secure: config.cookieSecure, maxAge: 8 * 3600 * 1000,
  });
  res.json({ email: user.email });
}

function requireLogin(req, res, next) {
  try {
    const s = jwt.verify(req.cookies.session, config.jwtSecret);
    if (s.use !== 'session') throw new Error('wrong token');
    req.user = { id: s.uid, email: s.email };
    next();
  } catch {
    res.status(401).json({ error: 'Please log in' });
  }
}

router.post('/signup', limiter, async (req, res) => {
  const { email, password } = credentials(req.body);
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Enter a valid mail id' });
  }
  const failed = rules.filter((r) => !r.test(password)).map((r) => r.label);
  if (failed.length) return res.status(400).json({ error: 'Password needs: ' + failed.join(', ') });
  if (Buffer.byteLength(password) > 72) return res.status(400).json({ error: 'Password is too long' });

  try {
    const hash = await bcrypt.hash(password, 12);
    const [result] = await pool.execute('INSERT INTO users (email, password_hash) VALUES (?, ?)', [email, hash]);
    startSession(res, { id: result.insertId, email });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Account already exists. Log in instead.' });
    throw err;
  }
});

router.post('/login', limiter, async (req, res) => {
  const { email, password } = credentials(req.body);
  const user = await checkPassword(email, password);
  if (!user) return res.status(401).json({ error: 'Wrong mail id or password' });
  startSession(res, user);
});

router.post('/logout', (req, res) => res.clearCookie('session').json({ ok: true }));
router.get('/me', requireLogin, (req, res) => res.json({ email: req.user.email }));

module.exports = { router, requireLogin, checkPassword, credentials, limiter };

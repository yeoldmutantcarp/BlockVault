import { Router } from 'express';
import { hashPassword, verifyPassword, newId, newCsrfToken } from '../security.js';
import { cleanText, validateEmail, validatePassword, validateUsername } from '../validation.js';
import { privateUser } from '../utils.js';

function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((error) => error ? reject(error) : resolve());
  });
}

function destroySession(req) {
  return new Promise((resolve, reject) => {
    req.session.destroy((error) => error ? reject(error) : resolve());
  });
}

export function authRouter({ db }) {
  const router = Router();

  router.post('/register', async (req, res) => {
    const username = validateUsername(req.body.username);
    const email = validateEmail(req.body.email);
    const password = validatePassword(req.body.password);
    const acceptedRules = req.body.acceptedRules === true;
    if (!acceptedRules) {
      return res.status(400).json({ error: 'You must confirm that you have read the community rules.' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE')
      .get(username, email);
    if (existing) return res.status(409).json({ error: 'That username or email address is already registered.' });

    const id = newId();
    const passwordHash = await hashPassword(password);
    try {
      db.prepare('INSERT INTO users(id, username, email, password_hash) VALUES (?, ?, ?, ?)')
        .run(id, username, email, passwordHash);
    } catch (error) {
      if (String(error.code).startsWith('SQLITE_CONSTRAINT')) {
        return res.status(409).json({ error: 'That username or email address is already registered.' });
      }
      throw error;
    }

    await regenerateSession(req);
    req.session.userId = id;
    req.session.csrfToken = newCsrfToken();
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    res.status(201).json({ user: privateUser(user), csrfToken: req.session.csrfToken });
  });

  router.post('/login', async (req, res) => {
    const identity = cleanText(req.body.identity, 254, 'Email or username');
    if (typeof req.body.password !== 'string' || req.body.password.length > 128) {
      return res.status(400).json({ error: 'Enter your password.' });
    }
    const user = db.prepare(`
      SELECT * FROM users
      WHERE email = ? COLLATE NOCASE OR username = ? COLLATE NOCASE
      LIMIT 1
    `).get(identity, identity);
    const valid = user ? await verifyPassword(req.body.password, user.password_hash) : false;
    if (!valid) return res.status(401).json({ error: 'The login details were not recognised.' });

    await regenerateSession(req);
    req.session.userId = user.id;
    req.session.csrfToken = newCsrfToken();
    res.json({ user: privateUser(user), csrfToken: req.session.csrfToken });
  });

  router.post('/logout', async (req, res) => {
    await destroySession(req);
    res.clearCookie('blockvault.sid', {
      httpOnly: true,
      sameSite: 'lax',
      secure: req.app.get('isProduction'),
      path: '/',
    });
    res.json({ ok: true });
  });

  router.patch('/me', (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Sign in to update your profile.' });
    next();
  }, (req, res) => {
    const bio = req.body.bio === undefined ? undefined : cleanText(req.body.bio, 500, 'Bio', { allowEmpty: true });
    if (bio === undefined) return res.status(400).json({ error: 'There are no profile changes to save.' });
    db.prepare('UPDATE users SET bio = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(bio, req.user.id);
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    res.json({ user: privateUser(updated) });
  });

  router.get('/me', (req, res) => {
    const user = req.user
      ? privateUser(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id))
      : null;
    res.json({ user });
  });

  return router;
}

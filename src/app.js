import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import session from 'express-session';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { loadConfig } from './config.js';
import { createDatabase, createSessionDatabase } from './db.js';
import { SQLiteSessionStore } from './session-store.js';
import { newCsrfToken, safeEqualHex } from './security.js';
import { authRouter } from './routes/auth.js';
import { modsRouter } from './routes/mods.js';
import { profilesRouter } from './routes/profiles.js';
import { adminRouter } from './routes/admin.js';

function asyncRateLimit(windowMs, limit, message) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: message },
  });
}

function ensureCsrf(req, res, next) {
  if (!req.session.csrfToken) req.session.csrfToken = newCsrfToken();
  next();
}

function verifyCsrf(req, res, next) {
  const supplied = req.get('x-csrf-token');
  if (!safeEqualHex(req.session?.csrfToken, supplied)) {
    return res.status(403).json({ error: 'Your security token is missing or expired. Refresh the page and try again.' });
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Sign in to use this feature.' });
  next();
}

export function createApp(options = {}) {
  const config = options.config ?? loadConfig(options.configOverrides);
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.mkdirSync(config.uploadDir, { recursive: true });
  fs.mkdirSync(config.tempDir, { recursive: true });

  const ownsDb = !options.db;
  const db = options.db ?? createDatabase(config.databasePath);
  const ownsSessionDb = !options.sessionDb;
  const sessionDb = options.sessionDb ?? createSessionDatabase(config.sessionDatabasePath);
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);
  app.set('isProduction', config.isProduction);

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        connectSrc: ["'self'"],
        fontSrc: ["'self'", 'data:'],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        imgSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        upgradeInsecureRequests: config.isProduction ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
  }));
  app.use(express.json({ limit: '100kb', strict: true }));
  app.use(express.urlencoded({ extended: false, limit: '20kb' }));

  const sessionStore = new SQLiteSessionStore(sessionDb, {
    ttlMs: config.sessionDays * 24 * 60 * 60 * 1000,
  });
  sessionStore.pruneExpired();
  const sessionCleanup = setInterval(() => sessionStore.pruneExpired(), 60 * 60 * 1000);
  sessionCleanup.unref();
  app.use(session({
    name: 'blockvault.sid',
    secret: config.sessionSecret,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.isProduction,
      maxAge: config.sessionDays * 24 * 60 * 60 * 1000,
      path: '/',
    },
  }));

  app.use('/api', (req, _res, next) => {
    if (req.session?.userId) {
      const user = db.prepare('SELECT id, username, email, role, bio, created_at FROM users WHERE id = ?')
        .get(req.session.userId);
      if (!user) {
        delete req.session.userId;
        req.user = null;
      } else {
        req.user = user;
      }
    } else {
      req.user = null;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'BlockVault', time: new Date().toISOString() });
  });

  app.get('/api/bootstrap', ensureCsrf, (req, res) => {
    res.json({
      user: req.user ? {
        id: req.user.id,
        username: req.user.username,
        email: req.user.email,
        role: req.user.role,
        bio: req.user.bio,
        createdAt: req.user.created_at,
      } : null,
      csrfToken: req.session.csrfToken,
      categories: [
        'Add-ons', 'Behaviour Packs', 'Resource Packs', 'Worlds & Maps',
        'Textures', 'Skins', 'Tools', 'Other',
      ],
      maxUploadBytes: config.maxUploadBytes,
    });
  });

  const authLimiter = asyncRateLimit(15 * 60 * 1000, 12, 'Too many sign-in or account requests. Try again later.');
  const uploadLimiter = asyncRateLimit(60 * 60 * 1000, 10, 'Upload limit reached. Try again later.');
  const mutationLimiter = asyncRateLimit(60 * 1000, 40, 'Too many requests. Slow down and try again.');

  app.use('/api', (req, res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return verifyCsrf(req, res, next);
    next();
  });
  app.use('/api/auth/register', authLimiter);
  app.use('/api/auth/login', authLimiter);
  app.use('/api', mutationLimiter);

  app.use('/api/auth', authRouter({ db }));
  app.use('/api/mods/upload', requireAuth, uploadLimiter);
  app.use('/api/mods', (req, res, next) => {
    if (['POST', 'DELETE'].includes(req.method) && req.path !== '/upload') return requireAuth(req, res, next);
    if (req.path === '/upload' && req.method === 'POST') return requireAuth(req, res, next);
    if (req.path === '/favorites' && req.method === 'GET') return requireAuth(req, res, next);
    if (req.path === '/mine' && req.method === 'GET') return requireAuth(req, res, next);
    if (/^\/[^/]+\/(favorite|reviews|report)$/.test(req.path) && req.method === 'POST') return requireAuth(req, res, next);
    next();
  }, modsRouter({ db, config }));
  app.use('/api/profiles', profilesRouter({ db }));
  app.use('/api/admin', requireAuth, adminRouter({ db, config }));

  app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not found.' }));

  const publicDir = path.join(config.rootDir, 'public');
  app.get('/mod-maker.html', (_req, res, next) => {
    res.setHeader('Content-Security-Policy', [
      "default-src 'self'",
      "base-uri 'self'",
      "connect-src 'self'",
      "font-src 'self' data:",
      "form-action 'self'",
      "frame-ancestors 'self'",
      "img-src 'self' data: blob:",
      "media-src 'self' data: blob:",
      "object-src 'none'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
    ].join('; '));
    res.sendFile(path.join(publicDir, 'mod-maker.html'), (error) => {
      if (error) next(error);
    });
  });
  app.use(express.static(publicDir, {
    etag: true,
    maxAge: config.isProduction ? '1h' : 0,
    index: 'index.html',
    dotfiles: 'deny',
  }));
  app.get('/{*path}', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  app.use((error, _req, res, _next) => {
    if (res.headersSent) return;
    const status = Number.isInteger(error.status) ? error.status : 500;
    if (status >= 500) console.error('[BlockVault]', error);
    res.status(status).json({
      error: status >= 500 && config.isProduction
        ? 'An unexpected server error occurred.'
        : error.message || 'The request could not be completed.',
    });
  });

  app.locals.db = db;
  app.locals.sessionDb = sessionDb;
  app.locals.config = config;
  app.locals.close = () => {
    clearInterval(sessionCleanup);
    if (ownsDb) db.close();
    if (ownsSessionDb) sessionDb.close();
  };
  return app;
}

export { requireAuth };

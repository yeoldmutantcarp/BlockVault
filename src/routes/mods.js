import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { newId, sha256File } from '../security.js';
import { PACKAGE_TYPES, CATEGORIES, validateModInput, validateReview, validateReport, cleanText } from '../validation.js';
import { slugify, safeDownloadName, toModSummary, parsePositiveInt } from '../utils.js';
import { validatePackageArchive } from '../zip-validation.js';

function removeFile(filePath) {
  if (!filePath) return;
  try { fs.rmSync(filePath, { force: true }); } catch { /* cleanup is best effort */ }
}

const SUMMARY_SELECT = `
  SELECT m.*, u.username,
    COALESCE(AVG(r.rating), 0) AS rating_average,
    COUNT(r.id) AS rating_count
  FROM mods m
  JOIN users u ON u.id = m.owner_id
  LEFT JOIN reviews r ON r.mod_id = m.id
`;

export function modsRouter({ db, config }) {
  const router = Router();
  const upload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, callback) => callback(null, config.tempDir),
      filename: (_req, _file, callback) => callback(null, `${crypto.randomUUID()}.upload`),
    }),
    limits: { fileSize: config.maxUploadBytes, files: 1, fields: 12, fieldSize: 24 * 1024 },
  });

  router.get('/', (req, res) => {
    const page = parsePositiveInt(req.query.page, 1, 100000);
    const limit = parsePositiveInt(req.query.limit, 12, 48);
    const offset = (page - 1) * limit;
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 80) : '';
    const category = typeof req.query.category === 'string' && CATEGORIES.includes(req.query.category)
      ? req.query.category : '';
    const sort = ['newest', 'downloads', 'rating'].includes(req.query.sort) ? req.query.sort : 'newest';

    const conditions = ["m.status = 'published'"];
    const params = [];
    if (search) {
      conditions.push('(m.title LIKE ? ESCAPE \'\\\' OR m.description LIKE ? ESCAPE \'\\\' OR u.username LIKE ? ESCAPE \'\\\')');
      const pattern = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
      params.push(pattern, pattern, pattern);
    }
    if (category) {
      conditions.push('m.category = ?');
      params.push(category);
    }
    const where = conditions.join(' AND ');
    const order = sort === 'downloads'
      ? 'm.downloads DESC, m.published_at DESC'
      : sort === 'rating'
        ? 'rating_average DESC, rating_count DESC, m.published_at DESC'
        : 'm.published_at DESC, m.created_at DESC';

    const rows = db.prepare(`${SUMMARY_SELECT} WHERE ${where} GROUP BY m.id ORDER BY ${order} LIMIT ? OFFSET ?`)
      .all(...params, limit, offset);
    const total = db.prepare(`SELECT COUNT(*) AS total FROM mods m JOIN users u ON u.id = m.owner_id WHERE ${where}`).get(...params).total;
    res.json({
      items: rows.map(toModSummary),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      categories: CATEGORIES,
    });
  });

  router.get('/mine', (req, res) => {
    const rows = db.prepare(`${SUMMARY_SELECT} WHERE m.owner_id = ? GROUP BY m.id ORDER BY m.created_at DESC`)
      .all(req.user.id);
    res.json({ items: rows.map((row) => ({ ...toModSummary(row), status: row.status, moderationNote: row.moderation_note })) });
  });

  router.get('/favorites', (req, res) => {
    const rows = db.prepare(`${SUMMARY_SELECT}
      JOIN favorites f ON f.mod_id = m.id AND f.user_id = ?
      WHERE m.status = 'published'
      GROUP BY m.id ORDER BY f.created_at DESC
    `).all(req.user.id);
    res.json({ items: rows.map(toModSummary) });
  });

  router.post('/upload', (req, res, next) => {
    upload.single('package')(req, res, (error) => {
      if (error) {
        if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({ error: `The file is larger than the ${Math.round(config.maxUploadBytes / 1024 / 1024)} MB upload limit.` });
        }
        if (error instanceof multer.MulterError) return res.status(400).json({ error: `Upload error: ${error.message}` });
        return next(error);
      }
      next();
    });
  }, async (req, res) => {
    const temporaryPath = req.file?.path;
    try {
      if (!req.file) return res.status(400).json({ error: 'Choose a package file to upload.' });
      const metadata = validateModInput(req.body);
      const originalFilename = path.basename(req.file.originalname).slice(0, 180);
      const extension = path.extname(originalFilename).slice(1).toLowerCase();
      if (!PACKAGE_TYPES.includes(extension)) {
        removeFile(temporaryPath);
        return res.status(400).json({ error: 'Allowed package extensions are .mcpack, .mcaddon, .mcworld and .zip.' });
      }
      if (req.file.size < 22) {
        removeFile(temporaryPath);
        return res.status(400).json({ error: 'The uploaded file is too small to be a valid package archive.' });
      }
      await validatePackageArchive(temporaryPath, extension, config.maxUploadBytes);
      const id = newId();
      const storedFilename = `${id}.${extension}`;
      const destination = path.join(config.uploadDir, storedFilename);
      const sha256 = await sha256File(temporaryPath);
      fs.renameSync(temporaryPath, destination);

      const baseSlug = slugify(metadata.title);
      const slug = `${baseSlug}-${id.slice(0, 8)}`;
      try {
        db.prepare(`
          INSERT INTO mods(
            id, owner_id, title, slug, description, category, package_type,
            original_filename, stored_filename, file_size, sha256, game_version, pack_version,
            status, published_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', CURRENT_TIMESTAMP)
        `).run(
          id, req.user.id, metadata.title, slug, metadata.description, metadata.category,
          extension, originalFilename, storedFilename, req.file.size, sha256,
          metadata.gameVersion, metadata.packVersion,
        );
      } catch (error) {
        removeFile(destination);
        throw error;
      }

      res.status(201).json({
        item: {
          id,
          title: metadata.title,
          slug,
          status: 'published',
          packageType: extension,
          fileSize: req.file.size,
          createdAt: new Date().toISOString(),
        },
        message: 'Upload published. It is now visible in the public catalogue.',
      });
    } catch (error) {
      removeFile(temporaryPath);
      throw error;
    }
  });

  router.get('/:id', (req, res) => {
    const row = db.prepare(`${SUMMARY_SELECT} WHERE m.id = ? GROUP BY m.id`).get(req.params.id);
    if (!row) return res.status(404).json({ error: 'That upload could not be found.' });
    const canSeeUnpublished = req.user && (req.user.id === row.owner_id || req.user.role === 'admin');
    if (row.status !== 'published' && !canSeeUnpublished) {
      return res.status(404).json({ error: 'That upload could not be found.' });
    }
    const reviews = db.prepare(`
      SELECT r.id, r.rating, r.body, r.created_at, u.username
      FROM reviews r JOIN users u ON u.id = r.user_id
      WHERE r.mod_id = ? ORDER BY r.created_at DESC LIMIT 50
    `).all(row.id);
    const favoriteCount = db.prepare('SELECT COUNT(*) AS total FROM favorites WHERE mod_id = ?').get(row.id).total;
    const favorited = req.user
      ? Boolean(db.prepare('SELECT 1 FROM favorites WHERE user_id = ? AND mod_id = ?').get(req.user.id, row.id))
      : false;
    res.json({
      item: {
        ...toModSummary(row),
        status: row.status,
        moderationNote: canSeeUnpublished ? row.moderation_note : undefined,
        sha256: row.sha256,
        favoriteCount,
        favorited,
      },
      reviews: reviews.map((review) => ({
        id: review.id,
        rating: review.rating,
        body: review.body,
        createdAt: review.created_at,
        creator: { username: review.username },
      })),
    });
  });

  router.get('/:id/download', (req, res, next) => {
    const mod = db.prepare('SELECT * FROM mods WHERE id = ? AND status = ?').get(req.params.id, 'published');
    if (!mod) return res.status(404).json({ error: 'That published package could not be found.' });
    const filePath = path.join(config.uploadDir, mod.stored_filename);
    if (!fs.existsSync(filePath)) return res.status(410).json({ error: 'The stored package file is missing. Please report this upload.' });
    res.download(filePath, safeDownloadName(mod.original_filename), (error) => {
      if (error) {
        if (!res.headersSent) next(error);
        return;
      }
      db.prepare('UPDATE mods SET downloads = downloads + 1 WHERE id = ?').run(mod.id);
    });
  });

  router.post('/:id/favorite', (req, res) => {
    const mod = db.prepare("SELECT id FROM mods WHERE id = ? AND status = 'published'").get(req.params.id);
    if (!mod) return res.status(404).json({ error: 'That published upload could not be found.' });
    const existing = db.prepare('SELECT 1 FROM favorites WHERE user_id = ? AND mod_id = ?').get(req.user.id, mod.id);
    if (existing) {
      db.prepare('DELETE FROM favorites WHERE user_id = ? AND mod_id = ?').run(req.user.id, mod.id);
      return res.json({ favorited: false });
    }
    db.prepare('INSERT INTO favorites(user_id, mod_id) VALUES (?, ?)').run(req.user.id, mod.id);
    res.json({ favorited: true });
  });

  router.post('/:id/reviews', (req, res) => {
    const mod = db.prepare("SELECT id, owner_id FROM mods WHERE id = ? AND status = 'published'").get(req.params.id);
    if (!mod) return res.status(404).json({ error: 'That published upload could not be found.' });
    if (mod.owner_id === req.user.id) return res.status(403).json({ error: 'Creators cannot review their own uploads.' });
    const { rating, body } = validateReview(req.body);
    db.prepare(`
      INSERT INTO reviews(id, mod_id, user_id, rating, body)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(mod_id, user_id) DO UPDATE SET
        rating = excluded.rating,
        body = excluded.body,
        updated_at = CURRENT_TIMESTAMP
    `).run(newId(), mod.id, req.user.id, rating, body);
    res.status(201).json({ ok: true });
  });

  router.post('/:id/report', (req, res) => {
    const mod = db.prepare("SELECT id, owner_id FROM mods WHERE id = ? AND status = 'published'").get(req.params.id);
    if (!mod) return res.status(404).json({ error: 'That published upload could not be found.' });
    if (mod.owner_id === req.user.id) return res.status(403).json({ error: 'You cannot report your own upload.' });
    const { reason, details } = validateReport(req.body);
    try {
      db.prepare('INSERT INTO reports(id, mod_id, reporter_id, reason, details) VALUES (?, ?, ?, ?, ?)')
        .run(newId(), mod.id, req.user.id, reason, details);
    } catch (error) {
      if (String(error.code).startsWith('SQLITE_CONSTRAINT')) {
        return res.status(409).json({ error: 'You have already reported this upload.' });
      }
      throw error;
    }
    res.status(201).json({ ok: true, message: 'Report sent to the moderation queue.' });
  });

  router.delete('/:id', (req, res) => {
    const mod = db.prepare('SELECT * FROM mods WHERE id = ?').get(req.params.id);
    if (!mod) return res.status(404).json({ error: 'Upload not found.' });
    if (mod.owner_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'You can only remove your own uploads.' });
    }
    db.prepare('DELETE FROM mods WHERE id = ?').run(mod.id);
    removeFile(path.join(config.uploadDir, mod.stored_filename));
    res.json({ ok: true });
  });

  return router;
}

import { Router } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { newId } from '../security.js';
import { cleanText } from '../validation.js';
import { toModSummary, safeDownloadName } from '../utils.js';

const SUMMARY_SELECT = `
  SELECT m.*, u.username,
    COALESCE(AVG(r.rating), 0) AS rating_average,
    COUNT(r.id) AS rating_count
  FROM mods m JOIN users u ON u.id = m.owner_id
  LEFT JOIN reviews r ON r.mod_id = m.id
`;

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Administrator access is required.' });
  }
  next();
}

export function adminRouter({ db, config }) {
  const router = Router();
  router.use(requireAdmin);

  router.get('/overview', (_req, res) => {
    const counts = {
      users: db.prepare('SELECT COUNT(*) AS total FROM users').get().total,
      published: db.prepare("SELECT COUNT(*) AS total FROM mods WHERE status = 'published'").get().total,
      pending: db.prepare("SELECT COUNT(*) AS total FROM mods WHERE status = 'pending'").get().total,
      openReports: db.prepare("SELECT COUNT(*) AS total FROM reports WHERE status = 'open'").get().total,
    };
    res.json({ counts });
  });

  router.get('/mods/pending', (_req, res) => {
    const rows = db.prepare(`${SUMMARY_SELECT} WHERE m.status = 'pending' GROUP BY m.id ORDER BY m.created_at ASC`).all();
    res.json({ items: rows.map((row) => ({ ...toModSummary(row), ownerId: row.owner_id, sha256: row.sha256 })) });
  });

  router.get('/mods/:id/file', (req, res) => {
    const mod = db.prepare('SELECT * FROM mods WHERE id = ? AND status = ?').get(req.params.id, 'pending');
    if (!mod) return res.status(404).json({ error: 'Pending package not found.' });
    const filePath = path.join(config.uploadDir, mod.stored_filename);
    if (!fs.existsSync(filePath)) return res.status(410).json({ error: 'The package file is missing.' });
    res.download(filePath, safeDownloadName(mod.original_filename));
  });

  router.patch('/mods/:id/moderate', (req, res) => {
    const action = req.body.action;
    if (!['approve', 'reject', 'remove'].includes(action)) {
      return res.status(400).json({ error: 'Action must be approve, reject or remove.' });
    }
    const note = req.body.note === undefined || req.body.note === ''
      ? '' : cleanText(req.body.note, 1000, 'Moderator note', { allowEmpty: true });
    const mod = db.prepare('SELECT * FROM mods WHERE id = ?').get(req.params.id);
    if (!mod) return res.status(404).json({ error: 'Upload not found.' });
    if (action === 'approve' && mod.status !== 'pending') {
      return res.status(409).json({ error: 'Only pending uploads can be approved.' });
    }

    if (action === 'approve') {
      db.prepare(`UPDATE mods SET status = 'published', moderation_note = ?, published_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(note, mod.id);
    } else if (action === 'reject') {
      db.prepare(`UPDATE mods SET status = 'rejected', moderation_note = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .run(note, mod.id);
    } else {
      db.prepare(`UPDATE mods SET status = 'removed', moderation_note = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .run(note, mod.id);
      try { fs.rmSync(path.join(config.uploadDir, mod.stored_filename), { force: true }); } catch { /* moderation state remains saved */ }
    }
    db.prepare(`INSERT INTO moderation_events(id, moderator_id, mod_id, action, note) VALUES (?, ?, ?, ?, ?)`)
      .run(newId(), req.user.id, mod.id, action, note);
    res.json({ ok: true, status: action === 'approve' ? 'published' : action === 'reject' ? 'rejected' : 'removed' });
  });

  router.get('/reports', (req, res) => {
    const status = ['open', 'resolved', 'dismissed'].includes(req.query.status) ? req.query.status : 'open';
    const rows = db.prepare(`
      SELECT r.*, m.title AS mod_title, m.status AS mod_status,
        reporter.username AS reporter_username
      FROM reports r
      JOIN mods m ON m.id = r.mod_id
      JOIN users reporter ON reporter.id = r.reporter_id
      WHERE r.status = ? ORDER BY r.created_at ASC
    `).all(status);
    res.json({ items: rows.map((row) => ({
      id: row.id,
      modId: row.mod_id,
      modTitle: row.mod_title,
      modStatus: row.mod_status,
      reporter: row.reporter_username,
      reason: row.reason,
      details: row.details,
      status: row.status,
      createdAt: row.created_at,
    })) });
  });

  router.patch('/reports/:id', (req, res) => {
    const status = req.body.status;
    if (!['resolved', 'dismissed'].includes(status)) {
      return res.status(400).json({ error: 'Report status must be resolved or dismissed.' });
    }
    const note = req.body.note === undefined || req.body.note === ''
      ? '' : cleanText(req.body.note, 1000, 'Moderator note', { allowEmpty: true });
    const report = db.prepare('SELECT id FROM reports WHERE id = ?').get(req.params.id);
    if (!report) return res.status(404).json({ error: 'Report not found.' });
    db.prepare(`UPDATE reports SET status = ?, moderator_id = ?, moderator_note = ?, resolved_at = CURRENT_TIMESTAMP
      WHERE id = ?`).run(status, req.user.id, note, report.id);
    db.prepare(`INSERT INTO moderation_events(id, moderator_id, report_id, action, note)
      VALUES (?, ?, ?, ?, ?)`).run(newId(), req.user.id, report.id, `report-${status}`, note);
    res.json({ ok: true });
  });

  router.get('/events', (_req, res) => {
    const rows = db.prepare(`
      SELECT e.id, e.action, e.note, e.created_at, u.username AS moderator,
        m.title AS mod_title
      FROM moderation_events e
      JOIN users u ON u.id = e.moderator_id
      LEFT JOIN mods m ON m.id = e.mod_id
      ORDER BY e.created_at DESC LIMIT 100
    `).all();
    res.json({ items: rows });
  });

  return router;
}

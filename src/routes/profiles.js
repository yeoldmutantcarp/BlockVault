import { Router } from 'express';

export function profilesRouter({ db }) {
  const router = Router();

  router.get('/:username', (req, res) => {
    const user = db.prepare(`
      SELECT id, username, bio, role, created_at
      FROM users WHERE username = ? COLLATE NOCASE
    `).get(req.params.username);
    if (!user) return res.status(404).json({ error: 'Creator profile not found.' });

    const uploads = db.prepare(`
      SELECT m.id, m.title, m.slug, m.description, m.category, m.package_type,
        m.original_filename, m.file_size, m.game_version, m.pack_version,
        m.downloads, m.created_at, m.published_at,
        COALESCE(AVG(r.rating), 0) AS rating_average,
        COUNT(r.id) AS rating_count,
        u.username, m.owner_id
      FROM mods m JOIN users u ON u.id = m.owner_id
      LEFT JOIN reviews r ON r.mod_id = m.id
      WHERE m.owner_id = ? AND m.status = 'published'
      GROUP BY m.id ORDER BY m.published_at DESC
    `).all(user.id);
    res.json({
      creator: {
        id: user.id,
        username: user.username,
        bio: user.bio,
        createdAt: user.created_at,
        publishedCount: uploads.length,
      },
      uploads: uploads.map((row) => ({
        id: row.id,
        title: row.title,
        slug: row.slug,
        description: row.description,
        category: row.category,
        packageType: row.package_type,
        originalFilename: row.original_filename,
        fileSize: row.file_size,
        gameVersion: row.game_version,
        packVersion: row.pack_version,
        downloads: row.downloads,
        ratingAverage: Number(row.rating_average),
        ratingCount: Number(row.rating_count),
        createdAt: row.created_at,
        publishedAt: row.published_at,
      })),
    });
  });

  return router;
}

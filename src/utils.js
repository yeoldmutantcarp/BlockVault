import path from 'node:path';

export function slugify(value) {
  const slug = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || 'bedrock-upload';
}

export function safeDownloadName(originalFilename) {
  const baseName = path.basename(originalFilename).replace(/[\r\n"\\]/g, '_');
  return baseName.slice(0, 180) || 'bedrock-package.zip';
}

export function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    bio: user.bio,
    role: user.role,
    createdAt: user.created_at,
  };
}

export function privateUser(user) {
  if (!user) return null;
  return {
    ...publicUser(user),
    email: user.email,
  };
}

export function toModSummary(row) {
  return {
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
    ratingAverage: Number(row.rating_average ?? 0),
    ratingCount: Number(row.rating_count ?? 0),
    createdAt: row.created_at,
    publishedAt: row.published_at,
    creator: row.username ? { username: row.username, id: row.owner_id } : undefined,
  };
}

export function parsePositiveInt(value, fallback, max = 100) {
  const number = Number.parseInt(value, 10);
  if (!Number.isInteger(number) || number < 1) return fallback;
  return Math.min(number, max);
}

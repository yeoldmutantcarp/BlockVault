import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function intFromEnv(name, fallback, min, max) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} must be an integer from ${min} to ${max}.`);
  }
  return parsed;
}

export function loadConfig(overrides = {}) {
  const nodeEnv = overrides.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const dataDirValue = overrides.dataDir ?? process.env.DATA_DIR ?? './data';
  const dataDir = path.isAbsolute(dataDirValue)
    ? dataDirValue
    : path.resolve(ROOT, dataDirValue);
  const sessionSecret = overrides.sessionSecret ?? process.env.SESSION_SECRET ?? (
    nodeEnv === 'production' ? '' : 'development-only-change-this-session-secret-please'
  );

  if (nodeEnv === 'production' && sessionSecret.length < 32) {
    throw new Error('SESSION_SECRET must contain at least 32 characters in production.');
  }

  return Object.freeze({
    rootDir: ROOT,
    nodeEnv,
    host: overrides.host ?? process.env.HOST ?? '127.0.0.1',
    port: overrides.port ?? intFromEnv('PORT', 3000, 1, 65535),
    dataDir,
    databasePath: overrides.databasePath ?? path.join(dataDir, 'blockvault.sqlite'),
    sessionDatabasePath: overrides.sessionDatabasePath ?? path.join(dataDir, 'sessions.sqlite'),
    uploadDir: overrides.uploadDir ?? path.join(dataDir, 'uploads'),
    tempDir: overrides.tempDir ?? path.join(dataDir, 'tmp'),
    maxUploadBytes: overrides.maxUploadBytes ?? intFromEnv('MAX_UPLOAD_MB', 50, 1, 500) * 1024 * 1024,
    sessionDays: overrides.sessionDays ?? intFromEnv('SESSION_DAYS', 7, 1, 30),
    sessionSecret,
    trustProxy: overrides.trustProxy ?? (process.env.TRUST_PROXY === '1'),
    isProduction: nodeEnv === 'production',
  });
}

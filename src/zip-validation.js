import yauzl from 'yauzl';
import path from 'node:path';

const MAX_ENTRIES = 15000;
const MAX_EXPANDED_BYTES = 1024 * 1024 * 1024;
const MAX_COMPRESSION_RATIO = 500;
const MAX_MANIFEST_BYTES = 1024 * 1024;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function archiveError(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function openZipFromFile(filePath) {
  return new Promise((resolve, reject) => {
    yauzl.open(filePath, {
      lazyEntries: true,
      autoClose: false,
      decodeStrings: true,
      validateEntrySizes: true,
    }, (error, zipFile) => {
      if (error) return reject(archiveError('The uploaded file is not a readable ZIP package.'));
      resolve(zipFile);
    });
  });
}

function openZipFromBuffer(buffer) {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, {
      lazyEntries: true,
      autoClose: false,
      decodeStrings: true,
      validateEntrySizes: true,
    }, (error, zipFile) => {
      if (error) return reject(archiveError('A nested Minecraft package is not a readable ZIP archive.'));
      resolve(zipFile);
    });
  });
}

function isUnsafeEntryName(entryName) {
  if (typeof entryName !== 'string' || entryName.includes('\0')) return true;
  const normalized = entryName.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) return true;
  return normalized.split('/').some((part) => part === '..');
}

function validVersion(value) {
  if (Array.isArray(value)) {
    return value.length === 3 && value.every((part) => Number.isSafeInteger(part) && part >= 0);
  }
  return typeof value === 'string' && /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(value);
}

function isBedrockManifest(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (!Number.isSafeInteger(value.format_version) || value.format_version < 1) return false;
  const header = value.header;
  if (!header || typeof header !== 'object' || Array.isArray(header)) return false;
  if (typeof header.name !== 'string' || header.name.trim().length === 0) return false;
  if (typeof header.uuid !== 'string' || !UUID_PATTERN.test(header.uuid)) return false;
  if (!validVersion(header.version)) return false;
  if (!Array.isArray(value.modules) || value.modules.length === 0) return false;

  const identifiers = [header.uuid.toLowerCase()];
  for (const module of value.modules) {
    if (!module || typeof module !== 'object' || Array.isArray(module)) return false;
    if (typeof module.type !== 'string' || module.type.trim().length === 0) return false;
    if (typeof module.uuid !== 'string' || !UUID_PATTERN.test(module.uuid)) return false;
    if (!validVersion(module.version)) return false;
    identifiers.push(module.uuid.toLowerCase());
  }
  return new Set(identifiers).size === identifiers.length;
}

function readEntry(zip, entry, captureLimit = 0) {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => {
      if (error) return reject(archiveError('A package file could not be read.'));
      const chunks = captureLimit > 0 ? [] : null;
      let size = 0;
      stream.on('data', (chunk) => {
        size += chunk.length;
        if (captureLimit > 0) {
          if (size > captureLimit) {
            stream.destroy();
            reject(archiveError('A package metadata file or nested archive is larger than the validation limit.'));
            return;
          }
          chunks.push(chunk);
        }
      });
      stream.on('error', () => reject(archiveError('A package file could not be read.')));
      stream.on('end', () => resolve({ size, buffer: chunks ? Buffer.concat(chunks) : null }));
    });
  });
}

function validateManifestBuffer(buffer) {
  try {
    const manifest = JSON.parse(buffer.toString('utf8'));
    if (!isBedrockManifest(manifest)) {
      throw archiveError('A manifest.json file is missing required Bedrock pack identity or module fields.');
    }
    return true;
  } catch (error) {
    if (error.status === 400) throw error;
    throw archiveError('A manifest.json file contains invalid JSON.');
  }
}

async function scanArchive(zip, extension, nestedArchiveLimit, depth = 0, budget = { entries: 0, expandedBytes: 0 }) {
  if (depth > 3) {
    try { zip.close(); } catch { /* already closed */ }
    throw archiveError('The package contains too many levels of nested archives.');
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let entries = 0;
    let expandedBytes = 0;
    let fileEntries = 0;
    let packManifestCount = 0;
    let validAddonAssets = 0;
    let levelDatFound = false;

    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      try { zip.close(); } catch { /* already closed */ }
      if (error) reject(error);
      else resolve(value);
    };

    zip.on('error', () => finish(archiveError('The uploaded package archive is damaged or invalid.')));
    zip.on('entry', (entry) => {
      entries += 1;
      budget.entries += 1;
      if (budget.entries > MAX_ENTRIES) return finish(archiveError('The package contains too many archive entries.'));
      if (isUnsafeEntryName(entry.fileName)) return finish(archiveError('The package contains an unsafe file path.'));
      if (entry.fileName.endsWith('/')) {
        zip.readEntry();
        return;
      }

      fileEntries += 1;
      if (!Number.isSafeInteger(entry.uncompressedSize) || !Number.isSafeInteger(entry.compressedSize)
          || entry.uncompressedSize < 0 || entry.compressedSize < 0) {
        return finish(archiveError('The package contains invalid archive entry sizes.'));
      }
      expandedBytes += entry.uncompressedSize;
      budget.expandedBytes += entry.uncompressedSize;
      if (budget.expandedBytes > MAX_EXPANDED_BYTES) return finish(archiveError('The expanded package would be too large to process safely.'));
      const compressed = Math.max(1, entry.compressedSize);
      if (entry.uncompressedSize / compressed > MAX_COMPRESSION_RATIO) {
        return finish(archiveError('The package has an unusually high compression ratio and was rejected.'));
      }

      const normalizedName = entry.fileName.replace(/\\/g, '/');
      const lowerName = normalizedName.toLowerCase();
      const parts = lowerName.split('/');
      const isRootManifest = lowerName === 'manifest.json';
      const isAddonFolderManifest = extension === 'mcaddon'
        && parts.length === 2 && parts[1] === 'manifest.json';
      const isRootLevelDat = lowerName === 'level.dat';
      const nestedType = extension === 'mcaddon'
        ? (path.posix.extname(lowerName) === '.mcpack' ? 'mcpack'
          : path.posix.extname(lowerName) === '.mcworld' ? 'mcworld' : null)
        : null;
      const shouldCaptureManifest = (extension === 'mcpack' && isRootManifest) || isAddonFolderManifest;
      const captureLimit = shouldCaptureManifest
        ? MAX_MANIFEST_BYTES
        : nestedType ? nestedArchiveLimit : 0;

      if (extension === 'mcpack' && isRootManifest) packManifestCount += 1;
      if (extension === 'mcworld' && isRootLevelDat) levelDatFound = true;

      readEntry(zip, entry, captureLimit).then(async ({ size, buffer }) => {
        try {
          if (size !== entry.uncompressedSize) throw archiveError('A package file does not match its declared archive size.');
          if (isRootManifest && extension === 'mcpack') {
            validateManifestBuffer(buffer);
          } else if (isAddonFolderManifest) {
            validateManifestBuffer(buffer);
            validAddonAssets += 1;
          } else if (nestedType) {
            const nestedZip = await openZipFromBuffer(buffer);
            await scanArchive(nestedZip, nestedType, nestedArchiveLimit, depth + 1, budget);
            validAddonAssets += 1;
          }
          zip.readEntry();
        } catch (error) {
          finish(error.status === 400 ? error : archiveError('A nested Minecraft package could not be validated.'));
        }
      }).catch((error) => finish(error));
    });

    zip.on('end', () => {
      if (fileEntries === 0) return finish(archiveError('The archive contains no files.'));
      if (extension === 'mcpack' && packManifestCount === 0) {
        return finish(archiveError('A .mcpack must contain manifest.json at the root of the archive.'));
      }
      if (extension === 'mcworld' && !levelDatFound) {
        return finish(archiveError('A .mcworld must contain level.dat at the root of the archive.'));
      }
      if (extension === 'mcaddon' && validAddonAssets === 0) {
        return finish(archiveError('A .mcaddon must contain at least one valid pack folder, .mcpack file, or .mcworld file.'));
      }
      finish(null, { entries, expandedBytes, validAddonAssets, levelDatFound });
    });

    zip.readEntry();
  });
}

export async function validatePackageArchive(filePath, extension, maxNestedBytes = 50 * 1024 * 1024) {
  const zip = await openZipFromFile(filePath);
  return scanArchive(zip, extension, maxNestedBytes, 0, { entries: 0, expandedBytes: 0 });
}

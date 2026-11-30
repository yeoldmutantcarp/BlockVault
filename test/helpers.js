import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.js';

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (-(crc & 1) & 0xedb88320);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function createBedrockManifest(name = 'Integration Test Pack') {
  return JSON.stringify({
    format_version: 2,
    header: {
      name,
      description: 'Generated only as a local test fixture.',
      uuid: crypto.randomUUID(),
      version: [1, 0, 0],
      min_engine_version: [1, 20, 0],
    },
    modules: [{
      description: 'Local integration test module.',
      type: 'data',
      uuid: crypto.randomUUID(),
      version: [1, 0, 0],
    }],
  });
}

export function createZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, contentValue] of Object.entries(entries)) {
    const fileName = Buffer.from(name);
    const content = Buffer.from(contentValue);
    const crc = crc32(content);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(content.length, 18);
    local.writeUInt32LE(content.length, 22);
    local.writeUInt16LE(fileName.length, 26);
    locals.push(local, fileName, content);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(content.length, 20);
    central.writeUInt32LE(content.length, 24);
    central.writeUInt16LE(fileName.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, fileName);
    offset += local.length + fileName.length + content.length;
  }
  const centralDirectory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralDirectory, end]);
}

export async function testEnvironment() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blockvault-test-'));
  const config = {
    rootDir: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
    nodeEnv: 'test',
    host: '127.0.0.1',
    port: 0,
    dataDir: root,
    databasePath: path.join(root, 'db.sqlite'),
    sessionDatabasePath: path.join(root, 'sessions.sqlite'),
    uploadDir: path.join(root, 'uploads'),
    tempDir: path.join(root, 'tmp'),
    maxUploadBytes: 2 * 1024 * 1024,
    sessionDays: 1,
    sessionSecret: crypto.randomBytes(32).toString('hex'),
    trustProxy: false,
    isProduction: false,
  };
  const app = createApp({ config });
  return {
    app,
    root,
    close() {
      app.locals.close();
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

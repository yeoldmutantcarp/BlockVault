import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { testEnvironment, createZip, createBedrockManifest } from './helpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readPublic = (name) => fs.readFileSync(path.join(ROOT, 'public', name), 'utf8');

test('BlockVault serves the built-in Forge maker with a same-origin iframe policy', async () => {
  const environment = await testEnvironment();
  try {
    const response = await request(environment.app).get('/mod-maker.html').expect(200);
    assert.match(response.headers['content-security-policy'], /frame-ancestors 'self'/);
    assert.match(response.headers['content-security-policy'], /script-src 'self' 'unsafe-inline'/);
    assert.match(response.text, /BlockVault Forge/);
    assert.match(response.text, /blockvault:forge-package/);
  } finally {
    environment.close();
  }
});

test('the catalogue exposes the Mod Maker and connects its generated package to the upload flow', () => {
  const index = readPublic('index.html');
  const app = readPublic('app.js');
  const styles = readPublic('styles.css');
  assert.ok(index.includes('data-page="maker"'));
  assert.ok(index.includes('id="modMakerFrame"'));
  assert.ok(app.includes('receiveMakerPackage'));
  assert.ok(app.includes('pendingMakerFile'));
  assert.ok(app.includes("'/api/mods/upload'"));
  assert.ok(styles.includes('.mod-maker-frame'));
});

test('generated behavior and resource pack folders are accepted as a .mcaddon upload', async () => {
  const environment = await testEnvironment();
  try {
    const owner = request.agent(environment.app);
    const csrf = (await owner.get('/api/bootstrap').expect(200)).body.csrfToken;
    const registered = await owner.post('/api/auth/register')
      .set('x-csrf-token', csrf)
      .send({
        username: 'ForgeCreator',
        email: 'forge@example.test',
        password: 'a sufficiently long password 123',
        acceptedRules: true,
      }).expect(201);
    const archive = createZip({
      'my_addon_BP/manifest.json': createBedrockManifest('Forge behavior pack'),
      'my_addon_RP/manifest.json': createBedrockManifest('Forge resource pack'),
    });
    const upload = await owner.post('/api/mods/upload')
      .set('x-csrf-token', registered.body.csrfToken)
      .field('title', 'Generated Forge Add-on')
      .field('description', 'A generated add-on package from the built-in BlockVault Forge maker.')
      .field('category', 'Add-ons')
      .field('gameVersion', '1.21.0')
      .field('packVersion', '1.0.0')
      .attach('package', archive, { filename: 'my_addon.mcaddon', contentType: 'application/octet-stream' })
      .expect(201);
    assert.equal(upload.body.item.status, 'published');
    assert.equal(upload.body.item.packageType, 'mcaddon');
  } finally {
    environment.close();
  }
});

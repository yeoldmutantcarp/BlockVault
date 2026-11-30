import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { testEnvironment, createZip, createBedrockManifest } from './helpers.js';

async function register(agent, username, email) {
  const token = (await agent.get('/api/bootstrap').expect(200)).body.csrfToken;
  const response = await agent.post('/api/auth/register').set('x-csrf-token', token).send({
    username,
    email,
    password: 'this is a valid long password 123',
    acceptedRules: true,
  }).expect(201);
  return response.body.csrfToken;
}

function uploadPackage(agent, token, archive, title = 'Test Add-on', filename = 'test-addon.mcpack') {
  return agent.post('/api/mods/upload')
    .set('x-csrf-token', token)
    .field('title', title)
    .field('description', 'A real test package uploaded by an integration test.')
    .field('category', 'Add-ons')
    .field('gameVersion', '1.21.0')
    .field('packVersion', '1.0.0')
    .attach('package', archive, { filename, contentType: 'application/octet-stream' });
}

test('only valid ZIP add-on packages are accepted; uploads remain pending until moderated', async () => {
  const environment = await testEnvironment();
  try {
    const owner = request.agent(environment.app);
    const token = await register(owner, 'PackageOwner', 'owner@example.test');
    const invalid = await uploadPackage(owner, token, Buffer.alloc(32, 0)).expect(400);
    assert.match(invalid.body.error, /ZIP/i);

    const archive = createZip({ 'manifest.json': createBedrockManifest('Test Add-on') });
    const created = await uploadPackage(owner, token, archive).expect(201);
    assert.equal(created.body.item.status, 'pending');
    assert.equal((await owner.get('/api/mods').expect(200)).body.pagination.total, 0);
    const mine = await owner.get('/api/mods/mine').expect(200);
    assert.equal(mine.body.items.length, 1);
    assert.equal(mine.body.items[0].status, 'pending');

    environment.app.locals.db.prepare("UPDATE users SET role = 'admin' WHERE username = ?").run('PackageOwner');
    const detail = await owner.get(`/api/mods/${created.body.item.id}`).expect(200);
    assert.equal(detail.body.item.status, 'pending');
    const adminToken = (await owner.get('/api/bootstrap')).body.csrfToken;
    await owner.patch(`/api/admin/mods/${created.body.item.id}/moderate`)
      .set('x-csrf-token', adminToken).send({ action: 'approve', note: 'Automated integration test approval.' }).expect(200);

    const publicList = await owner.get('/api/mods').expect(200);
    assert.equal(publicList.body.pagination.total, 1);
    const downloaded = await owner.get(`/api/mods/${created.body.item.id}/download`).expect(200);
    assert.equal(downloaded.body.length, archive.length);
    const afterDownload = await owner.get(`/api/mods/${created.body.item.id}`).expect(200);
    assert.equal(afterDownload.body.item.downloads, 1);
    assert.equal(afterDownload.body.item.sha256.length, 64);
    assert.equal(fs.existsSync(path.join(environment.root, 'uploads', `${created.body.item.id}.mcpack`)), true);
  } finally {
    environment.close();
  }
});

test('real .mcaddon layouts and .mcworld files are accepted; incomplete manifests are rejected', async () => {
  const environment = await testEnvironment();
  try {
    const creator = request.agent(environment.app);
    const token = await register(creator, 'FormatCreator', 'format@example.test');

    const incompletePack = createZip({ 'manifest.json': '{"header":{},"modules":[]}' });
    await uploadPackage(creator, token, incompletePack, 'Incomplete Pack').expect(400);

    const innerPack = createZip({ 'manifest.json': createBedrockManifest('Bundled Behaviour Pack') });
    const addonBundle = createZip({ 'BundledBehaviour.mcpack': innerPack });
    const addon = await uploadPackage(creator, token, addonBundle, 'Bundled Add-on', 'bundled-addon.mcaddon').expect(201);
    assert.equal(addon.body.item.packageType, 'mcaddon');

    const folderAddon = createZip({ 'BehaviourPack/manifest.json': createBedrockManifest('Folder Pack') });
    const folderResult = await uploadPackage(creator, token, folderAddon, 'Folder Add-on', 'folder-addon.mcaddon').expect(201);
    assert.equal(folderResult.body.item.packageType, 'mcaddon');

    const worldArchive = createZip({ 'level.dat': Buffer.from('test-world-level-data') });
    const world = await uploadPackage(creator, token, worldArchive, 'World Test', 'world-test.mcworld').expect(201);
    assert.equal(world.body.item.packageType, 'mcworld');
  } finally {
    environment.close();
  }
});

test('archive paths are checked and upload ownership is enforced', async () => {
  const environment = await testEnvironment();
  try {
    const owner = request.agent(environment.app);
    const token = await register(owner, 'OwnerAccount', 'owner2@example.test');
    const unsafeZip = createZip({ '../escape.txt': 'not allowed', 'manifest.json': createBedrockManifest() });
    await uploadPackage(owner, token, unsafeZip).expect(400);

    const stranger = request.agent(environment.app);
    const strangerToken = await register(stranger, 'StrangerAccount', 'stranger@example.test');
    const archive = createZip({ 'manifest.json': createBedrockManifest('Ownership Test Pack') });
    const upload = await uploadPackage(owner, token, archive, 'Another Test Pack').expect(201);
    await stranger.delete(`/api/mods/${upload.body.item.id}`)
      .set('x-csrf-token', strangerToken).expect(403);
    await owner.delete(`/api/mods/${upload.body.item.id}`)
      .set('x-csrf-token', token).expect(200);
  } finally {
    environment.close();
  }
});

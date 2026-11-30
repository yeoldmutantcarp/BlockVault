import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { testEnvironment, createZip, createBedrockManifest } from './helpers.js';

async function makeAccount(agent, username, email) {
  const csrf = (await agent.get('/api/bootstrap').expect(200)).body.csrfToken;
  const created = await agent.post('/api/auth/register').set('x-csrf-token', csrf).send({
    username,
    email,
    password: 'long community test password 2026',
    acceptedRules: true,
  }).expect(201);
  return created.body.csrfToken;
}

test('favourites, reviews, reports, public profiles and report moderation persist', async () => {
  const environment = await testEnvironment();
  try {
    const creator = request.agent(environment.app);
    const creatorToken = await makeAccount(creator, 'CommunityCreator', 'creator@community.test');
    const packageBuffer = createZip({ 'manifest.json': createBedrockManifest('Community Test Pack') });
    const uploaded = await creator.post('/api/mods/upload')
      .set('x-csrf-token', creatorToken)
      .field('title', 'Community Test Pack')
      .field('description', 'A complete package used to exercise community interactions in tests.')
      .field('category', 'Add-ons')
      .attach('package', packageBuffer, { filename: 'community-pack.mcpack' })
      .expect(201);

    environment.app.locals.db.prepare("UPDATE users SET role = 'admin' WHERE username = 'CommunityCreator'").run();
    await creator.patch(`/api/admin/mods/${uploaded.body.item.id}/moderate`)
      .set('x-csrf-token', creatorToken)
      .send({ action: 'approve', note: '' }).expect(200);

    const player = request.agent(environment.app);
    const playerToken = await makeAccount(player, 'CommunityPlayer', 'player@community.test');
    await player.post(`/api/mods/${uploaded.body.item.id}/favorite`)
      .set('x-csrf-token', playerToken).send({}).expect(200);
    const favorites = await player.get('/api/mods/favorites').expect(200);
    assert.equal(favorites.body.items.length, 1);
    assert.equal(favorites.body.items[0].title, 'Community Test Pack');

    await player.post(`/api/mods/${uploaded.body.item.id}/reviews`)
      .set('x-csrf-token', playerToken)
      .send({ rating: 5, body: 'The package installed correctly in this test fixture.' }).expect(201);
    const detail = await player.get(`/api/mods/${uploaded.body.item.id}`).expect(200);
    assert.equal(detail.body.item.ratingAverage, 5);
    assert.equal(detail.body.item.ratingCount, 1);
    assert.equal(detail.body.reviews[0].creator.username, 'CommunityPlayer');

    const report = await player.post(`/api/mods/${uploaded.body.item.id}/report`)
      .set('x-csrf-token', playerToken)
      .send({ reason: 'Misleading description', details: 'Test report details.' }).expect(201);
    assert.equal(report.body.ok, true);
    await player.post(`/api/mods/${uploaded.body.item.id}/report`)
      .set('x-csrf-token', playerToken)
      .send({ reason: 'Misleading description' }).expect(409);

    const creatorSearch = await player.get('/api/mods?search=CommunityCreator').expect(200);
    assert.equal(creatorSearch.body.items.length, 1);
    assert.equal(creatorSearch.body.items[0].title, 'Community Test Pack');

    const publicProfile = await player.get('/api/profiles/CommunityCreator').expect(200);
    assert.equal(publicProfile.body.creator.publishedCount, 1);
    assert.equal(publicProfile.body.uploads[0].title, 'Community Test Pack');

    const openReports = await creator.get('/api/admin/reports?status=open').expect(200);
    assert.equal(openReports.body.items.length, 1);
    await creator.patch(`/api/admin/reports/${openReports.body.items[0].id}`)
      .set('x-csrf-token', creatorToken)
      .send({ status: 'resolved', note: 'Handled by automated test.' }).expect(200);
    const resolved = await creator.get('/api/admin/reports?status=resolved').expect(200);
    assert.equal(resolved.body.items.length, 1);
  } finally {
    environment.close();
  }
});

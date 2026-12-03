import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { testEnvironment } from './helpers.js';

async function getToken(agent) {
  const response = await agent.get('/api/bootstrap').expect(200);
  return response.body.csrfToken;
}

test('new accounts are real database accounts and the public catalogue starts empty', async () => {
  const environment = await testEnvironment();
  try {
    const agent = request.agent(environment.app);
    const token = await getToken(agent);
    const response = await agent.post('/api/auth/register')
      .set('x-csrf-token', token)
      .send({
        username: 'BlockTester',
        email: 'blocktester@example.test',
        password: 'correct horse battery staple 42',
        acceptedRules: true,
      }).expect(201);

    assert.equal(response.body.user.username, 'BlockTester');
    assert.equal(response.body.user.role, 'member');
    assert.equal(typeof response.body.csrfToken, 'string');
    assert.equal((await agent.get('/api/mods').expect(200)).body.pagination.total, 0);
    assert.equal(environment.app.locals.db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
  } finally {
    environment.close();
  }
});

test('registration rejects duplicate usernames and missing CSRF tokens', async () => {
  const environment = await testEnvironment();
  try {
    const agent = request.agent(environment.app);
    const token = await getToken(agent);
    const details = {
      username: 'SameName',
      email: 'same@example.test',
      password: 'another correct horse battery 43',
      acceptedRules: true,
    };
    const registration = await agent.post('/api/auth/register')
      .set('x-csrf-token', token).send(details).expect(201);
    // Registration regenerates the session, so all subsequent writes must use
    // the newly issued token rather than the pre-registration bootstrap token.
    await agent.post('/api/auth/register').set('x-csrf-token', registration.body.csrfToken)
      .send({ ...details, email: 'different@example.test' }).expect(409);
    await agent.post('/api/auth/logout').expect(403);
  } finally {
    environment.close();
  }
});

test('login requires valid credentials and returns a rotated CSRF token', async () => {
  const environment = await testEnvironment();
  try {
    const agent = request.agent(environment.app);
    const firstToken = await getToken(agent);
    await agent.post('/api/auth/register').set('x-csrf-token', firstToken).send({
      username: 'LoginUser',
      email: 'login@example.test',
      password: 'this password is long enough 44',
      acceptedRules: true,
    }).expect(201);
    await agent.post('/api/auth/logout').set('x-csrf-token', (await agent.get('/api/bootstrap')).body.csrfToken).expect(200);
    const token = await getToken(agent);
    const login = await agent.post('/api/auth/login').set('x-csrf-token', token)
      .send({ identity: 'login@example.test', password: 'this password is long enough 44' }).expect(200);
    assert.equal(login.body.user.username, 'LoginUser');
    assert.notEqual(login.body.csrfToken, token);
    await agent.post('/api/auth/login').set('x-csrf-token', login.body.csrfToken)
      .send({ identity: 'login@example.test', password: 'incorrect password' }).expect(401);
  } finally {
    environment.close();
  }
});

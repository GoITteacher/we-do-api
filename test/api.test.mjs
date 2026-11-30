import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import SwaggerParser from '@apidevtools/swagger-parser';
import serverless from 'serverless-http';
import { createApp } from '../dist/app.js';
import { loadConfig } from '../dist/config.js';
import { googleVerifier } from '../dist/services/auth.js';
import { ApiError } from '../dist/utils/http.js';
import { User, Session, Family, Category, Product, ShoppingItem, Task } from '../dist/database/models/index.js';
import { swaggerSpec } from '../dist/docs/swagger.js';

let repl, app;
const config = { mongoUri: '', googleClientIds: ['test-client.apps.googleusercontent.com'], frontendUrl: 'http://localhost:5173', allowedOrigins: ['http://localhost:5173'], production: false, cookieSameSite: 'lax', sessionDays: 30 };
const models = [User, Session, Family, Category, Product, ShoppingItem, Task];
before(async () => {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(repl.getUri());
  await Promise.all(models.map(model => model.init()));
  app = createApp(config, { connect: async () => {}, verifyGoogle: async credential => {
    if (credential === 'invalid') throw new ApiError(401, 'INVALID_GOOGLE_TOKEN', 'Google credential is invalid or expired');
    return { sub: credential, email: `${credential}@gmail.com`, name: credential };
  } });
});
after(async () => { await mongoose.disconnect(); await repl?.stop(); });
const loginRequest = (credential, agent = request.agent(app)) => agent.post('/api/auth/google').set('Origin', config.frontendUrl).set('X-Requested-With', 'we-do-web').send({ credential });
async function login(name) {
  const agent = request.agent(app), response = await loginRequest(name, agent).expect(200);
  const { csrfToken, user } = response.body.data;
  assert.equal(user.googleSub, undefined);
  const send = (method, path, body) => {
    const req = agent[method](`/api${path}`).set('X-CSRF-Token', csrfToken);
    return body === undefined ? req : req.send(body);
  };
  return { agent, csrfToken, user, send };
}
async function createFamily(person, name = 'Family') { return (await person.send('post', '/families', { name }).expect(201)).body.data; }
async function invite(person, family) { return (await person.send('post', `/families/${family._id}/invitation`, {}).expect(201)).body.data; }

test('session, Google rejection, login CSRF protection, validation, expiry and logout', async () => {
  await request(app).get('/api/auth/me').expect(401);
  await loginRequest('invalid').expect(401);
  await request(app).post('/api/auth/google').send({ credential: 'owner' }).expect(403);
  await loginRequest('').expect(400);
  const person = await login('session-user');
  await person.agent.post('/api/families').send({ name: 'blocked' }).expect(403);
  const csrf = await person.agent.get('/api/auth/csrf').expect(200);
  assert.equal(csrf.body.data.csrfToken, person.csrfToken);
  await person.agent.get('/api/auth/me?unexpected=1').expect(400);
  const invalid = await person.send('post', '/families', { name: ' ', role: 'admin' }).expect(400);
  assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');
  assert.ok(invalid.body.error.details.some(d => d.field === 'body.name'));
  await person.send('post', '/auth/logout').expect(204);
  await person.agent.get('/api/auth/me').expect(401);
  const expiring = await login('expiry-user');
  await Session.updateMany({ userId: expiring.user._id }, { expiresAt: new Date(Date.now() - 1000) });
  await expiring.agent.get('/api/auth/me').expect(401);
  const repeated = await login('same-google-sub');
  await login('same-google-sub');
  assert.equal(await User.countDocuments({ googleSub: 'same-google-sub' }), 1);
  assert.match((await loginRequest('cookie-check')).headers['set-cookie'][0], /HttpOnly/);
  const malformed = await person.agent.post('/api/auth/google').set('Origin', config.frontendUrl).set('X-Requested-With', 'we-do-web').set('Content-Type', 'application/json').send('{').expect(400);
  assert.equal(malformed.body.error.code, 'VALIDATION_ERROR');
  assert.equal(repeated.user.password, undefined);
});

test('families, owner permissions, invite rotation/revocation/expiry and member removal', async () => {
  const owner = await login('family-owner'), member = await login('family-member'), outsider = await login('family-outsider');
  const family = await createFamily(owner);
  assert.equal(family.revision, undefined);
  assert.deepEqual(family.members, [owner.user._id]);
  const path = `/families/${family._id}`;
  await outsider.send('get', path).expect(404);
  const first = await invite(owner, family);
  assert.ok(first.url.includes('/join#token='));
  const rotated = await invite(owner, family);
  await member.send('post', `/invitations/${first.token}/accept`).expect(404);
  await member.send('get', `/invitations/${rotated.token}`).expect(200);
  await member.send('post', `/invitations/${rotated.token}/accept`).expect(200);
  await member.send('post', `/invitations/${rotated.token}/accept`).expect(200);
  const detail = (await owner.send('get', path).expect(200)).body.data;
  assert.equal(detail.members.length, 2);
  assert.equal(detail.members[0].email, undefined);
  assert.equal(detail.inviteHash, undefined);
  await member.send('patch', path, { name: 'No' }).expect(403);
  await member.send('post', `${path}/invitation`, {}).expect(403);
  await member.send('delete', path).expect(403);
  await owner.send('delete', `${path}/members/${owner.user._id}`).expect(409);
  await owner.send('patch', `${path}/owner`, { ownerId: outsider.user._id }).expect(400);
  await owner.send('delete', `${path}/invitation`).expect(204);
  await outsider.send('post', `/invitations/${rotated.token}/accept`).expect(404);
  const expired = await invite(owner, family);
  await Family.updateOne({ _id: family._id }, { inviteExpiresAt: new Date(Date.now() - 1000) });
  await outsider.send('post', `/invitations/${expired.token}/accept`).expect(404);
  await owner.send('patch', `${path}/owner`, { ownerId: member.user._id }).expect(200);
  await owner.send('delete', `${path}/members/${owner.user._id}`).expect(204);
  await owner.send('get', path).expect(404);
  await member.send('patch', path, { name: 'Renamed' }).expect(200);
  await member.send('delete', path).expect(204);
});

test('catalog, shopping and tasks CRUD, attribution, references, filtering and cleanup', async () => {
  const owner = await login('crud-owner'), member = await login('crud-member');
  const family = await createFamily(owner), otherFamily = await createFamily(owner, 'Other');
  const path = `/families/${family._id}`, other = `/families/${otherFamily._id}`;
  const link = await invite(owner, family);
  await member.send('post', `/invitations/${link.token}/accept`).expect(200);
  const category = (await owner.send('post', `${path}/categories`, { name: 'Groceries' }).expect(201)).body.data;
  await owner.send('post', `${path}/categories`, { name: 'Groceries' }).expect(409);
  const foreignCategory = (await owner.send('post', `${other}/categories`, { name: 'Other' }).expect(201)).body.data;
  await owner.send('post', `${path}/products`, { name: 'Milk', unit: 'l', categoryId: foreignCategory._id }).expect(400);
  const product = (await owner.send('post', `${path}/products`, { name: 'Milk', unit: 'l', categoryId: category._id, isPopular: true }).expect(201)).body.data;
  await owner.send('delete', `${path}/categories/${category._id}`).expect(409);
  await owner.send('get', `${other}/products/${product._id}`).expect(404);
  await member.send('get', `${other}/products`).expect(404);
  await owner.send('post', `${other}/shopping-items`, { productId: product._id }).expect(400);
  await owner.send('post', `${path}/shopping-items`, { productId: product._id, addedBy: member.user._id }).expect(400);
  await owner.send('post', `${path}/shopping-items`, { productId: product._id, quantity: 0 }).expect(400);
  const item = (await owner.send('post', `${path}/shopping-items`, { productId: product._id, quantity: 2, assignedTo: member.user._id }).expect(201)).body.data;
  assert.equal(item.addedBy, owner.user._id); assert.equal(item.purchasedBy, null); assert.ok(item.createdAt && item.updatedAt);
  const purchased = (await member.send('patch', `${path}/shopping-items/${item._id}/purchase`, { purchased: true }).expect(200)).body.data;
  assert.equal(purchased.purchasedBy, member.user._id);
  const retry = (await owner.send('patch', `${path}/shopping-items/${item._id}/purchase`, { purchased: true }).expect(200)).body.data;
  assert.equal(retry.purchasedBy, member.user._id); assert.equal(retry.purchasedAt, purchased.purchasedAt);
  assert.equal((await owner.send('get', `${path}/shopping-items?purchased=false`).expect(200)).body.data.length, 0);
  assert.equal((await owner.send('get', `${path}/shopping-items?purchased=true`).expect(200)).body.data.length, 1);
  const reopened = (await member.send('patch', `${path}/shopping-items/${item._id}/purchase`, { purchased: false }).expect(200)).body.data;
  assert.equal(reopened.purchasedBy, null); assert.equal(reopened.purchasedAt, null);
  await owner.send('patch', `${path}/shopping-items/${item._id}`, { purchasedBy: owner.user._id }).expect(400);
  await owner.send('patch', `${path}/shopping-items/${item._id}`, { quantity: 3, notes: 'Please' }).expect(200);
  assert.equal((await owner.send('get', `${path}/products?isPopular=true&limit=1`).expect(200)).body.pagination.total, 1);
  await owner.send('get', `${path}/tasks?page=-1`).expect(400);
  await owner.send('get', '/families/not-an-id/tasks').expect(400);
  const task = (await member.send('post', `${path}/tasks`, { title: 'Change tires', assignedTo: member.user._id, dueAt: '2026-12-01T10:00:00Z' }).expect(201)).body.data;
  assert.equal(task.addedBy, member.user._id);
  const done = (await member.send('patch', `${path}/tasks/${task._id}/completion`, { completed: true }).expect(200)).body.data;
  assert.equal(done.completedBy, member.user._id);
  const taskRetry = (await owner.send('patch', `${path}/tasks/${task._id}/completion`, { completed: true }).expect(200)).body.data;
  assert.equal(taskRetry.completedAt, done.completedAt); assert.equal(taskRetry.completedBy, member.user._id);
  await owner.send('delete', `${path}/members/${member.user._id}`).expect(204);
  await member.send('get', `${path}/tasks`).expect(404);
  const historical = (await owner.send('get', `${path}/tasks/${task._id}`).expect(200)).body.data;
  assert.equal(historical.addedBy, member.user._id); assert.equal(historical.completedBy, member.user._id); assert.equal(historical.assignedTo, null);
  await owner.send('patch', `${path}/tasks/${task._id}`, { assignedTo: member.user._id }).expect(400);
  await owner.send('patch', `${path}/tasks/${task._id}`, { dueAt: null, notes: '' }).expect(200);
  await owner.send('patch', `${path}/tasks/${task._id}/completion`, { completed: false }).expect(200);
  assert.equal((await owner.send('get', `${path}/tasks?completed=false`).expect(200)).body.data.length, 1);
  await owner.send('patch', `${path}/tasks/${task._id}`, {}).expect(400);
  await owner.send('delete', `${path}/products/${product._id}`).expect(409);
  await owner.send('delete', `${path}/shopping-items/${item._id}`).expect(204);
  await owner.send('delete', `${path}/products/${product._id}`).expect(204);
  await owner.send('patch', `${path}/categories/${category._id}`, { name: 'Food' }).expect(200);
  await owner.send('delete', `${path}/categories/${category._id}`).expect(204);
  await owner.send('get', `${path}/categories/${category._id}`).expect(404);
  // Deleting a family removes remaining nested records transactionally.
  await owner.send('post', `${path}/products`, { name: 'Bread', unit: 'piece' }).expect(201);
  await owner.send('delete', path).expect(204);
  for (const model of [Category, Product, ShoppingItem, Task]) assert.equal(await model.countDocuments({ familyId: family._id }), 0);
  assert.equal(await Category.countDocuments({ familyId: otherFamily._id }), 1);
});

test('concurrent mutations preserve family membership and reference integrity', async () => {
  const owner = await login('race-owner'), member = await login('race-member');
  const family = await createFamily(owner), path = `/families/${family._id}`;
  const invitation = await invite(owner, family);
  await member.send('post', `/invitations/${invitation.token}/accept`).expect(200);
  const [removed, task] = await Promise.all([
    owner.send('delete', `${path}/members/${member.user._id}`),
    member.send('post', `${path}/tasks`, { title: 'Concurrent task', assignedTo: member.user._id }),
  ]);
  assert.equal(removed.status, 204); assert.ok([201, 404].includes(task.status));
  assert.equal(await Task.countDocuments({ familyId: family._id, assignedTo: member.user._id }), 0);
  const category = (await owner.send('post', `${path}/categories`, { name: 'Concurrent' }).expect(201)).body.data;
  const [deletion, creation] = await Promise.all([
    owner.send('delete', `${path}/categories/${category._id}`),
    owner.send('post', `${path}/products`, { name: 'Concurrent product', unit: 'pc', categoryId: category._id }),
  ]);
  assert.ok((deletion.status === 204 && creation.status === 400) || (deletion.status === 409 && creation.status === 201));
});

test('production Google verifier rejects malformed credentials without a test bypass', async () => {
  await assert.rejects(googleVerifier(config)('not-a-jwt'), error => error.status === 401 && error.code === 'INVALID_GOOGLE_TOKEN');
});

test('Swagger has schemas and success/error examples for every API operation', async () => {
  await SwaggerParser.validate(structuredClone(swaggerSpec));
  await request(app).get('/docs.json').expect(200);
  await request(app).get('/health').expect(200);
  const registered = app._router.stack.find(layer => layer.regexp?.toString().includes('api'))?.handle.stack;
  assert.ok(registered);
  for (const [path, methods] of Object.entries(swaggerSpec.paths)) {
    if (!path.startsWith('/api/')) continue;
    for (const operation of Object.values(methods)) {
      assert.ok(operation.responses['400'].content['application/json'].example.error.code);
      const success = operation.responses['200'] || operation.responses['201'];
      if (success) assert.ok(success.content['application/json'].example.data);
    }
  }
  const checkRoutes = stack => {
    for (const layer of stack) {
      if (layer.route) {
        const path = `/api${layer.route.path}`.replace(/:(\w+)/g, '{$1}');
        for (const method of Object.keys(layer.route.methods)) assert.ok(swaggerSpec.paths[path]?.[method], `${method} ${path}`);
      } else if (layer.handle?.stack) checkRoutes(layer.handle.stack);
    }
  };
  checkRoutes(registered);
});

test('Lambda HTTP API v2 adapter serves the app', async () => {
  const handler = serverless(app);
  const response = await handler({ version: '2.0', routeKey: '$default', rawPath: '/health', rawQueryString: '', headers: { host: 'api.example.com' }, requestContext: { http: { method: 'GET', path: '/health', sourceIp: '127.0.0.1', protocol: 'HTTP/1.1' } }, isBase64Encoded: false }, {});
  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(response.body), { data: { status: 'ok' } });
});

test('production Lambda starts with localhost frontend and serves Swagger without MongoDB', async () => {
  const previous = { ...process.env };
  let productionConfig;
  try {
    Object.assign(process.env, { NODE_ENV: 'production', MONGODB_URI: 'mongodb://127.0.0.1/unused', GOOGLE_CLIENT_IDS: 'test.apps.googleusercontent.com', FRONTEND_URL: 'http://localhost:5173', CORS_ORIGINS: 'http://localhost:5173', COOKIE_SAME_SITE: 'none' });
    productionConfig = loadConfig();
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key];
    Object.assign(process.env, previous);
  }
  const productionApp = createApp(productionConfig, {
    connect: async () => { throw new Error('Swagger must not connect to MongoDB'); },
  });
  const handler = serverless(productionApp);
  const invoke = path => handler({ version: '2.0', routeKey: '$default', rawPath: path, rawQueryString: '', headers: { host: 'api.example.com', 'x-forwarded-proto': 'https' }, requestContext: { http: { method: 'GET', path, sourceIp: '127.0.0.1', protocol: 'HTTP/1.1' } }, isBase64Encoded: false }, {});
  const html = await invoke('/docs/');
  assert.equal(html.statusCode, 200);
  assert.match(html.body, /swagger-ui/);
  const asset = await invoke('/docs/swagger-ui-init.js');
  assert.equal(asset.statusCode, 200);
  assert.match(asset.body, /We Do Family API/);
  const spec = await invoke('/docs.json');
  assert.equal(spec.statusCode, 200);
  assert.equal(JSON.parse(spec.body).info.title, 'We Do Family API');
  const redirect = await invoke('/docs');
  assert.ok([200, 301].includes(redirect.statusCode));
});

test('deployed API permits localhost credentials and sets secure cross-site session cookies', async () => {
  const productionApp = createApp({ ...config, production: true, cookieSameSite: 'none' }, {
    connect: async () => {},
    verifyGoogle: async () => ({ sub: 'deployed-localhost', email: 'local@gmail.com', name: 'Local' }),
  });
  const preflight = await request(productionApp).options('/api/auth/google').set('Origin', config.frontendUrl).set('Access-Control-Request-Method', 'POST').set('Access-Control-Request-Headers', 'content-type,x-requested-with').expect(204);
  assert.equal(preflight.headers['access-control-allow-origin'], config.frontendUrl);
  assert.equal(preflight.headers['access-control-allow-credentials'], 'true');
  const response = await request(productionApp).post('/api/auth/google').set('Origin', config.frontendUrl).set('X-Requested-With', 'we-do-web').send({ credential: 'test' }).expect(200);
  const cookie = response.headers['set-cookie'][0];
  assert.match(cookie, /^__Host-session=/);
  for (const attribute of [/HttpOnly/, /Secure/, /SameSite=None/, /Path=\//]) assert.match(cookie, attribute);
  await request(productionApp).get('/api/auth/me').set('Origin', config.frontendUrl).set('Cookie', cookie.split(';')[0]).expect(200);
  await request(productionApp).post('/api/auth/google').set('Origin', 'http://localhost.evil.example:5173').set('X-Requested-With', 'we-do-web').send({ credential: 'test' }).expect(403);
});

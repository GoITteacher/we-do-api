import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../dist/config.js';

function withEnvironment(overrides, run) {
  const values = { NODE_ENV: 'production', MONGODB_URI: 'mongodb://127.0.0.1/test', GOOGLE_CLIENT_IDS: 'test.apps.googleusercontent.com', FRONTEND_URL: 'http://localhost:5173', CORS_ORIGINS: 'http://localhost:5173', COOKIE_SAME_SITE: '', ...overrides };
  const previous = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  try { Object.assign(process.env, values); return run(); }
  finally { for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } }
}

test('production accepts explicit localhost and loopback origins with cross-site cookies', () => {
  for (const origin of ['http://localhost:5173', 'http://127.0.0.1:3000', 'http://[::1]:5173']) {
    withEnvironment({ FRONTEND_URL: origin, CORS_ORIGINS: `${origin},https://app.example.com` }, () => {
      const config = loadConfig();
      assert.equal(config.production, true);
      assert.equal(config.frontendUrl, origin);
      assert.deepEqual(config.allowedOrigins, [origin, 'https://app.example.com']);
      assert.equal(config.cookieSameSite, 'none');
    });
  }
});

test('production rejects public HTTP and localhost lookalikes', () => {
  for (const origin of ['http://example.com', 'http://localhost.example.com', 'http://192.168.1.10', 'ftp://localhost']) {
    withEnvironment({ CORS_ORIGINS: origin }, () => assert.throws(loadConfig, /must use HTTPS/));
    withEnvironment({ FRONTEND_URL: origin }, () => assert.throws(loadConfig, /must use HTTPS/));
  }
});

test('local HTTP API keeps lax cookies and production supports explicit lax', () => {
  withEnvironment({ NODE_ENV: 'development' }, () => assert.equal(loadConfig().cookieSameSite, 'lax'));
  withEnvironment({ COOKIE_SAME_SITE: 'lax' }, () => assert.equal(loadConfig().cookieSameSite, 'lax'));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { safeFetchOfficialSource } from './live-safe-fetch.js';

function fakeAgent() {
  return { close: async () => {} };
}

function fakeResponse({
  statusCode = 200,
  headers = { 'content-type': 'application/json' },
  body = '{"ok":true}',
  location,
} = {}) {
  if (location) headers.location = location;
  return {
    statusCode,
    headers,
    body: (async function* () { yield Buffer.from(body); })(),
  };
}

const publicResolver = async () => ['93.184.216.34'];
const publicResolvers = {
  resolver4: publicResolver,
  resolver6: async () => [],
  agentFactory: () => fakeAgent(),
};

test('fetches a public HTTPS official destination', async () => {
  const result = await safeFetchOfficialSource('https://official.example.com/feed', {
    ...publicResolvers,
    allowedHosts: ['official.example.com'],
    requestImpl: async () => fakeResponse(),
  });
  assert.equal(result.statusCode, 200);
  assert.equal(result.body, '{"ok":true}');
});

test('rejects malformed and non-HTTPS URLs', async () => {
  await assert.rejects(safeFetchOfficialSource('not a url', { allowedHosts: ['example.com'] }), /Malformed/);
  await assert.rejects(safeFetchOfficialSource('http://official.example.com/feed', { allowedHosts: ['official.example.com'] }), /HTTPS/);
});

test('rejects localhost and private destination literals', async () => {
  await assert.rejects(safeFetchOfficialSource('https://localhost/feed', { allowedHosts: ['localhost'] }), /private|unsafe|approved/);
  await assert.rejects(safeFetchOfficialSource('https://127.0.0.1/feed', { allowedHosts: ['127.0.0.1'] }), /private|unsafe|approved/);
});

test('rejects private IPv4 DNS answers', async () => {
  await assert.rejects(safeFetchOfficialSource('https://official.example.com/feed', {
    allowedHosts: ['official.example.com'],
    resolver4: async () => ['10.0.0.8'],
    resolver6: async () => [],
  }), /private or unsafe/);
});

test('rejects private IPv6 DNS answers', async () => {
  await assert.rejects(safeFetchOfficialSource('https://official.example.com/feed', {
    allowedHosts: ['official.example.com'],
    resolver4: async () => [],
    resolver6: async () => ['fc00::1'],
  }), /private or unsafe/);
});

test('rejects DNS resolution failure', async () => {
  await assert.rejects(safeFetchOfficialSource('https://official.example.com/feed', {
    allowedHosts: ['official.example.com'],
    resolver4: async () => { throw new Error('not found'); },
    resolver6: async () => { throw new Error('not found'); },
  }), /could not be resolved/);
});

test('rejects redirects to unapproved domains', async () => {
  await assert.rejects(safeFetchOfficialSource('https://official.example.com/feed', {
    ...publicResolvers,
    allowedHosts: ['official.example.com'],
    requestImpl: async () => fakeResponse({ statusCode: 302, location: 'https://evil.example/feed' }),
  }), /not approved/);
});

test('limits redirects', async () => {
  await assert.rejects(safeFetchOfficialSource('https://official.example.com/feed', {
    ...publicResolvers,
    allowedHosts: ['official.example.com'],
    maxRedirects: 1,
    requestImpl: async () => fakeResponse({ statusCode: 302, location: 'https://official.example.com/feed2' }),
  }), /redirect limit/);
});

test('rejects oversized responses', async () => {
  await assert.rejects(safeFetchOfficialSource('https://official.example.com/feed', {
    ...publicResolvers,
    allowedHosts: ['official.example.com'],
    maxBytes: 3,
    requestImpl: async () => fakeResponse({ body: 'large' }),
  }), /size limit/);
});

test('rejects invalid content types', async () => {
  await assert.rejects(safeFetchOfficialSource('https://official.example.com/feed', {
    ...publicResolvers,
    allowedHosts: ['official.example.com'],
    requestImpl: async () => fakeResponse({ headers: { 'content-type': 'text/plain' } }),
  }), /unsupported content type/);
});

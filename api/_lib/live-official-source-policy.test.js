import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hostnameMatchesAllowedHost,
  isEligibleVerifiedOfficialSource,
  isPrivateOrUnsafeIpAddress,
  validateOfficialSourcePolicy,
  validateResolvedOfficialSource,
} from './live-official-source-policy.js';

function source(overrides = {}) {
  return {
    id: 'official-anime',
    name: 'Official Anime',
    url: 'https://official.example.com/news',
    officialWebsite: 'https://official.example.com/',
    allowedHosts: ['official.example.com'],
    kind: 'anime',
    lifecycle: 'verified',
    enabled: true,
    verified: true,
    verificationStatus: 'verified',
    ...overrides,
  };
}

test('accepts a valid verified HTTPS official source', () => {
  assert.equal(validateOfficialSourcePolicy(source()).valid, true);
  assert.equal(isEligibleVerifiedOfficialSource(source()), true);
});

test('rejects invalid URLs and disallowed schemes', () => {
  assert.equal(validateOfficialSourcePolicy(source({ url: 'ftp://official.example.com/news' })).valid, false);
  assert.equal(validateOfficialSourcePolicy(source({ url: 'not a url' })).valid, false);
  assert.equal(validateOfficialSourcePolicy(source({ url: 'http://official.example.com/news' })).valid, false);
});

test('allows explicit HTTP policy handling only when configured', () => {
  assert.equal(validateOfficialSourcePolicy(source({ url: 'http://official.example.com/news' }), { allowHttp: true }).valid, true);
});

test('rejects localhost, private, link-local, and reserved addresses', () => {
  for (const address of ['127.0.0.1', '10.0.0.1', '172.16.0.1', '192.168.1.1', '169.254.1.1', '::1', 'fe80::1', 'fc00::1']) {
    assert.equal(isPrivateOrUnsafeIpAddress(address), true, address);
  }
  assert.equal(validateOfficialSourcePolicy(source({ url: 'https://127.0.0.1/news' })).valid, false);
  assert.equal(validateOfficialSourcePolicy(source({ url: 'https://localhost/news' })).valid, false);
});

test('rejects hostname spoofing and misleading subdomains', () => {
  assert.equal(hostnameMatchesAllowedHost('official.example.com.evil.test', ['official.example.com']), false);
  assert.equal(hostnameMatchesAllowedHost('evilofficial.example.com', ['official.example.com']), false);
  assert.equal(validateOfficialSourcePolicy(source({ url: 'https://official.example.com.evil.test/news' })).valid, false);
});

test('validates redirect-style final URLs against the allowlist', () => {
  assert.equal(hostnameMatchesAllowedHost('cdn.official.example.com', ['official.example.com']), true);
  assert.equal(hostnameMatchesAllowedHost('cdn.example.com', ['official.example.com']), false);
});

test('rejects disabled, pending, and rejected sources', () => {
  assert.equal(isEligibleVerifiedOfficialSource(source({ lifecycle: 'pending' })), false);
  assert.equal(isEligibleVerifiedOfficialSource(source({ lifecycle: 'rejected' })), false);
  assert.equal(isEligibleVerifiedOfficialSource(source({ lifecycle: 'disabled' })), false);
  assert.equal(isEligibleVerifiedOfficialSource(source({ enabled: false })), false);
});

test('resolved-address validation rejects DNS answers in unsafe ranges', async () => {
  const result = await validateResolvedOfficialSource(source(), {
    resolver4: async () => ['10.0.0.8'],
    resolver6: async () => [],
  });
  assert.equal(result.valid, false);
});

test('resolved-address validation accepts public DNS answers', async () => {
  const result = await validateResolvedOfficialSource(source(), {
    resolver4: async () => ['93.184.216.34'],
    resolver6: async () => [],
  });
  assert.equal(result.valid, true);
});

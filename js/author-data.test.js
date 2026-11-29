import assert from 'node:assert/strict';
import test from 'node:test';
import { isValidAuthorSlug, normalizeAuthorSlug } from './author-data.js';

test('normalizes author names into stable URL slugs', () => {
  assert.equal(normalizeAuthorSlug('  Shoaib Khan  '), 'shoaib-khan');
  assert.equal(normalizeAuthorSlug('Amit'), 'amit');
});

test('accepts only safe lowercase author slugs', () => {
  assert.equal(isValidAuthorSlug('softcrafta'), true);
  assert.equal(isValidAuthorSlug('../softcrafta'), false);
  assert.equal(isValidAuthorSlug(''), false);
});

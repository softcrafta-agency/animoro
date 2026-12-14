import assert from 'node:assert/strict';
import test from 'node:test';
import { formatAuthorDisplayName, isValidAuthorSlug, normalizeAuthorSlug } from './author-data.js';

test('normalizes author names into stable URL slugs', () => {
  assert.equal(normalizeAuthorSlug('  Shoaib Khan  '), 'shoaib-khan');
  assert.equal(normalizeAuthorSlug('Amit'), 'amit');
});

test('accepts only safe lowercase author slugs', () => {
  assert.equal(isValidAuthorSlug('softcrafta'), true);
  assert.equal(isValidAuthorSlug('../softcrafta'), false);
  assert.equal(isValidAuthorSlug(''), false);
});

test('formats author names for display without changing stored slugs or intentional casing', () => {
  assert.equal(formatAuthorDisplayName('softcrafta'), 'Softcrafta');
  assert.equal(formatAuthorDisplayName('sayed shoaib'), 'Sayed Shoaib');
  assert.equal(formatAuthorDisplayName('john doe'), 'John Doe');
  assert.equal(formatAuthorDisplayName('anime news'), 'Anime News');
  assert.equal(formatAuthorDisplayName('iPhone McDonald'), 'iPhone McDonald');
  assert.equal(formatAuthorDisplayName('<svg onload=alert(1)>Author</svg>'), '<svg onload=alert(1)>Author</svg>');
  assert.equal(formatAuthorDisplayName('  '), '');
  assert.equal(formatAuthorDisplayName(null), '');
});

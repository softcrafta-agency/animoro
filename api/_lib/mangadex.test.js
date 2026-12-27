import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getMangaDexCacheControl,
  getMangaDexRequestUrl,
  isValidMangaDexPayload,
} from './mangadex.js';

test('builds allowlisted MangaDex search and detail URLs', () => {
  const search = getMangaDexRequestUrl({ resource: 'search', title: 'Lore Olympus', limit: '12', offset: '24' });
  assert.equal(search.origin, 'https://api.mangadex.org');
  assert.equal(search.pathname, '/manga');
  assert.equal(search.searchParams.get('title'), 'Lore Olympus');
  assert.equal(search.searchParams.get('limit'), '12');
  assert.equal(search.searchParams.get('offset'), '24');
  assert.deepEqual(search.searchParams.getAll('contentRating[]'), ['safe', 'suggestive']);
  assert.deepEqual(search.searchParams.getAll('includes[]'), ['cover_art', 'author', 'artist']);
  assert.equal(search.searchParams.get('order[relevance]'), 'desc');

  const detail = getMangaDexRequestUrl({
    resource: 'detail',
    id: 'ef525177-734a-4ae0-bc66-b2d377f3ada9',
  });
  assert.equal(detail.pathname, '/manga/ef525177-734a-4ae0-bc66-b2d377f3ada9');
});

test('rejects unsupported MangaDex resources, IDs, and query values', () => {
  assert.throws(() => getMangaDexRequestUrl({ resource: 'proxy', path: 'https://evil.example' }), /supported MangaDex resource/);
  assert.throws(() => getMangaDexRequestUrl({ resource: 'detail', id: '../admin' }), /valid MangaDex manga ID/);
  assert.throws(() => getMangaDexRequestUrl({ resource: 'search', limit: '101' }), /limit parameter/);
  assert.throws(() => getMangaDexRequestUrl({ resource: 'search', offset: ['1', '2'] }), /one value/);
});

test('validates MangaDex search and detail response envelopes', () => {
  assert.equal(isValidMangaDexPayload({
    result: 'ok',
    response: 'collection',
    total: 0,
    data: [],
  }, 'search'), true);
  assert.equal(isValidMangaDexPayload({
    result: 'ok',
    response: 'collection',
    data: {},
  }, 'search'), false);
  assert.equal(isValidMangaDexPayload({
    result: 'ok',
    response: 'entity',
    data: { id: 'ef525177-734a-4ae0-bc66-b2d377f3ada9' },
  }, 'detail'), true);
  assert.equal(isValidMangaDexPayload({ result: 'error', data: [] }, 'search'), false);
});

test('uses shared cache policies without caching API failures', () => {
  assert.match(getMangaDexCacheControl('search'), /s-maxage=900/);
  assert.match(getMangaDexCacheControl('detail'), /s-maxage=21600/);
});

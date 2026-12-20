import assert from 'node:assert/strict';
import test from 'node:test';
import { containsPrivateLiveMetadata, sanitizeLiveProjection } from './live-publication.js';

test('public projection allow-list excludes private and approval fields', () => {
  const projection = sanitizeLiveProjection('live_events', {
    title: 'Event',
    slug: 'event',
    description: 'Public',
    privateMetadata: { secret: true },
    approval: { notes: 'private' },
  });
  assert.equal(projection.title, 'Event');
  assert.equal(projection.publicationStatus, 'published');
  assert.equal(projection.visibility, 'public');
  assert.equal(projection.verificationStatus, 'admin_verified');
  assert.equal('privateMetadata' in projection, false);
  assert.equal('approval' in projection, false);
  assert.equal(containsPrivateLiveMetadata({ privateMetadata: {} }), true);
});

test('public projection validates required fields', () => {
  assert.throws(() => sanitizeLiveProjection('live_events', { title: 'Missing slug' }), /slug/);
  assert.throws(() => sanitizeLiveProjection('live_event_streams', { title: 'Stream' }), /url/);
});

test('unsupported collection is rejected', () => {
  assert.throws(() => sanitizeLiveProjection('news_articles', {}), /Unsupported Live collection/);
});

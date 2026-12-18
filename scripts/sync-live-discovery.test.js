import test from 'node:test';
import assert from 'node:assert/strict';
import { deduplicateAnnouncements, normalizeAnnouncement, parseRss, stableDiscoveryId } from './sync-live-discovery.js';

test('parseRss extracts usable RSS items', () => {
  const rss = `<rss><channel><item><title><![CDATA[Official trailer announced]]></title><link>https://example.com/story</link><description><![CDATA[Summary &amp; details]]></description><pubDate>Fri, 18 Dec 2026 12:00:00 GMT</pubDate></item></channel></rss>`;
  const [item] = parseRss(rss);
  assert.equal(item.title, 'Official trailer announced');
  assert.equal(item.url, 'https://example.com/story');
  assert.equal(item.summary, 'Summary & details');
});

test('normalizeAnnouncement adds provenance and a stable ID', () => {
  const announcement = normalizeAnnouncement({
    title: 'Event announced',
    url: 'https://example.com/event',
    summary: 'Details',
    publishedAt: '2026-12-18T12:00:00.000Z',
  }, { id: 'provider', name: 'Provider' }, '2026-12-18T13:00:00.000Z');
  assert.equal(announcement.providerId, 'provider');
  assert.equal(announcement.sourceName, 'Provider');
  assert.equal(announcement.id, stableDiscoveryId('provider', 'https://example.com/event', 'Event announced'));
  assert.equal(announcement.verificationStatus, 'pending');
});

test('deduplicateAnnouncements keeps the first stable record', () => {
  const one = { id: 'same', headline: 'One' };
  const duplicate = { id: 'same', headline: 'Duplicate' };
  assert.deepEqual(deduplicateAnnouncements([one, duplicate]), [one]);
});

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('Firestore Live rules require explicit public publication', async () => {
  const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
  for (const collection of ['live_events', 'live_event_days', 'live_event_stages', 'live_event_programmes', 'live_announcements', 'live_event_streams']) {
    assert.match(rules, new RegExp(`match /${collection}/\\{[^}]+\\}\\s*\\{\\s*allow read: if isSuperOrDocAdmin\\(\\);`));
  }
  for (const collection of ['live_public_events', 'live_public_event_days', 'live_public_event_stages', 'live_public_event_programmes', 'live_public_announcements', 'live_public_event_streams']) {
    assert.match(rules, new RegExp(`match /${collection}/\\{[^}]+\\}\\s*\\{\\s*allow get, list: if isPublicLiveProjection\\(\\);`));
  }
  assert.match(rules, /function isPublicLiveProjection\(\)[\s\S]*publicationStatus == 'published' &&\s*resource\.data\.visibility == 'public' &&\s*resource\.data\.get\('verificationStatus', 'admin_verified'\) in \['verified', 'admin_verified'\]/);
});

test('legacy Live collections are denied and News Automation rules are unchanged', async () => {
  const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
  for (const collection of ['liveEvents', 'liveAnnouncements', 'liveEventDays', 'liveEventStages', 'liveEventProgrammes', 'liveEventStreams']) {
    assert.match(rules, new RegExp(`match /${collection}/\\{[^}]+\\}\\s*\\{\\s*allow read, write: if false;`));
  }
  for (const collection of ['news_sources', 'news_discovered', 'news_articles', 'news_reviews', 'news_logs', 'news_settings']) {
    assert.match(rules, new RegExp(`match /${collection}/\\{[^}]+\\}\\s*\\{\\s*allow read, write: if false;`));
  }
});

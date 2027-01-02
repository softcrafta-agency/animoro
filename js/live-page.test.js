import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('Live route serves the events frontend instead of episode schedules', async () => {
  const html = await readFile(new URL('../live.html', import.meta.url), 'utf8');
  const archiveSeed = JSON.parse(await readFile(new URL('../public/live-historical-events.json', import.meta.url), 'utf8'));
  const vercel = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  const firebase = JSON.parse(await readFile(new URL('../firebase.json', import.meta.url), 'utf8'));
  const shell = await readFile(new URL('../js/shell.js', import.meta.url), 'utf8');
  const netlifyRedirects = await readFile(new URL('../public/_redirects', import.meta.url), 'utf8');

  assert.match(html, /src="\/js\/live\.js"/);
  assert.match(html, /Happening now/i);
  assert.match(html, /Upcoming events/i);
  assert.match(html, /Tomorrow/i);
  assert.match(html, /Coming this week/i);
  assert.match(html, /Upcoming trailer premieres/i);
  assert.match(html, /Latest official announcements/i);
  assert.match(html, /Event reports and archive/i);
  assert.match(html, /archiveYearFilters/i);
  assert.ok(archiveSeed.length >= 5);
  for (const record of archiveSeed) {
    assert.equal(record.classification, 'event_report');
    assert.equal(record.status, 'completed');
    assert.equal(record.publicationStatus, 'published');
    assert.equal(record.visibility, 'public');
    assert.equal(record.verificationStatus, 'verified');
    assert.ok(new Date(record.endAt).getTime() < Date.now());
    assert.ok(new URL(record.sourceUrl).protocol === 'https:');
  }
  assert.doesNotMatch(html, /anime-calendar\.js|liveSchedule|animeCalendarContainer|broadcast listings|episode schedules/i);
  assert.ok(vercel.rewrites.some(route => route.source === '/live' && route.destination === '/live.html'));
  assert.ok(vercel.rewrites.some(route =>
    route.source === '/live/:slug*' &&
    route.destination === '/api/analytics?service=live-event-page&slug=:slug*'
  ));
  assert.equal(
    vercel.functions['api/analytics.js'].includeFiles,
    'dist/live.html,dist/404.html,dist/live-historical-events.json'
  );
  assert.ok(vercel.rewrites.some(route => route.source === '/live/' && route.destination === '/live.html'));
  assert.ok(vercel.rewrites.some(route => route.source === '/live-discovery.json'));
  assert.ok(firebase.hosting.rewrites.some(route => route.source === '/live' && route.destination === '/live.html'));
  assert.ok(firebase.hosting.rewrites.some(route => route.source === '/live/**' && route.destination === '/live.html'));
  assert.match(netlifyRedirects, /^\/live\/\* \/live\.html 200/m);
  assert.doesNotMatch(netlifyRedirects, /^\/live \/live\.html 200/m);
  assert.equal((html.match(/data-nav="discover"/g) || []).length, 2);
  assert.match(html, /href="\/recommendations"/);
  assert.match(html, /href="\/my-list"/);
  assert.match(html, /href="\/account\.html" data-nav="profile"/);
  assert.match(shell, /pathname\.startsWith\('\/live'\).*return 'live'/);
  assert.match(shell, /discoverLink\.after\(liveLink\)/);
  assert.doesNotMatch(html, /<a href="\/live"/);
});

test('invalid Live detail slugs render a noindex not-found state', async () => {
  const script = await readFile(new URL('../js/live.js', import.meta.url), 'utf8');
  assert.match(script, /response\.status === 404/);
  assert.match(script, /robots\.content = 'noindex, nofollow'/);
  assert.match(script, /document\.title = 'Live Event Not Found \| Animoro'/);
  assert.match(script, /<h1>Event not found<\/h1>/);
});

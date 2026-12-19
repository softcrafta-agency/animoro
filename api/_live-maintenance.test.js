import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

test('live route renders a visible Animoro live schedule', async () => {
  const html = await readFile(new URL('../live.html', import.meta.url), 'utf8');
  assert.match(html, /Animoro Live/i);
  assert.match(html, /id="liveSchedule"/);
  assert.match(html, /id="animeCalendarContainer"/);
  assert.match(html, /src="\/js\/anime-calendar\.js"/);
  assert.doesNotMatch(html, /Under Maintenance/i);
});

test('Vercel and Firebase route /live to the live schedule page', async () => {
  const vercel = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  const firebase = JSON.parse(await readFile(new URL('../firebase.json', import.meta.url), 'utf8'));
  assert.ok(vercel.rewrites.some(route => route.source === '/live' && route.destination === '/live.html'));
  assert.ok(firebase.hosting.rewrites.some(route => route.source === '/live' && route.destination === '/live.html'));
});

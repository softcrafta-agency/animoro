import assert from 'node:assert/strict';
import test from 'node:test';
import { renderManhwaCardHtml, renderManhwaDetailsHtml } from './manhwa-detail-html.js';

test('manhwa detail markup escapes metadata and preserves the My List action', () => {
  const html = renderManhwaDetailsHtml({
    id: 21,
    title: '<script>alert(1)</script>',
    contentType: 'Manhwa',
    countryName: 'South Korea',
    synopsis: '<img src=x onerror=alert(1)>',
    originalTitle: 'Original & title',
    originalLanguageName: 'Korean',
    authors: ['Author <One>'],
    artists: [],
    genres: ['Action'],
    tags: [],
    coverImage: 'javascript:alert(1)',
    rating: null,
  });

  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /Original &amp; title/);
  assert.match(html, /data-manhwa-my-list/);
  assert.doesNotMatch(html, /src="javascript:/);
  assert.doesNotMatch(html, /<script>alert/);
});

test('recommendation cards link to their canonical manhwa detail path', () => {
  const html = renderManhwaCardHtml({
    id: 140407,
    title: 'The Greatest Estate Developer',
    contentType: 'Manhwa',
    countryName: 'South Korea',
    originalLanguageName: 'Korean',
    coverImage: '',
    synopsis: '',
    genres: [],
    status: 'Completed',
  });

  assert.match(html, /href="\/manhwa\/the-greatest-estate-developer"/);
  assert.match(html, /View Details/);
});

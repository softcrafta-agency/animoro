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
  assert.doesNotMatch(html, /class="manhwa-platform-link"/);
});

test('manhwa detail markup adds verified official platform links with external-link security', () => {
  const html = renderManhwaDetailsHtml({
    id: 21,
    title: 'A Webtoon Title',
    contentType: 'Manhwa',
    countryName: 'South Korea',
    originalLanguageName: 'Korean',
    authors: [],
    artists: [],
    genres: [],
    tags: [],
    coverImage: '',
    externalLinks: [
      { site: 'WEBTOON', url: 'https://www.webtoons.com/ja/comedy/a-webtoon-title/list?title_no=123' },
      { site: 'WEBTOON', url: 'https://www.webtoons.com/en/comedy/a-webtoon-title/list?title_no=456' },
    ],
  });

  assert.match(html, /href="https:\/\/www\.webtoons\.com\/en\/comedy\/a-webtoon-title\/list\?title_no=456"/);
  assert.match(html, /Read on WEBTOON/);
  assert.match(html, /target="_blank" rel="noopener noreferrer"/);
  assert.match(html, /class="manhwa-external-link-icon"/);
});

test('manhwa cards hide unverified external links and preserve Animoro detail navigation', () => {
  const html = renderManhwaCardHtml({
    id: 33,
    title: 'A Webtoon Title',
    contentType: 'Manhwa',
    countryName: 'South Korea',
    originalLanguageName: 'Korean',
    coverImage: '',
    synopsis: '',
    genres: [],
    status: '',
    externalLinks: [
      { site: 'WEBTOON', url: 'https://webtoons.com/' },
      { site: 'WEBTOON', url: 'https://untrusted.example/title/33' },
    ],
  });

  assert.match(html, /href="\/manhwa\/a-webtoon-title--33"/);
  assert.match(html, /View Details/);
  assert.doesNotMatch(html, /Read on WEBTOON/);
  assert.doesNotMatch(html, /target="_blank"/);
});

test('manhwa cards use the validated platform label and keep its canonical detail link', () => {
  const html = renderManhwaCardHtml({
    id: 34,
    title: 'Publisher Listing',
    contentType: 'Manhwa',
    countryName: 'South Korea',
    originalLanguageName: 'Korean',
    coverImage: '',
    synopsis: '',
    genres: [],
    status: '',
    externalLinks: [
      { site: 'Tapas', url: 'https://tapas.io/series/publisher-listing/info' },
    ],
  });

  assert.match(html, /Read on Tapas/);
  assert.match(html, /href="https:\/\/tapas\.io\/series\/publisher-listing\/info" target="_blank" rel="noopener noreferrer"/);
  assert.match(html, /href="\/manhwa\/publisher-listing--34"/);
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

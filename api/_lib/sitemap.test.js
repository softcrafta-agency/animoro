import assert from 'node:assert/strict';
import test from 'node:test';
import { assignAnimeSlugs, assignPostSlugs, buildSitemap } from './sitemap.js';
import { normalizeArticleSlug } from '../../js/article-url.js';

test('builds a sitemap with public URLs and excludes unpublished posts', () => {
  const xml = buildSitemap(
    [
      {
        id: 'post-1',
        slug: 'first-post',
        status: 'published',
        category: 'Anime & Manga',
        updatedAt: new Date('2026-10-01T13:45:00Z'),
      },
      {
        id: 'post-2',
        slug: 'second-post',
        status: 'published',
        category: 'Reviews',
        publishedAt: { toDate: () => new Date('2026-09-30T23:59:59Z') },
      },
      {
        id: 'draft-1',
        slug: 'not-public',
        status: 'draft',
        category: 'Private',
      },
    ],
    [
      { name: 'Anime & Manga' },
      { name: 'Reviews' },
      { name: 'Unused Category' },
    ]
  );

  assert.match(xml, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.match(xml, /<loc>https:\/\/www\.animoro\.in\/<\/loc>/);
  assert.match(xml, /https:\/\/www\.animoro\.in\/blogs\.html/);
  assert.match(xml, /<loc>https:\/\/www\.animoro\.in\/anime-list<\/loc>/);
  assert.match(xml, /<loc>https:\/\/www\.animoro\.in\/manhwa\/<\/loc>/);
  assert.match(xml, /<loc>https:\/\/www\.animoro\.in\/manhwa\/the-greatest-estate-developer<\/loc>/);
  assert.match(xml, /<loc>https:\/\/www\.animoro\.in\/manhwa\/myeolmang-ihu-ui-segye-md-14b81959-13ed-46eb-a277-da66f672acb5<\/loc>/);
  assert.doesNotMatch(xml, /<loc>https:\/\/www\.animoro\.in\/anime\.html<\/loc>/);
  assert.doesNotMatch(xml, /https:\/\/www\.animoro\.in\/upcoming-anime\.html/);
  assert.match(xml, /<loc>https:\/\/www\.animoro\.in\/about<\/loc>/);
  assert.match(xml, /<loc>https:\/\/www\.animoro\.in\/contact<\/loc>/);
  assert.doesNotMatch(xml, /https:\/\/www\.animoro\.in\/my-list|https:\/\/www\.animoro\.in\/account\.html/);
  assert.match(xml, /<loc>https:\/\/www\.animoro\.in\/privacy<\/loc>/);
  assert.match(xml, /<loc>https:\/\/www\.animoro\.in\/editorial-policy<\/loc>/);
  assert.match(xml, /<loc>https:\/\/www\.animoro\.in\/copyright<\/loc>/);
  assert.match(xml, /https:\/\/www\.animoro\.in\/anime-calendar\.html/);
  assert.doesNotMatch(xml, /search\.html/);
  assert.match(xml, /<loc>https:\/\/www\.animoro\.in\/live<\/loc>/);
  assert.match(xml, /category\.html\?category=Anime%20%26%20Manga/);
  assert.match(xml, /\/blog\/first-post/);
  assert.match(xml, /\/blog\/second-post/);
  assert.doesNotMatch(xml, /blog\.html\//);
  assert.match(xml, /<lastmod>2026-10-01<\/lastmod>/);
  assert.match(xml, /<lastmod>2026-09-30<\/lastmod>/);
  assert.doesNotMatch(xml, /draft-1|not-public|category=Private/);
  assert.equal((xml.match(/<loc>/g) || []).length, 51);
});

test('escapes XML characters in public URLs and omits invalid lastmod values', () => {
  const xml = buildSitemap(
    [{
      id: 'post&<"one',
      slug: 'safe-story',
      status: 'published',
      category: 'Drama & <Reviews>',
      updatedAt: 'not a date',
      publishedAt: null,
      createdAt: undefined,
    }],
    []
  );

  assert.match(xml, /\/blog\/safe-story/);
  assert.match(xml, /category=Drama%20%26%20%3CReviews%3E/);
  assert.doesNotMatch(xml, /<lastmod>/);
  assert.doesNotMatch(xml, /<loc>[^<]*&(?!amp;|lt;|gt;|quot;|apos;)/);
  assert.equal((xml.match(/<loc>/g) || []).length, 49);
});

test('includes eligible discovery paths and de-duplicates sitemap URLs', () => {
  const discoveryPaths = [
    '/anime/genre/action',
    '/anime/year/2026',
    '/anime/top-rated',
    '/anime/genre/action',
  ];
  const xml = buildSitemap([], [], [], [], [], discoveryPaths);
  assert.match(xml, /<loc>https:\/\/www\.animoro\.in\/anime\/genre\/action<\/loc>/);
  assert.match(xml, /<loc>https:\/\/www\.animoro\.in\/anime\/year\/2026<\/loc>/);
  assert.match(xml, /<loc>https:\/\/www\.animoro\.in\/anime\/top-rated<\/loc>/);
  assert.equal((xml.match(/\/anime\/genre\/action/g) || []).length, 1);
  assert.equal((xml.match(/<loc>/g) || []).length, 50);
});

test('sitemap includes only verified public Live event detail pages', () => {
  const xml = buildSitemap([], [], [], [], [], [], [
    { slug: 'anime-convention', publicationStatus: 'published', visibility: 'public', verificationStatus: 'verified', updatedAt: '2027-01-02T00:00:00Z' },
    { slug: 'unverified-event', publicationStatus: 'published', visibility: 'public', verificationStatus: 'unverified' },
    { slug: 'private-event', publicationStatus: 'published', visibility: 'private', verificationStatus: 'verified' },
    { slug: '../invalid', publicationStatus: 'published', visibility: 'public', verificationStatus: 'verified' },
  ]);
  assert.match(xml, /<loc>https:\/\/www\.animoro\.in\/live\/anime-convention<\/loc>/);
  assert.match(xml, /<lastmod>2027-01-02<\/lastmod>/);
  assert.doesNotMatch(xml, /unverified-event|private-event|invalid/);
});

test('deduplicates category and URL entries', () => {
  const xml = buildSitemap(
    [
      { id: 'same', slug: 'same-post', status: 'published', category: 'Reviews' },
      { id: 'another', slug: 'same-post', status: 'published', category: 'Reviews' },
    ],
    [{ name: 'Reviews' }, { name: 'Reviews' }]
  );

  assert.equal((xml.match(/category\.html\?category=Reviews/g) || []).length, 1);
  assert.equal((xml.match(/\/blog\/same-post/g) || []).length, 1);
});

test('includes every category assigned to a published article', () => {
  const xml = buildSitemap(
    [{
      id: 'multi-category',
      slug: 'multi-category',
      status: 'published',
      category: 'Reviews',
      categories: ['Reviews', 'Anime News'],
    }],
    []
  );

  assert.match(xml, /category\.html\?category=Reviews/);
  assert.match(xml, /category\.html\?category=Anime%20News/);
});

test('generates unique slugs for published posts without replacing existing valid slugs', () => {
  const posts = assignPostSlugs([
    { id: 'existing', title: 'Renamed title', slug: 'keep-this-slug', status: 'published' },
    { id: 'first', title: 'Naruto News', status: 'published' },
    { id: 'second', title: 'Naruto News', status: 'published' },
    { id: 'collision', title: 'Another article', slug: 'naruto-news-2', status: 'published' },
  ]);

  assert.deepEqual(posts.map(post => post.slug), [
    'keep-this-slug',
    'naruto-news',
    'naruto-news-3',
    'naruto-news-2',
  ]);
});

test('sitemap excludes published records without a stored public slug', () => {
  const xml = buildSitemap([
    { id: 'secret-document-id', title: 'Kagurabachi Anime News', status: 'published' },
    { id: 'valid-post', title: 'Kagurabachi Anime News', slug: 'kagurabachi-news', status: 'published' },
  ], []);

  assert.match(xml, /\/blog\/kagurabachi-news/);
  assert.doesNotMatch(xml, /kagurabachi-anime-news/);
  assert.doesNotMatch(xml, /secret-document-id|\?id=/);
});

test('sitemap excludes published posts marked as draft visibility', () => {
  const xml = buildSitemap([
    { id: 'hidden-draft', slug: 'hidden-draft', status: 'published', visibility: 'draft' },
    { id: 'public-post', slug: 'public-post', status: 'published' },
  ], []);

  assert.match(xml, /\/blog\/public-post/);
  assert.doesNotMatch(xml, /hidden-draft/);
});

test('excludes invalid stored slugs instead of emitting synthetic sitemap URLs', () => {
  const xml = buildSitemap([
    { id: 'invalid-article', title: 'Article without a valid slug', slug: '../invalid', status: 'published' },
  ], [], [
    { title: 'Anime without a slug', visibility: 'published', slug: '' },
  ]);

  assert.doesNotMatch(xml, /\/blog\/article-without-a-valid-slug|\/anime\/anime-without-a-slug/);
});

test('excludes noindex posts and mismatched canonical URLs', () => {
  const xml = buildSitemap([
    { slug: 'noindex-post', status: 'published', seo: { robots: 'noindex,follow' } },
    { slug: 'wrong-canonical', status: 'published', canonicalUrl: 'https://www.animoro.in/blog/other-url' },
    { slug: 'public-post', status: 'published', seo: { canonicalUrl: 'https://www.animoro.in/blog/public-post', robots: 'index,follow' } },
  ], []);

  assert.match(xml, /\/blog\/public-post/);
  assert.doesNotMatch(xml, /noindex-post|wrong-canonical/);
});

test('normalizes article titles into URL-safe slugs', () => {
  assert.equal(
    normalizeArticleSlug('Kagurabachi Anime: Release Date, Story, Characters, Powers & Everything You Need to Know'),
    'kagurabachi-anime-release-date-story-characters-powers-everything-you-need-to-know'
  );
  assert.equal(normalizeArticleSlug(' --Naruto   News-- '), 'naruto-news');
});

test('adds only published anime to the sitemap using slug URLs', () => {
  const anime = assignAnimeSlugs([
    { id: 'anime-1', title: 'Kagurabachi', visibility: 'published' },
    { id: 'anime-2', title: 'Kagurabachi', visibility: 'published' },
    { id: 'draft-id', title: 'Private Anime', visibility: 'draft' },
  ]);
  const xml = buildSitemap([], [], anime);

  assert.match(xml, /<loc>https:\/\/www\.animoro\.in\/anime\/kagurabachi<\/loc>/);
  assert.match(xml, /<loc>https:\/\/www\.animoro\.in\/anime\/kagurabachi-2<\/loc>/);
  assert.doesNotMatch(xml, /draft-id|private-anime|search\.html/);
});

test('uses clean anime canonicals and excludes mismatched canonical URLs', () => {
  const xml = buildSitemap([], [], [
    { slug: 'naruto', malId: 20, visibility: 'published' },
    {
      slug: 'kaguya-sama',
      malId: 456,
      visibility: 'published',
      seo: { canonicalUrl: 'https://www.animoro.in/anime/kaguya-sama' },
    },
    {
      slug: 'noncanonical-anime',
      malId: 789,
      visibility: 'published',
      canonicalUrl: 'https://www.animoro.in/anime/another-title',
    },
  ]);

  assert.match(xml, /<loc>https:\/\/www\.animoro\.in\/anime\/naruto<\/loc>/);
  assert.match(xml, /<loc>https:\/\/www\.animoro\.in\/anime\/kaguya-sama<\/loc>/);
  assert.doesNotMatch(xml, /noncanonical-anime/);
});

test('includes published upcoming records and excludes private or deleted public-looking records', () => {
  const xml = buildSitemap(
    [
      { slug: 'public-story', status: 'published' },
      { slug: 'deleted-story', status: 'published', deleted: true },
      { slug: 'private-story', status: 'published', isPrivate: true },
      { slug: 'archived-story', status: 'archived' },
    ],
    [],
    [
      { slug: 'public-anime', visibility: 'published' },
      { slug: 'naruto--20', visibility: 'published' },
      { slug: 'deleted-anime', visibility: 'published', deletedAt: new Date() },
      { slug: 'private-anime', visibility: 'private' },
    ],
    [
      { slug: 'public-upcoming', status: 'published', updatedAt: new Date('2026-11-15T12:00:00Z') },
      { slug: 'deleted-upcoming', status: 'published', isDeleted: true },
      { slug: 'draft-upcoming', status: 'draft' },
    ]
  );

  assert.match(xml, /https:\/\/www\.animoro\.in\/blog\/public-story/);
  assert.match(xml, /https:\/\/www\.animoro\.in\/anime\/public-anime/);
  assert.match(xml, /https:\/\/www\.animoro.in\/anime\/naruto/);
  assert.match(xml, /https:\/\/www\.animoro\.in\/upcoming-anime\/public-upcoming/);
  assert.match(xml, /<lastmod>2026-11-15<\/lastmod>/);
  assert.doesNotMatch(xml, /deleted-story|private-story|archived-story|deleted-anime|private-anime|deleted-upcoming|draft-upcoming/);
  const locations = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
  assert.equal(new Set(locations).size, locations.length);
  assert.ok(locations.every(location => location.startsWith('https://www.animoro.in/')));
});

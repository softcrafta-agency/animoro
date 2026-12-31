import assert from 'node:assert/strict';
import test from 'node:test';
import { readdir, readFile } from 'node:fs/promises';
import { getAnimePath, isValidAnimeDetailSlug } from '../../js/anime-url.js';
import { ANIME_COLLECTIONS, COLLECTION_DIRECTORY } from '../../js/anime-collections.js';
const root = new URL('../../', import.meta.url);
const vercel = JSON.parse(await readFile(new URL('vercel.json', root), 'utf8'));
const firebase = JSON.parse(await readFile(new URL('firebase.json', root), 'utf8'));
const vite = await readFile(new URL('vite.config.ts', root), 'utf8');
const animeHtml = await readFile(new URL('anime.html', root), 'utf8');
const animeClient = await readFile(new URL('js/anime.js', root), 'utf8');
const homeHtml = await readFile(new URL('index.html', root), 'utf8');
const calendarHtml = await readFile(new URL('anime-calendar.html', root), 'utf8');
const uiClient = await readFile(new URL('js/ui.js', root), 'utf8');
const sitemap = await readFile(new URL('api/_lib/sitemap.js', root), 'utf8');
const robots = await readFile(new URL('public/robots.txt', root), 'utf8');
const animeUrl = await readFile(new URL('js/anime-url.js', root), 'utf8');
const categoryHtml = await readFile(new URL('category.html', root), 'utf8');
const categoryClient = await readFile(new URL('js/category.js', root), 'utf8');

test('Vercel rewrites the anime directory and detail paths and permanently redirects the old page URL', () => {
  assert.deepEqual(vercel.rewrites.find(item => item.source === '/anime-list'), {
    source: '/anime-list',
    destination: '/anime.html',
  });
  const discoverySources = [
    '/anime/genre/:slug',
    '/anime/year/:year',
    '/anime/season/:slug',
    '/anime/type/:slug',
    '/anime/top-rated',
    '/anime/most-popular',
    '/anime/hidden-gems',
  ];
  const detailRewriteIndex = vercel.rewrites.findIndex(item => item.source === '/anime/:slug*');
  for (const source of discoverySources) {
    assert.ok(vercel.rewrites.some(item => item.source === source));
    assert.ok(vercel.rewrites.findIndex(item => item.source === source) < detailRewriteIndex);
  }
  assert.deepEqual(vercel.rewrites.find(item => item.source === '/anime/:slug*'), {
    source: '/anime/:slug*',
    destination: '/api/seo-page?type=anime&slug=:slug',
  });
  assert.deepEqual(vercel.redirects.find(item => item.source === '/anime.html'), {
    source: '/anime.html',
    destination: '/anime-list',
    statusCode: 301,
  });
  assert.equal(vercel.redirects.some(item => item.destination === '/anime.html'), false);
});

test('Firebase Hosting configures matching rewrite and permanent redirect', () => {
  assert.deepEqual(firebase.hosting.rewrites.find(item => item.source === '/anime-list'), {
    source: '/anime-list',
    destination: '/anime.html',
  });
  assert.deepEqual(firebase.hosting.rewrites.find(item => item.source === '/anime/**'), {
    source: '/anime/**',
    destination: '/anime.html',
  });
  assert.deepEqual(firebase.hosting.redirects.find(item => item.source === '/anime.html'), {
    source: '/anime.html',
    destination: '/anime-list',
    type: 301,
  });
});

test('Anime List build entry, canonical metadata, internal links, and sitemap use the clean directory route', () => {
  assert.match(vite, /anime:\s*path\.resolve\(__dirname,\s*'anime\.html'\)/);
  assert.match(animeHtml, /<title>Anime List: Explore Anime Series &amp; Genres \| Animoro<\/title>/);
  assert.match(animeHtml, /name="description" content="Explore anime by title, genre, format, airing status, popularity, and available ratings\./);
  assert.match(animeHtml, /<h1[^>]*>Anime List: Explore Anime Series &amp; Genres<\/h1>/);
  assert.match(animeHtml, /What is the Animoro Anime List\?/);
  assert.match(animeHtml, /id="animeListFaq"/);
  assert.match(animeHtml, /id="animeFaqJsonLd" type="application\/ld\+json"/);
  assert.match(animeHtml, /id="animeListFreshness"/);
  assert.match(animeHtml, /name="robots" content="index, follow"/);
  assert.match(animeHtml, /<meta property="og:url" content="https:\/\/www\.animoro\.in\/anime-list"\s*\/>/);
  assert.match(animeHtml, /<link rel="canonical" href="https:\/\/www\.animoro\.in\/anime-list"\s*\/>/);
  assert.equal((animeHtml.match(/rel="canonical"/g) || []).length, 1);
  assert.match(animeHtml, /href="\/anime-list"/);
  assert.match(sitemap, /'\/anime-list'/);
  assert.doesNotMatch(sitemap, /'\/anime\.html'/);
  assert.doesNotMatch(sitemap, /'\/hidden-gems\/'/);
  assert.doesNotMatch(sitemap, /'\/hindi-dubbed-anime\/'/);
  assert.doesNotMatch(sitemap, /'\/anime-status\/multiple-seasons\/'/);
  assert.doesNotMatch(sitemap, /'\/anime-by-theme\/overpowered-mc\/'/);
  assert.match(animeUrl, /return `\/anime\//);
  assert.match(animeHtml, /What is the Animoro Anime List\?/);
  assert.match(animeClient, /setJsonLd\('animeListJsonLd', createAnimeListStructuredData\(items\)\)/);
  assert.match(animeClient, /\$\('animeCatalogue'\)\.hidden = true/);
  assert.match(animeClient, /\$\('animeListJsonLd'\)\?\.remove\(\)/);
  assert.doesNotMatch(robots, /^Allow: \/api\/tenrai$/m);
  assert.match(robots, /^Disallow: \/api\/$/m);
});

test('Vercel uses a permanent apex-to-www redirect and server-rendered detail routes', () => {
  assert.deepEqual(vercel.redirects.find(item => item.has?.some(condition =>
    condition.type === 'host' && condition.value === 'animoro.in'
  )), {
    source: '/:path*',
    has: [{ type: 'host', value: 'animoro.in' }],
    destination: 'https://www.animoro.in/:path*',
    permanent: true,
  });

  test('anime collections use the shared SSR route, canonical slashes, and preserve the legacy popular alias', () => {
    assert.deepEqual(
      vercel.rewrites.find(item => item.source === COLLECTION_DIRECTORY.path),
      {
        source: COLLECTION_DIRECTORY.path,
        destination: '/api/seo-page?type=collection&slug=collections',
      }
    );
    for (const collection of ANIME_COLLECTIONS) {
      assert.deepEqual(
        vercel.rewrites.find(item => item.source === collection.path),
        {
          source: collection.path,
          destination: `/api/seo-page?type=collection&slug=${collection.slug}`,
        }
      );
      if (collection.slug !== 'most-popular-anime') {
        assert.deepEqual(
          vercel.redirects.find(item => item.source === collection.path.slice(0, -1)),
          {
            source: collection.path.slice(0, -1),
            destination: collection.path,
            statusCode: 301,
          }
        );
      }
    }
    assert.deepEqual(vercel.redirects.find(item => item.source === '/most-popular-anime'), {
      source: '/most-popular-anime',
      destination: '/anime/most-popular',
      statusCode: 308,
    });
    assert.match(animeHtml, /href="\/collections\/">Anime collections<\/a>/);
  });
  assert.deepEqual(vercel.rewrites.find(item => item.source === '/upcoming-anime/:slug*'), {
    source: '/upcoming-anime/:slug*',
    destination: '/api/seo-page?type=upcoming&slug=:slug',
  });
  assert.deepEqual(vercel.rewrites.find(item => item.source === '/category.html'), {
    source: '/category.html',
    destination: '/api/seo-page?type=category',
  });
  assert.match(vite, /name: 'rename-seo-category-template'/);
  assert.match(vite, /rename\([\s\S]*'category\.html'[\s\S]*'category-template\.html'/);
  assert.equal(vercel.rewrites.some(item => item.destination === '/category.html'), false);
  assert.match(categoryHtml, /name="robots" content="noindex, nofollow"/);
  assert.match(categoryClient, /and\(\s*where\('status', '==', 'published'\),\s*or\(/);
  assert.ok(firebase.hosting.rewrites.some(item =>
    item.source === '/category.html' && item.destination === '/category-template.html'
  ));
  assert.equal(vercel.functions['api/seo-page.js'].includeFiles,
    'dist/*.html');
});

test('anime detail renderer omits source links and Tenrai attribution while preserving details', () => {
  const sourceButtonLabel = ['View', 'source data'].join(' ');
  const attributionText = ['Data supplied by ', 'Tenrai. Details can change as source data is updated.'].join('');
  assert.doesNotMatch(animeClient, new RegExp(sourceButtonLabel));
  assert.doesNotMatch(animeClient, new RegExp(attributionText));
  assert.doesNotMatch(animeClient, /cached data from Tenrai/);
  assert.match(animeClient, /const listItem = \{ \.\.\.anime, kind: 'anime' \}/);
  assert.match(animeClient, /attachMyListToggle\(\$\('detailListButton'\), listItem/);
  assert.match(animeClient, /getAnimeDetails\(match\.groups\.id\)/);
});

test('ANIMORO 2.0 primary nav uses Schedule and keeps Anime Airing Today reachable from every page', () => {
  for (const html of [animeHtml, homeHtml, calendarHtml]) {
    assert.match(html, /<a href="\/schedule"[^>]*>Schedule<\/a>/);
    assert.match(html, /href="\/anime-calendar\.html">Anime Airing Today<\/a>/);
  }
  assert.match(calendarHtml, /<a href="\/schedule" data-nav="schedule" aria-current="page">Schedule<\/a>/);
});

test('Upcoming Anime rewrites and redirects do not target one another', () => {
  assert.ok(vercel.rewrites.some(item => item.source === '/upcoming-anime' && item.destination === '/upcoming-anime.html'));
  assert.ok(vercel.rewrites.some(item => item.source === '/upcoming-anime/:slug*' && item.destination.startsWith('/api/seo-page?')));
  assert.ok(firebase.hosting.rewrites.some(item => item.source === '/upcoming-anime' && item.destination === '/upcoming-anime.html'));
  assert.ok(firebase.hosting.rewrites.some(item => item.source.startsWith('/upcoming-anime/') && item.destination === '/upcoming-anime.html'));
  for (const redirects of [vercel.redirects, firebase.hosting.redirects]) {
    assert.ok(redirects.some(item => item.source === '/upcoming-anime.html' && item.destination === '/upcoming-anime'));
    assert.equal(redirects.some(item => item.destination === '/upcoming-anime.html'), false);
  }
});

test('anime detail links use clean slugs while legacy ID-qualified slugs remain parseable', () => {
  const path = getAnimePath({ title: 'Naruto', malId: 20 });
  const slug = path.slice('/anime/'.length);

  assert.equal(path, '/anime/naruto');
  assert.equal(isValidAnimeDetailSlug(slug), true);
  assert.equal(isValidAnimeDetailSlug('naruto--20'), true);
  assert.equal(isValidAnimeDetailSlug('naruto--0'), false);
  assert.equal(isValidAnimeDetailSlug('naruto--20/other'), false);
});

test('anime cards, search, calendar, recommendations, editorial, and SSR links share clean URL generation', async () => {
  const modules = [
    'js/components.js',
    'js/anime.js',
    'js/anime-calendar.js',
    'js/anime-collection-page.js',
    'js/search.js',
    'js/global-search.js',
    'js/blog.js',
    'js/anime-page-seo.js',
    'api/_lib/anime-discovery.js',
    'api/_lib/anime-collection-html.js',
    'api/_lib/article-html.js',
  ];
  const contents = await Promise.all(modules.map(file =>
    readFile(new URL(`../../${file}`, import.meta.url), 'utf8')
  ));

  assert.ok(contents.every(source => source.includes('getAnimePath')));
  for (const anime of [
    { title: 'Attack on Titan', malId: 16498 },
    { title: 'Attack on Titan', slug: 'attack-on-titan--16498', malId: 16498 },
    { title: 'Editor Pick', slug: 'my-manual-slug', malId: 16498 },
  ]) {
    assert.doesNotMatch(getAnimePath(anime), /--\d+$/);
  }
});

test('Vercel API route source files and browser endpoint paths agree', async () => {
  const apiAnalytics = await readFile(new URL('api/analytics.js', root), 'utf8');
  const apiIngestion = await readFile(new URL('api/analytics-event.js', root), 'utf8');
  const apiJikan = await readFile(new URL('api/jikan.js', root), 'utf8');
  const apiMangaDex = await readFile(new URL('api/_lib/mangadex-handler.js', root), 'utf8');
  const adminClient = await readFile(new URL('js/admin-visitor-analytics.js', root), 'utf8');
  const publicClient = await readFile(new URL('js/visitor-analytics.js', root), 'utf8');
  assert.match(apiAnalytics, /export default function handler/);
  assert.match(apiAnalytics, /request\.query\?\.service === 'seo-copilot'/);
  assert.ok(vercel.rewrites.some(item =>
    item.source === '/api/seo-copilot' &&
    item.destination === '/api/analytics?service=seo-copilot'
  ));
  assert.ok(vercel.rewrites.some(item =>
    item.source === '/api/mangadex' &&
    item.destination === '/api/analytics?service=mangadex'
  ));
  assert.match(apiAnalytics, /request\.query\?\.service === 'mangadex'/);
  assert.match(apiMangaDex, /getMangaDexRequestUrl/);
  assert.match(apiIngestion, /export default createAnalyticsEventHandler\(\)/);
  assert.match(apiJikan, /export default createJikanHandler\(\)/);
  assert.match(apiJikan, /getJikanRequestUrl/);
  assert.match(adminClient, /\/api\/analytics\?/);
  assert.match(publicClient, /\/api\/analytics-event/);
});

test('Vercel excludes underscore-prefixed root API tests and stays within the Hobby function limit', async () => {
  const entries = await readdir(new URL('api/', root), { withFileTypes: true });
  const sourceFiles = entries.filter(entry =>
    entry.isFile() &&
    /\.(?:js|mjs|ts)$/.test(entry.name)
  );
  const testFiles = sourceFiles.filter(entry => entry.name.endsWith('.test.js'));
  const functionFiles = sourceFiles.filter(entry => !entry.name.startsWith('_'));

  assert.equal(testFiles.length, 6);
  assert.ok(testFiles.every(entry => entry.name.startsWith('_')));
  assert.equal(functionFiles.length, 12);
  assert.ok(functionFiles.length <= 12);
});

test('mobile menu controls declare their drawer state and are non-submit buttons', async () => {
  for (const file of ['index.html', 'anime.html', 'upcoming-anime.html']) {
    const html = await readFile(new URL(file, root), 'utf8');
    assert.match(html, /id="hamburgerBtn"[^>]*type="button"[^>]*aria-controls="mobileNavDrawer"[^>]*aria-expanded="false"/);
  }
});

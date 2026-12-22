import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createAnimeListStructuredData } from './anime-page-seo.js';
import { getAnimeCanonicalUrl } from './anime-url.js';
import { TENRAI_GENRES } from './tenrai-genres.js';

const root = new URL('../', import.meta.url);
const [animeHtml, animeJs, homeHtml, homeJs, aboutHtml, llms, browseJs] = await Promise.all([
  readFile(new URL('anime.html', root), 'utf8'),
  readFile(new URL('js/anime.js', root), 'utf8'),
  readFile(new URL('index.html', root), 'utf8'),
  readFile(new URL('js/home.js', root), 'utf8'),
  readFile(new URL('about.html', root), 'utf8'),
  readFile(new URL('public/llms.txt', root), 'utf8'),
  readFile(new URL('js/browse.js', root), 'utf8'),
]);

test('anime collection structured data omits ItemList until visible results exist', () => {
  const data = createAnimeListStructuredData();
  const types = data['@graph'].map(item => item['@type']);

  assert.deepEqual(types, ['CollectionPage', 'BreadcrumbList']);
  assert.equal(data['@graph'][0].url, 'https://www.animoro.in/anime-list');
  assert.equal(data['@graph'][0].publisher['@id'], 'https://www.animoro.in/#organization');
});

test('anime detail merge helper is module-scoped and imported by the page', () => {
  assert.match(animeJs, /from '\.\/anime-detail-core\.js'/);
  assert.doesNotMatch(animeJs, /function mergeManualAnimeDetail\(/);
  assert.match(animeJs, /mergeManualAnimeDetail\(anime, manual\)/);
});

test('anime ItemList mirrors actual directory entries and links to their detail URLs', () => {
  const data = createAnimeListStructuredData([
    { title: 'Cowboy Bebop', slug: 'cowboy-bebop', malId: 1 },
    { title: 'Editor-managed Anime', slug: 'editor-managed-anime' },
  ]);
  const collection = data['@graph'].find(item => item['@type'] === 'CollectionPage');
  const list = data['@graph'].find(item => item['@type'] === 'ItemList');

  assert.equal(collection.mainEntity['@id'], 'https://www.animoro.in/anime-list#anime-results');
  assert.equal(list.numberOfItems, 2);
  assert.deepEqual(list.itemListElement, [
    {
      '@type': 'ListItem',
      position: 1,
      name: 'Cowboy Bebop',
      url: 'https://www.animoro.in/anime/cowboy-bebop--1',
    },
    {
      '@type': 'ListItem',
      position: 2,
      name: 'Editor-managed Anime',
      url: 'https://www.animoro.in/anime/editor-managed-anime',
    },
  ]);
});

test('anime detail canonical URLs preserve an existing ID-qualified slug', () => {
  const slug = 'oha-suta-dai-go-gakuen--65485';

  assert.equal(
    getAnimeCanonicalUrl({ title: slug, slug, malId: 65485 }),
    `https://www.animoro.in/anime/${slug}`
  );
});

test('homepage metadata and structured data declare the Animoro identity and functional search', () => {
  const jsonLd = [...homeHtml.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(match => JSON.parse(match[1]));
  const graph = jsonLd.flatMap(item => item['@graph'] || [item]);
  const organization = graph.find(item => item['@type'] === 'Organization');
  const website = graph.find(item => item['@type'] === 'WebSite');
  const faq = graph.find(item => item['@type'] === 'FAQPage');

  assert.equal(organization['@id'], 'https://www.animoro.in/#organization');
  assert.equal(organization.name, 'Animoro');
  assert.equal(organization.logo.url, 'https://www.animoro.in/animoro-logo-circle.png');
  assert.equal(website.publisher['@id'], organization['@id']);
  assert.equal(website.potentialAction.target, 'https://www.animoro.in/search.html?q={search_term_string}');
  assert.equal(faq, undefined);
  const description = homeHtml.match(/<meta name="description" content="([^"]+)"/)?.[1];
  assert.equal(description.length, 135);
  assert.equal(homeHtml.match(/<meta property="og:description" content="([^"]+)"/)?.[1], description);
  assert.equal(homeHtml.match(/<meta name="twitter:description" content="([^"]+)"/)?.[1], description);
  assert.match(homeHtml, /<h1[^>]*id="homeTitle"[^>]*>Explore Beyond Anime\.<\/h1>/);
  for (const id of ['heroWall', 'trendingRail', 'moodGrid', 'popularRail', 'seasonTabs', 'genreCloud', 'similarForm', 'todayList', 'newsSplit', 'articlesGrid']) {
    assert.match(homeHtml, new RegExp(`id="${id}"`), `home is missing #${id}`);
  }
  assert.equal((homeHtml.match(/<h1\b/g) || []).length, 1);
  assert.equal((homeHtml.match(/rel="canonical"/g) || []).length, 1);
  assert.match(homeHtml, /name="twitter:image"/);
  assert.match(homeHtml, /href="\/anime-list"/);
  assert.match(homeHtml, /href="\/anime-calendar\.html"/);
});

test('homepage ranking uses the active period parameter and never references an undeclared period', () => {
  assert.match(homeJs, /function renderHeroFeature\(anime, period = 'week', label = ''\)/);
  const renderStart = homeJs.indexOf('function renderHeroFeature');
  const renderBrace = homeJs.indexOf('{', renderStart);
  let depth = 0;
  let renderEnd = renderBrace;
  for (; renderEnd < homeJs.length; renderEnd += 1) {
    if (homeJs[renderEnd] === '{') depth += 1;
    if (homeJs[renderEnd] === '}') {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  const renderFunction = homeJs.slice(renderStart, renderEnd + 1);
  assert.doesNotMatch(renderFunction, /activePeriod/);
  assert.match(homeJs, /periodLabels\[period\]/);
  assert.match(homeJs, /periodLabels\[activePeriod\]/);
  assert.match(homeJs, /Most watched \$\{periodLabels\[period\]\.toLowerCase\(\)\}/);
});

test('homepage full ranking section does not cap full ranking cards', () => {
  assert.match(homeJs, /loadWeeklyHeroFeature/);
  assert.doesNotMatch(homeJs, /\/api\/ranking\?period=\$\{[^}]+\}&limit=/);
  assert.doesNotMatch(homeJs, /fillPosters\(rail, trendingCache, \{ limit: 10/);
  assert.doesNotMatch(homeJs, /heroFeature[\s\S]*One Piece/i);
});

test('homepage global popular hero uses AniList/Jikan global popularity rather than visitor rankings', () => {
  assert.match(homeJs, /resource=global-popular-week/);
  assert.doesNotMatch(homeJs, /loadWeeklyHeroFeature[\s\S]*fetch\('\/api\/ranking\?period=week'/);
  assert.match(homeJs, /Most Popular \$\{periodLabels\[activePeriod\]\}/);
});

test('About page publisher information and FAQ schema match visible site coverage', () => {
  const faqScript = aboutHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
  const faq = JSON.parse(faqScript);

  assert.match(aboutHtml, /<title>About Animoro/);
  assert.match(aboutHtml, /Animoro<\/strong> is the publisher name used across this website/);
  assert.equal(faq.mainEntity.length, 3);
  for (const question of faq.mainEntity) {
    assert.ok(aboutHtml.includes(question.name));
    assert.ok(aboutHtml.includes(question.acceptedAnswer.text));
  }
  assert.doesNotMatch(aboutHtml, /was founded with a singular conviction|creator interviews|real journalism/i);
});

test('Anime List has a 50–60 character title and visible FAQ matches its structured data', () => {
  const title = animeHtml.match(/<title>(.*?)<\/title>/)?.[1]?.replace(/&amp;/g, '&');
  const faqScript = animeHtml.match(/<script id="animeFaqJsonLd" type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
  const faq = JSON.parse(faqScript);

  assert.ok(title.length >= 50 && title.length <= 60, `Unexpected title length: ${title.length}`);
  assert.equal(faq.mainEntity.length, 7);
  for (const question of faq.mainEntity) {
    assert.ok(animeHtml.includes(question.name));
    assert.ok(animeHtml.includes(question.acceptedAnswer.text.slice(0, 40)));
  }
  assert.match(animeHtml, /https:\/\/api\.tenrai\.org\/documentation/);
  assert.match(animeHtml, /https:\/\/myanimelist\.net\//);
  assert.equal((animeHtml.match(/<h1\b/g) || []).length, 1);
  assert.equal((animeHtml.match(/rel="canonical"/g) || []).length, 1);
});

test('Anime List uses the shared browse engine with URL-synced filters', () => {
  assert.match(animeHtml, /data-browse-panel/);
  assert.match(animeHtml, /data-browse-results/);
  assert.match(animeHtml, /data-browse-sort/);
  assert.match(animeHtml, /data-browse-alpha/);
  assert.match(animeJs, /createBrowser\(/);
  assert.match(browseJs, /window\.history\.pushState/);
  assert.match(browseJs, /addEventListener\('popstate'/);
  assert.match(browseJs, /data-reset-filters/);
});

test('llms.txt points to implemented Animoro routes', () => {
  for (const url of [
    'https://www.animoro.in/',
    'https://www.animoro.in/anime-list',
    'https://www.animoro.in/discover',
    'https://www.animoro.in/genres',
    'https://www.animoro.in/recommendations',
    'https://www.animoro.in/schedule',
    'https://www.animoro.in/news',
    'https://www.animoro.in/upcoming-anime',
    'https://www.animoro.in/anime-calendar.html',
    'https://www.animoro.in/category.html?category=Anime%20News',
    'https://www.animoro.in/blogs.html',
    'https://www.animoro.in/about.html',
    'https://www.animoro.in/contact.html',
  ]) {
    assert.ok(llms.includes(url), `Missing route in llms.txt: ${url}`);
  }
});

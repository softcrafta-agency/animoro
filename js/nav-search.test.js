import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { DISCOVERY_NAV, PRIMARY_NAV, SHELL_PAGES, renderShell } from '../scripts/shell-template.mjs';

const root = new URL('../', import.meta.url);
const pageFiles = Object.keys(SHELL_PAGES);
const pages = await Promise.all(pageFiles.map(async file => [file, await readFile(new URL(file, root), 'utf8')]));
const css = await readFile(new URL('css/animoro.css', root), 'utf8');
const livePage = await readFile(new URL('live.html', root), 'utf8');
const shellScript = await readFile(new URL('js/shell.js', root), 'utf8');
const vercelConfig = JSON.parse(await readFile(new URL('vercel.json', root), 'utf8'));

test('every shell page has one header search link to /search.html with an accessible name', () => {
  for (const [file, html] of pages) {
    const header = html.match(/<header class="site-header"[\s\S]*?<\/header>/)?.[0] || '';
    const links = [...header.matchAll(/<a\b[^>]*class="icon-btn header-search-btn"[^>]*>/g)];
    assert.equal(links.length, 1, `${file} should have exactly one header search button`);
    assert.match(links[0][0], /href="\/search\.html"/);
    assert.match(links[0][0], /aria-label="Search anime"/);
    assert.match(links[0][0], /data-open-search/);
  }
});

test('primary navigation lists all required links once each, in order', () => {
  assert.deepEqual(PRIMARY_NAV.map(item => item.label),
    ['Home', 'Discover', 'LIVE', 'Anime', 'Manhwa', 'Genres', 'Recommendations', 'Schedule', 'Articles']);
  for (const [file, html] of pages) {
    const nav = html.match(/<nav class="main-nav"[\s\S]*?<\/nav>/)?.[0] || '';
    const hrefs = [...nav.matchAll(/href="([^"]+)"/g)].map(match => match[1]);
    const drawer = html.match(/<nav class="drawer-nav" aria-label="Mobile navigation">[\s\S]*?<\/nav>/)?.[0] || '';
    const account = html.match(/<nav class="drawer-nav" aria-label="Account">[\s\S]*?<\/nav>/)?.[0] || '';
    assert.equal(new Set(hrefs).size, hrefs.length, `${file} has duplicate nav links`);
    assert.equal(hrefs.length, 9, `${file} should have 9 primary links`);
    assert.equal((nav.match(/href="\/manhwa\/"/g) || []).length, 1, `${file} desktop navigation should have one Manhwa link`);
    assert.equal((drawer.match(/href="\/manhwa\/"/g) || []).length, 1, `${file} mobile navigation should have one Manhwa link`);
    assert.equal((nav.match(/href="\/live"/g) || []).length, 1, `${file} desktop navigation should have one LIVE link`);
    assert.equal((drawer.match(/href="\/live"/g) || []).length, 1, `${file} mobile navigation should have one LIVE link`);
    assert.doesNotMatch(account, /href="\/live"|>LIVE</, `${file} should not place LIVE in Your Account`);
    assert.doesNotMatch(nav, /data-nav="news"|href="\/news"/, `${file} should not link to News in the primary navigation`);
    assert.doesNotMatch(drawer, /data-nav="news"|href="\/news"/, `${file} should not link to News in the mobile drawer`);
  }
});

test('the More drawer contains categorized discovery links with configured destinations', () => {
  const { header } = renderShell();
  const anime = header.match(/<nav class="drawer-nav" aria-label="Anime discovery">([\s\S]*?)<\/nav>/)?.[1] || '';
  const articles = header.match(/<nav class="drawer-nav" aria-label="Article discovery">([\s\S]*?)<\/nav>/)?.[1] || '';
  const rewriteSources = new Set(vercelConfig.rewrites.map(rewrite => rewrite.source));

  for (const [items, markup] of [[DISCOVERY_NAV.anime, anime], [DISCOVERY_NAV.articles, articles]]) {
    const links = [...markup.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)];
    assert.deepEqual(links.map(([, href, label]) => ({ href, label })), items);
    for (const { href } of items) assert.ok(rewriteSources.has(href), `${href} should have a configured route`);
  }
  assert.match(header, /SEO Pages \/ Discover/);
  assert.match(header, /Anime Discovery/);
  assert.match(header, /Article Discovery/);
});

test('Manhwa is active in the shared desktop and mobile navigation', () => {
  const { header } = renderShell({ active: SHELL_PAGES['manhwa.html'].active });
  assert.match(header, /<a href="\/manhwa\/" data-nav="manhwa" aria-current="page">Manhwa<\/a>/);
  assert.match(shellScript, /pathname\.startsWith\('\/manhwa'\)\) return 'manhwa'/);
  assert.ok(vercelConfig.rewrites.some(rewrite => rewrite.source === '/manhwa/'));
  for (const file of ['manhwa.html']) {
    const html = pages.find(([name]) => name === file)?.[1] || '';
    const nav = html.match(/<nav class="main-nav"[\s\S]*?<\/nav>/)?.[0] || '';
    const drawer = html.match(/<nav class="drawer-nav" aria-label="Mobile navigation">[\s\S]*?<\/nav>/)?.[0] || '';
    for (const markup of [nav, drawer]) assert.match(markup, /href="\/manhwa\/" data-nav="manhwa" aria-current="page">Manhwa<\/a>/);
  }
});

test('the standalone Live page gets its active LIVE links from the shared shell', () => {
  const mainNav = livePage.match(/<nav class="main-nav"[\s\S]*?<\/nav>/)?.[0] || '';
  const drawerNav = livePage.match(/<nav class="drawer-nav"[\s\S]*?<\/nav>/)?.[0] || '';
  for (const nav of [mainNav, drawerNav]) {
    assert.doesNotMatch(nav, /href="\/live"/);
  }
  assert.match(shellScript, /pathname\.startsWith\('\/live'\)\) return 'live'/);
  assert.match(shellScript, /if \(nav\.querySelector\('a\[href="\/live"\], a\[href="\/live\.html"\]'\)\) return;/);
  assert.match(shellScript, /liveLink\.href = '\/live';[\s\S]*?liveLink\.dataset\.nav = 'live';[\s\S]*?discoverLink\.after\(liveLink\)/);
});

test('mobile drawer section labels match navigation link typography', () => {
  assert.match(css, /\.drawer-nav a \{[^}]*font-weight:\s*500;[^}]*font-size:\s*1\.05rem;[^}]*color:\s*var\(--text-2\);/);
  assert.match(css, /\.drawer-label \{[^}]*font-size:\s*1\.05rem;[^}]*line-height:\s*1\.6;[^}]*color:\s*var\(--text-2\);[^}]*font-weight:\s*500;/);
  assert.match(css, /\.drawer-label \{[^}]*padding:\s*14px 24px;/);
});

test('runtime LIVE fallback excludes the account drawer and inserts beside Discover', () => {
  assert.match(shellScript, /querySelectorAll\('\.main-nav, \.drawer-nav\[aria-label="Mobile navigation"\]'\)/);
  assert.match(shellScript, /const discoverLink = nav\.querySelector\('a\[data-nav="discover"\]'\);\s*if \(discoverLink\) discoverLink\.after\(liveLink\);/);
  assert.doesNotMatch(shellScript, /querySelectorAll\('\.main-nav, \.drawer-nav, \.bottom-nav'\)/);
});

test('Articles retains its active navigation state and News content remains in the footer', () => {
  const articles = pages.find(([file]) => file === 'blogs.html')[1];
  assert.match(articles, /href="\/blogs\.html" data-nav="articles" aria-current="page">Articles<\/a>/);
  const { footer } = renderShell({ active: '' });
  assert.match(footer, /<li><a href="\/news">News<\/a><\/li>/);
});

test('every page carries the skip link, one main landmark and the single stylesheet', () => {
  for (const [file, html] of pages) {
    assert.match(html, /class="skip-link"/, file);
    assert.equal((html.match(/<main\b/g) || []).length, 1, `${file} main landmarks`);
    assert.match(html, /\/css\/animoro\.css/, file);
    assert.doesNotMatch(html, /css\/(style|responsive)\.css/, file);
  }
});

test('every shell page gets one GIF loading screen without hiding its page content', () => {
  for (const [file, html] of pages) {
    assert.equal((html.match(/id="pageLoader"/g) || []).length, 1, `${file} should have one loader`);
    assert.match(html, /src="\/Kei%20%EC%BC%80%EC%9D%B4%20GIF\.gif"/, file);
    assert.equal((html.match(/<script type="module" src="\/js\/loading-screen\.js"><\/script>/g) || []).length, 1, `${file} should load the loader module once`);
    assert.doesNotMatch(html, /<script src="\/js\/loading-screen\.js"/, file);
    assert.match(html, /<main\b[^>]*>/, file);
  }
  assert.match(css, /object-fit:\s*contain/);
  assert.match(css, /@media \(max-width: 480px\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});

test('mobile bottom navigation exposes the five editorial destinations and keeps My List in the drawer', () => {
  const { header } = renderShell({ active: 'home' });
  const nav = header.match(/<nav class="bottom-nav"[\s\S]*?<\/nav>/)?.[0] || '';
  const labels = [...nav.matchAll(/<span>([^<]+)<\/span>/g)].map(match => match[1]);
  assert.deepEqual(labels, ['Home', 'Articles', 'Discover', 'Search', 'More']);
  assert.match(nav, /href="\/blogs\.html" data-nav="articles"/);
  assert.match(nav, /href="\/discover" data-nav="discover"/);
  assert.match(nav, /href="\/search\.html" data-nav="search" data-open-search/);
  assert.match(nav, /id="mobileMoreNavButton"[^>]+aria-controls="mobileNavDrawer"/);
  assert.match(header, /<a href="\/my-list" data-nav="my-list">My List<\/a>/);
  assert.match(css, /\.bottom-nav\b/);
  assert.match(css, /safe-area-inset-bottom/);
});

test('search route keeps Discover selected in the primary navigation and Search selected on mobile', () => {
  const { header } = renderShell({ active: 'search' });
  assert.match(header, /<a href="\/discover" data-nav="discover" aria-current="page">Discover<\/a>/);
  assert.match(header, /<a href="\/search\.html" data-nav="search" data-open-search aria-current="page">/);
});

test('the Search page keeps its working form', async () => {
  const searchPage = await readFile(new URL('search.html', root), 'utf8');
  assert.match(searchPage, /<form id="searchForm" action="\/search\.html"/);
});

test('the footer links to Terms and Privacy and shows no invented social profiles', () => {
  const { footer } = renderShell({ active: '' });
  assert.match(footer, /href="\/terms"/);
  assert.match(footer, /href="\/privacy"/);
  assert.match(footer, /href="\/about"/);
  assert.match(footer, /href="\/contact"/);
  assert.match(footer, /href="\/editorial-policy"/);
  assert.match(footer, /href="\/copyright"/);
  assert.doesNotMatch(footer, /instagram\.com|twitter\.com|x\.com|discord\.gg/);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PRIMARY_NAV, SHELL_PAGES, renderShell } from '../scripts/shell-template.mjs';

const root = new URL('../', import.meta.url);
const pageFiles = Object.keys(SHELL_PAGES);
const pages = await Promise.all(pageFiles.map(async file => [file, await readFile(new URL(file, root), 'utf8')]));
const css = await readFile(new URL('css/animoro.css', root), 'utf8');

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

test('primary navigation lists the seven required links once each, in order', () => {
  assert.deepEqual(PRIMARY_NAV.map(item => item.label),
    ['Home', 'Discover', 'Anime', 'Genres', 'Recommendations', 'Schedule', 'Articles']);
  for (const [file, html] of pages) {
    const nav = html.match(/<nav class="main-nav"[\s\S]*?<\/nav>/)?.[0] || '';
    const hrefs = [...nav.matchAll(/href="([^"]+)"/g)].map(match => match[1]);
    const drawer = html.match(/<nav class="drawer-nav" aria-label="Mobile navigation">[\s\S]*?<\/nav>/)?.[0] || '';
    assert.equal(new Set(hrefs).size, hrefs.length, `${file} has duplicate nav links`);
    assert.equal(hrefs.length, 7, `${file} should have 7 primary links`);
    assert.doesNotMatch(nav, /data-nav="news"|href="\/news"/, `${file} should not link to News in the primary navigation`);
    assert.doesNotMatch(drawer, /data-nav="news"|href="\/news"/, `${file} should not link to News in the mobile drawer`);
  }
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
  assert.match(footer, /href="\/privacy\.html"/);
  assert.doesNotMatch(footer, /instagram\.com|twitter\.com|x\.com|discord\.gg/);
});

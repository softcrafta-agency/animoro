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
    ['Home', 'Discover', 'Anime', 'Genres', 'Recommendations', 'Schedule', 'News']);
  for (const [file, html] of pages) {
    const nav = html.match(/<nav class="main-nav"[\s\S]*?<\/nav>/)?.[0] || '';
    const hrefs = [...nav.matchAll(/href="([^"]+)"/g)].map(match => match[1]);
    assert.equal(new Set(hrefs).size, hrefs.length, `${file} has duplicate nav links`);
    assert.equal(hrefs.length, 7, `${file} should have 7 primary links`);
  }
});

test('every page carries the skip link, one main landmark and the single stylesheet', () => {
  for (const [file, html] of pages) {
    assert.match(html, /class="skip-link"/, file);
    assert.equal((html.match(/<main\b/g) || []).length, 1, `${file} main landmarks`);
    assert.match(html, /\/css\/animoro\.css/, file);
    assert.doesNotMatch(html, /css\/(style|responsive)\.css/, file);
  }
});

test('mobile bottom navigation exposes Home, Discover, Search, My List and Menu', () => {
  const { header } = renderShell({ active: 'home' });
  const nav = header.match(/<nav class="bottom-nav"[\s\S]*?<\/nav>/)?.[0] || '';
  const labels = [...nav.matchAll(/<span>([^<]+)<\/span>/g)].map(match => match[1]);
  assert.deepEqual(labels, ['Home', 'Discover', 'Search', 'My List', 'Menu']);
  assert.match(css, /\.bottom-nav\b/);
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

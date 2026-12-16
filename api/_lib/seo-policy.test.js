import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const robots = await readFile(new URL('public/robots.txt', root), 'utf8');

test('private and admin pages expose noindex directives to crawlers', async () => {
  const pages = [
    'login.html',
    'register.html',
    'account.html',
    'my-list.html',
    'search.html',
    'admin.html',
    'admin-login.html',
    'admin-post-editor.html',
  ];

  for (const page of pages) {
    const html = await readFile(new URL(page, root), 'utf8');
    assert.match(html, /<meta name="robots" content="noindex, nofollow"\s*\/?>/, page);
  }
});

test('robots.txt allows crawlers to read admin noindex directives but keeps API paths disallowed', () => {
  assert.match(robots, /^Allow: \/$/m);
  assert.doesNotMatch(robots, /^Disallow: \/admin(?:\.html|-login\.html|-post-editor\.html)$/m);
  assert.match(robots, /^Disallow: \/api\/$/m);
  assert.match(robots, /^Sitemap: https:\/\/www\.animoro\.in\/sitemap\.xml$/m);
});

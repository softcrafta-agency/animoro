import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditArticleSnapshot,
  extractArticleSnapshot,
} from './export-articles-local.mjs';

test('extracts article title, H1, canonical, content and media metadata', () => {
  const snapshot = extractArticleSnapshot(`
    <html><head><title>Best Romance Anime 2026 | Animoro</title>
    <meta name="description" content="Romance recommendations">
    <link rel="canonical" href="https://www.animoro.in/blog/best-romance-anime-2026"></head>
    <body><article><h1>Best Romance Anime 2026</h1><p>Five selections.</p>
    <h2>Selection One</h2><a href="/blog/one">Read one</a><img src="/cover.webp" alt="Cover" width="300" height="450"></article></body></html>
  `, 'https://www.animoro.in/blog/best-romance-anime-2026', 'best-romance-anime-2026');

  assert.equal(snapshot.h1, 'Best Romance Anime 2026');
  assert.equal(snapshot.canonical, 'https://www.animoro.in/blog/best-romance-anime-2026');
  assert.equal(snapshot.headings.length, 2);
  assert.equal(snapshot.links.length, 1);
  assert.equal(snapshot.images.length, 1);
});

test('auditor identifies title mismatch and prioritized evidence reviews', () => {
  const issues = auditArticleSnapshot({
    slug: 'best-romance-anime-2026',
    title: 'Different title | Animoro',
    h1: 'Best Romance Anime 2026',
    metaDescription: 'Description',
    canonical: 'https://www.animoro.in/blog/best-romance-anime-2026',
    text: 'October 2026 and Black Clover',
    headings: [],
    links: [],
    images: [],
  });
  const codes = issues.map(issue => issue.code);
  assert.ok(codes.includes('TITLE_H1_MISMATCH'));
  assert.ok(codes.includes('ROMANCE_TITLE_YEAR_REVIEW'));
  assert.ok(codes.includes('OLDER_NEWS_CONTEXT_REVIEW'));
});

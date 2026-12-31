import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getArticlePostRuleViolations,
  getArticleCategories,
  hasExternalArticleSourceLink,
  isValidArticleCategory,
  isValidArticleCategories,
  isValidFeaturedOrder,
  isValidSearchIntent,
  normalizeArticleCategories,
  normalizeArticleKeywords,
  normalizeArticleTags,
  requiresExternalArticleSource,
  getArticleKeywordCoverage,
  getArticleKeywordFields,
  getArticleSecondaryKeywords,
} from './article-editor-fields.js';

test('accepts a valid article payload under Firestore post rules', () => {
  assert.deepEqual(getArticlePostRuleViolations({
    title: 'Article',
    slug: 'article',
    content: '<p>Article body</p>',
    category: 'Guides',
    status: 'draft',
    authorName: 'Author',
    authorId: 'author-id',
    authorSlug: 'author',
    authorUid: 'admin-uid',
    authorEmail: 'admin@example.test',
    tags: [],
    featured: false,
    featuredOrder: 1,
  }, { isCreate: true }), []);
});

test('reports post rule violations before attempting a Firestore write', () => {
  const violations = getArticlePostRuleViolations({
    title: 'Article',
    slug: 'article',
    content: '<p>data:image/png;base64,AAAA</p>',
    category: 'Guides',
    status: 'scheduled',
    coverImage: null,
    authorName: 'Author',
    authorId: 'author-id',
  }, { isCreate: true });

  assert.ok(violations.includes('content must not contain inline data:image content.'));
  assert.ok(violations.includes('status must be draft or published.'));
  assert.ok(violations.some(violation => violation.startsWith('coverImage must be a string')));
  assert.ok(violations.includes('authorSlug is required.'));
});

test('normalizes tags and prevents case-insensitive duplicates', () => {
  assert.deepEqual(
    normalizeArticleTags([' #Action ', 'action', '', '#Drama', 'Drama']),
    ['Action', 'Drama']
  );
});

test('normalizes legacy comma-separated keywords and removes duplicates', () => {
  assert.deepEqual(
    normalizeArticleKeywords(' Black Torch, black torch , Jiro Azuma, , supernatural anime, Black Torch '),
    ['Black Torch', 'Jiro Azuma', 'supernatural anime']
  );
});

test('normalizes newline-separated keywords and removes duplicates', () => {
  assert.deepEqual(
    normalizeArticleKeywords(' Black Torch\nJiro Azuma\r\nblack torch, supernatural anime\n'),
    ['Black Torch', 'Jiro Azuma', 'supernatural anime']
  );
});

test('builds the persisted keyword fields consistently for new and edited articles', () => {
  assert.deepEqual(
    getArticleKeywordFields(' Black Torch   Story ', 'Jiro Azuma\nsupernatural anime, jiro azuma'),
    {
      primaryKeyword: 'Black Torch Story',
      secondaryKeywords: ['Jiro Azuma', 'supernatural anime'],
      keywords: ['Black Torch Story', 'Jiro Azuma', 'supernatural anime'],
      relatedKeywords: ['Jiro Azuma', 'supernatural anime'],
    }
  );
  assert.deepEqual(
    getArticleKeywordFields('Black Torch Story', 'Jiro Azuma, supernatural anime'),
    getArticleKeywordFields('Black Torch Story', 'Jiro Azuma\nsupernatural anime')
  );
});

test('restores legacy keyword fields when the canonical secondary keyword list is empty', () => {
  assert.deepEqual(getArticleSecondaryKeywords({
    primaryKeyword: 'Black Torch',
    secondaryKeywords: [],
    keywords: ['Black Torch', 'Jiro Azuma', ' supernatural   anime '],
  }), ['Jiro Azuma', 'supernatural anime']);
  assert.deepEqual(getArticleSecondaryKeywords({
    focusKeyword: 'Black Torch',
    relatedKeywords: 'Black Torch, Jiro Azuma',
  }), ['Jiro Azuma']);
  assert.deepEqual(getArticleSecondaryKeywords({
    secondaryKeywords: ['Jiro Azuma'],
    keywords: ['Older phrase'],
  }), ['Jiro Azuma']);
  const clearedFields = getArticleKeywordFields('Black Torch', []);
  assert.deepEqual(clearedFields.relatedKeywords, []);
  assert.deepEqual(getArticleSecondaryKeywords(clearedFields), []);
});

test('reports phrase use in article text and headings without changing content', () => {
  assert.deepEqual(
    getArticleKeywordCoverage(
      'Jiro Azuma, supernatural anime, missing phrase',
      '<h2>Jiro Azuma and the supernatural anime story</h2><p>More context about Jiro Azuma.</p>'
    ),
    [
      { keyword: 'Jiro Azuma', inContent: true, inHeading: true },
      { keyword: 'supernatural anime', inContent: true, inHeading: true },
      { keyword: 'missing phrase', inContent: false, inHeading: false },
    ]
  );
});

test('accepts supported search intents only', () => {
  assert.equal(isValidSearchIntent('informational'), true);
  assert.equal(isValidSearchIntent('commercial'), true);
  assert.equal(isValidSearchIntent('unknown'), false);
});

test('accepts registered categories and preserves an existing legacy category', () => {
  const registeredCategories = ['Anime News', 'Romance Anime'];
  assert.equal(isValidArticleCategory('Anime News', registeredCategories), true);
  assert.equal(isValidArticleCategory('Romance Anime', registeredCategories), true);
  assert.equal(isValidArticleCategory('Legacy Category', registeredCategories, 'Legacy Category'), true);
  assert.equal(isValidArticleCategory('Unsupported', registeredCategories), false);
});

test('normalizes multi-category selections and prevents duplicates', () => {
  assert.deepEqual(
    normalizeArticleCategories([' Reviews ', 'Anime News', 'reviews', '', null]),
    ['Reviews', 'Anime News']
  );
  assert.deepEqual(getArticleCategories({ category: 'Legacy' }), ['Legacy']);
  assert.deepEqual(getArticleCategories({ category: ['Reviews', 'Anime News'] }), ['Reviews', 'Anime News']);
  assert.deepEqual(
    getArticleCategories({ category: 'Reviews', categories: ['Anime News', 'Reviews'] }),
    ['Anime News', 'Reviews']
  );
});

test('validates selected categories while preserving saved categories not in the registry', () => {
  const registeredCategories = ['Anime News', 'Reviews'];
  assert.equal(isValidArticleCategories(['Anime News', 'Reviews'], registeredCategories), true);
  assert.equal(isValidArticleCategories(['Saved Legacy'], registeredCategories, ['Saved Legacy']), true);
  assert.equal(isValidArticleCategories(['Unsupported'], registeredCategories), false);
  assert.equal(isValidArticleCategories([], registeredCategories), false);
});

test('detects HTTPS source links without treating internal or insecure links as citations', () => {
  assert.equal(hasExternalArticleSourceLink('<a href="https://publisher.example/news">Source</a>'), true);
  assert.equal(hasExternalArticleSourceLink('<a href="/blog/related">Internal</a>'), false);
  assert.equal(hasExternalArticleSourceLink('<a href="http://publisher.example/news">Insecure</a>'), false);
  assert.equal(hasExternalArticleSourceLink('<a href="https://www.animoro.in/about">About</a>'), false);
  assert.equal(hasExternalArticleSourceLink('<a href="https://animoro.in/about">About</a>'), false);
  assert.equal(hasExternalArticleSourceLink('<a href="https://www.animoro.in.evil.test/news">External</a>'), true);
});

test('requires source links when news is first scheduled or published, not on legacy edits', () => {
  assert.equal(requiresExternalArticleSource({ categories: ['Anime News'], status: 'published' }), true);
  assert.equal(requiresExternalArticleSource({ categories: ['Anime News'], status: 'scheduled' }), true);
  assert.equal(requiresExternalArticleSource({
    categories: ['Anime News'],
    status: 'published',
    originalPostStatus: 'published',
    originalPostCategories: ['Anime News'],
  }), false);
  assert.equal(requiresExternalArticleSource({
    categories: ['Anime News'],
    status: 'published',
    originalPostStatus: 'published',
    originalPostCategories: ['Reviews'],
  }), true);
  assert.equal(requiresExternalArticleSource({ categories: ['Reviews'], status: 'published' }), false);
});

test('accepts non-negative whole slider orders only', () => {
  assert.equal(isValidFeaturedOrder('0'), true);
  assert.equal(isValidFeaturedOrder('12'), true);
  assert.equal(isValidFeaturedOrder('-1'), false);
  assert.equal(isValidFeaturedOrder('1.5'), false);
  assert.equal(isValidFeaturedOrder(''), false);
});

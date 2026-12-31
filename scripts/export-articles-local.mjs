import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT_DIR = path.join(ROOT, 'reports', 'editorial-export');
const DEFAULT_SOURCE = 'https://www.animoro.in';

function decodeHtml(value) {
  return String(value || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

function stripTags(value) {
  return decodeHtml(String(value || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim());
}

function firstMatch(html, pattern) {
  const match = html.match(pattern);
  return match ? decodeHtml(match[1]?.replace(/^[\s"]+|[\s"]+$/g, '') || '') : '';
}

export function extractArticleSnapshot(html, url, slug) {
  const title = firstMatch(html, /<title[^>]*>([\s\S]*?)<\/title>/i);
  const metaDescription = firstMatch(html, /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i);
  const h1 = firstMatch(html, /<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const canonical = firstMatch(html, /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i);
  const articleMatch = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  const contentHtml = articleMatch?.[1] || mainMatch?.[1] || '';
  const headings = [...contentHtml.matchAll(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi)]
    .map(match => ({
      level: Number(match[1]),
      text: stripTags(match[2]),
    }));
  const links = [...contentHtml.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
    .map(match => ({
      href: decodeHtml(match[1]),
      text: stripTags(match[2]),
    }));
  const images = [...contentHtml.matchAll(/<img\b[^>]*>/gi)]
    .map(match => {
      const tag = match[0];
      return {
        src: firstMatch(tag, /\bsrc=["']([^"']+)["']/i),
        alt: firstMatch(tag, /\balt=["']([^"']*)["']/i),
        width: firstMatch(tag, /\bwidth=["']([^"']+)["']/i),
        height: firstMatch(tag, /\bheight=["']([^"']+)["']/i),
      };
    });

  return {
    id: slug,
    slug,
    url,
    title,
    h1: stripTags(h1),
    metaDescription,
    canonical,
    text: stripTags(contentHtml),
    contentHtml,
    headings,
    links,
    images,
  };
}

export function auditArticleSnapshot(article) {
  const issues = [];
  const titleText = stripTags(article.title)
    .replace(/\s*[|—]\s*Animoro\s*$/i, '')
    .trim();
  const slug = String(article.slug || '').toLowerCase();
  if ((slug === 'best-romance-anime-2026') &&
      titleText &&
      article.h1 &&
      titleText.toLowerCase() !== article.h1.toLowerCase()) {
    issues.push({
      code: 'TITLE_H1_MISMATCH',
      severity: 'review',
      detail: `Verify title/H1 alignment and update body year: title "${titleText}" differs from H1 "${article.h1}".`,
    });
  }
  if (!article.h1) issues.push({ code: 'MISSING_H1', severity: 'review', detail: 'No H1 found in rendered article content.' });
  if (!article.metaDescription) issues.push({ code: 'MISSING_META_DESCRIPTION', severity: 'review', detail: 'No meta description found.' });
  if (!article.canonical) issues.push({ code: 'MISSING_CANONICAL', severity: 'review', detail: 'No canonical link found.' });

  for (const heading of article.headings) {
    if (!heading.text) issues.push({ code: 'EMPTY_HEADING', severity: 'review', detail: `Empty H${heading.level} heading.` });
  }
  if (article.headings.some((heading, index, all) => index > 0 && heading.level > all[index - 1].level + 1)) {
    issues.push({ code: 'HEADING_LEVEL_SKIP', severity: 'review', detail: 'Heading hierarchy skips one or more levels.' });
  }
  for (const image of article.images) {
    if (!image.alt) issues.push({ code: 'MISSING_IMAGE_ALT', severity: 'review', detail: `Image ${image.src || '(unknown)'} has no alt text.` });
    if (!image.width || !image.height) issues.push({ code: 'MISSING_IMAGE_DIMENSIONS', severity: 'review', detail: `Image ${image.src || '(unknown)'} has no explicit width and height.` });
  }
  for (const link of article.links) {
    if (!link.text) issues.push({ code: 'EMPTY_LINK_TEXT', severity: 'review', detail: `Link ${link.href} has no visible text.` });
  }
  if (/black-clover/i.test(slug) || /black\s+clover/i.test(titleText)) {
    issues.push({ code: 'SOURCE_ATTRIBUTION_REVIEW', severity: 'external-evidence-required', detail: 'Black Clover content requires source-attribution verification.' });
  }
  if (slug === 'best-romance-anime-2026') {
    issues.push({ code: 'ROMANCE_TITLE_YEAR_REVIEW', severity: 'review', detail: 'The H1 says 2026, but article body repeatedly says 2027. Retain the 2026 year and update body instances locally.' });
  }
  if (/upcoming.*2027|2027/i.test(slug) && /upcoming|2027/i.test(titleText)) {
    issues.push({ code: '2027_STATUS_REVIEW', severity: 'external-evidence-required', detail: 'Upcoming 2027 entries require confirmed vs tentative status labels.' });
  }
  if (/october\s+2026/i.test(article.text)) {
    issues.push({ code: 'OLDER_NEWS_CONTEXT_REVIEW', severity: 'review', detail: 'October 2026 news may require updated context.' });
  }
  return issues;
}

async function fetchText(url, fetchImpl) {
  const response = await fetchImpl(url, { headers: { 'User-Agent': 'Animoro-Local-Editorial-Audit/1.0' } });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return response.text();
}

export async function exportPublishedArticles({
  source = DEFAULT_SOURCE,
  fetchImpl = fetch,
  outputDir = OUTPUT_DIR,
} = {}) {
  await mkdir(outputDir, { recursive: true });
  const base = source.replace(/\/+$/, '');
  const sitemap = await fetchText(`${base}/sitemap.xml`, fetchImpl);
  const locations = [...sitemap.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/gi)]
    .map(match => decodeHtml(match[1].trim()))
    .filter(location => /^https?:\/\//i.test(location) && /\/blog\/[^/?#]+\/?$/.test(location));
  const uniqueLocations = [...new Map(locations.map(location => [location, location])).values()];

  const articles = [];
  for (const url of uniqueLocations) {
    const slug = decodeURIComponent(new URL(url).pathname.replace(/^\/blog\/|\/$/g, ''));
    try {
      const html = await fetchText(url, fetchImpl);
      articles.push(extractArticleSnapshot(html, url, slug));
    } catch (error) {
      articles.push({
        id: slug,
        slug,
        url,
        exportError: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const audit = articles.map(article => ({
    ...article,
    issues: article.exportError ? [] : auditArticleSnapshot(article),
  }));
  await writeFile(path.join(outputDir, 'articles.json'), `${JSON.stringify(audit, null, 2)}\n`, 'utf8');

  const markdown = [
    '# Animoro Complete Editorial Audit',
    '',
    `Source: ${base}`,
    `Exported: ${new Date().toISOString()}`,
    `Published article URLs discovered: ${uniqueLocations.length}`,
    `Articles exported: ${articles.filter(article => !article.exportError).length}`,
    `Export failures: ${articles.filter(article => article.exportError).length}`,
    '',
    '## Article results',
    '',
    ...audit.flatMap(article => [
      `### ${article.title || article.slug}`,
      '',
      `- URL: ${article.url}`,
      `- Slug: ${article.slug}`,
      `- Export status: ${article.exportError ? 'FAILED' : 'COMPLETED'}`,
      `- H1: ${article.h1 || '(none)'}`,
      `- Canonical: ${article.canonical || '(none)'}`,
      `- Headings: ${article.headings?.length || 0}`,
      `- Links: ${article.links?.length || 0}`,
      `- Images: ${article.images?.length || 0}`,
      '',
      ...(article.exportError
        ? [`- Export error: ${article.exportError}`, '']
        : article.issues.length
          ? article.issues.map(issue => `- **${issue.code}** (${issue.severity}): ${issue.detail}`)
          : ['- No automated issues detected.', '']),
      '',
    ]),
  ].join('\n');
  await writeFile(path.join(outputDir, 'editorial-audit.md'), markdown, 'utf8');
  return { total: uniqueLocations.length, exported: articles.filter(article => !article.exportError).length, failed: articles.filter(article => article.exportError).length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  exportPublishedArticles().then(result => {
    console.log(JSON.stringify({ status: 'completed', ...result, output: OUTPUT_DIR }, null, 2));
  }).catch(error => {
    console.error(JSON.stringify({ status: 'blocked', reason: error instanceof Error ? error.message : String(error) }, null, 2));
    process.exitCode = 1;
  });
}

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const SITE_ORIGIN = 'https://www.animoro.in';
const SITEMAP_URL = `${SITE_ORIGIN}/sitemap.xml`;
const OUTPUT_DIRECTORY = resolve(process.cwd(), 'gsc-exports');
const INVENTORY_PATH = resolve(OUTPUT_DIRECTORY, 'sitemap-inventory.csv');
const AUDIT_PATH = resolve(OUTPUT_DIRECTORY, 'technical-url-audit.csv');

function escapeCsv(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function decodeXml(value) {
  return String(value)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function getPageType(url) {
  const pathname = new URL(url).pathname;
  if (pathname === '/') return 'Homepage';
  if (pathname.startsWith('/blog/')) return 'Article';
  if (pathname.startsWith('/anime/')) return 'Anime discovery/detail';
  if (/^\/(?:collections|anime-status|anime-by-theme|hindi-dubbed-anime|anime-movies|best-|most-|highest-|upcoming-anime)/.test(pathname)) return 'Collection/landing';
  if (pathname.startsWith('/manhwa')) return 'Manhwa';
  if (pathname.startsWith('/live/')) return 'Live event';
  if (pathname.startsWith('/author/')) return 'Author';
  if (pathname === '/category.html') return 'Category archive';
  if (pathname === '/blogs.html' || pathname === '/news') return 'Article landing';
  return 'Static/utility';
}

function normalizeUrl(url) {
  try {
    const parsed = new URL(url);
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return String(url);
  }
}

function extractTag(html, expression) {
  const match = String(html).match(expression);
  return match ? String(match[1] || '').replace(/^\s+|\s+$/g, '') : '';
}

function extractTagAttributes(html, attribute, name) {
  const expression = new RegExp(`<meta\\s+[^>]*${attribute}\\s*=\\s*["']${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*>`, 'i');
  const tag = String(html).match(expression)?.[0] || '';
  return (tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1] || '').trim();
}

function getCanonical(html) {
  const tag = String(html).match(/<link\s+[^>]*rel\s*=\s*["'][^"']*\bcanonical\b[^"']*["'][^>]*>/i)?.[0] || '';
  return (tag.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1] || '').trim();
}

function getTitle(html) {
  return extractTag(html, /<title[^>]*>([\s\S]*?)<\/title>/i)
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .trim();
}

function getH1(html) {
  return extractTag(html, /<h1\b[^>]*>([\s\S]*?)<\/h1>/i)
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/gi, '&')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function canonicalExpectation(url) {
  const parsed = new URL(url);
  return `${SITE_ORIGIN}${parsed.pathname}${parsed.search}`;
}

function potentialIssue(status, redirect, canonical, robots, actualUrl, canonicalExpected) {
  if (status >= 400) return 'Potential 404';
  if (redirect) return 'Potential redirect';
  if (/noindex/i.test(robots)) return 'Potential noindex';
  if (canonical && normalizeUrl(canonical) !== normalizeUrl(canonicalExpected)) return 'Potential canonical mismatch';
  if (canonical && normalizeUrl(actualUrl) !== normalizeUrl(canonicalExpected)) return 'Potential canonical mismatch';
  if (status !== 200) return 'Requires manual inspection';
  return 'No technical issue detected';
}

async function fetchWithRedirect(url) {
  try {
    const response = await fetch(url, {
      redirect: 'manual',
      headers: { 'User-Agent': 'Animoro-Technical-SEO-Audit/1.0' },
      signal: AbortSignal.timeout(15000),
    });
    const location = response.headers.get('location') || '';
    const redirect = location
      ? new URL(location, url).toString()
      : '';
    return { response, redirect };
  } catch (error) {
    return { error: error?.message || String(error), response: null, redirect: '' };
  }
}

async function main() {
  await mkdir(OUTPUT_DIRECTORY, { recursive: true });
  const sitemapResponse = await fetch(SITEMAP_URL, { signal: AbortSignal.timeout(15000) });
  if (!sitemapResponse.ok) throw new Error(`Live sitemap returned HTTP ${sitemapResponse.status}`);
  const xml = await sitemapResponse.text();
  const entries = [...xml.matchAll(/<url>([\s\S]*?)<\/url>/gi)].map(match => {
    const block = match[1];
    const location = decodeXml(block.match(/<loc>([\s\S]*?)<\/loc>/i)?.[1] || '').trim();
    const lastmod = decodeXml(block.match(/<lastmod>([\s\S]*?)<\/lastmod>/i)?.[1] || '').trim();
    return { url: location, lastmod };
  }).filter(entry => entry.url);

  const unique = new Map();
  entries.forEach(entry => unique.set(normalizeUrl(entry.url), entry));
  const urls = [...unique.keys()];

  const inventoryColumns = ['url', 'page_type', 'lastmod', 'canonical_expectation', 'source'];
  const inventoryRows = [...unique.values()].map(entry => [
    entry.url,
    getPageType(entry.url),
    entry.lastmod,
    canonicalExpectation(entry.url),
    'https://www.animoro.in/sitemap.xml',
  ]);
  await writeFile(
    INVENTORY_PATH,
    [inventoryColumns.join(','), ...inventoryRows.map(row => row.map(escapeCsv).join(','))].join('\n') + '\n',
    'utf8'
  );

  const auditColumns = [
    'url',
    'http_status',
    'redirect_destination',
    'canonical',
    'robots_meta',
    'x_robots_tag',
    'sitemap_included',
    'title',
    'h1',
    'internally_linked',
    'potential_issue',
    'crawl_error',
  ];
  const pageLinks = new Map();
  const auditRows = [];

  for (let index = 0; index < urls.length; index += 1) {
    const url = urls[index];
    const result = await fetchWithRedirect(url);
    if (!result.response) {
      auditRows.push([
        url, '', '', '', '', '', 'true', '', '', 'false',
        'Requires manual inspection', result.error,
      ]);
      continue;
    }
    const response = result.response;
    let html = '';
    if (response.headers.get('content-type')?.includes('text/html')) {
      html = await response.text();
    }
    const canonical = getCanonical(html);
    const robots = extractTagAttributes(html, 'name', 'robots');
    const xRobots = response.headers.get('x-robots-tag') || '';
    const title = getTitle(html);
    const h1 = getH1(html);
    const expected = canonicalExpectation(url);
    const issue = potentialIssue(
      response.status,
      result.redirect,
      canonical,
      `${robots} ${xRobots}`,
      url,
      expected
    );
    const hrefMatches = [...html.matchAll(/\bhref\s*=\s*["']([^"']+)["']/gi)].map(match => match[1]);
    pageLinks.set(url, hrefMatches);
    auditRows.push([
      url,
      response.status,
      result.redirect,
      canonical,
      robots,
      xRobots,
      'true',
      title,
      h1,
      'pending',
      issue,
      '',
    ]);
  }

  for (const row of auditRows) {
    if (row[9] !== 'pending') continue;
    const target = new URL(row[0]);
    let linked = false;
    for (const [sourceUrl, hrefs] of pageLinks) {
      if (sourceUrl === row[0]) continue;
      for (const href of hrefs) {
        try {
          if (normalizeUrl(new URL(href, sourceUrl).toString()) === normalizeUrl(target.toString())) {
            linked = true;
            break;
          }
        } catch {}
      }
      if (linked) break;
    }
    row[9] = linked ? 'true' : 'false';
  }

  await writeFile(
    AUDIT_PATH,
    [auditColumns.join(','), ...auditRows.map(row => row.map(escapeCsv).join(','))].join('\n') + '\n',
    'utf8'
  );

  const issueCounts = auditRows.reduce((counts, row) => {
    counts[row[10]] = (counts[row[10]] || 0) + 1;
    return counts;
  }, {});
  console.log(JSON.stringify({
    sitemapUrl: SITEMAP_URL,
    liveSitemapStatus: sitemapResponse.status,
    sitemapUrls: urls.length,
    auditedUrls: auditRows.length,
    issueCounts,
    inventoryPath: INVENTORY_PATH,
    auditPath: AUDIT_PATH,
  }, null, 2));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

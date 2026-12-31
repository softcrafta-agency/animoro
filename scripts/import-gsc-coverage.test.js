import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  classifyGscCoverageRows,
  GSC_ISSUE_CATEGORIES,
  normalizeIssueCategory,
  serializeGscCoverageRows,
} from './import-gsc-coverage.mjs';

const execFileAsync = promisify(execFile);
const scriptPath = fileURLToPath(new URL('./import-gsc-coverage.mjs', import.meta.url));

test('maps all reported Search Console coverage issue categories', () => {
  assert.equal(GSC_ISSUE_CATEGORIES.length, 8);
  assert.deepEqual(GSC_ISSUE_CATEGORIES.map(normalizeIssueCategory), [
    'excluded_by_noindex',
    'page_with_redirect',
    'crawled_currently_not_indexed',
    'duplicate_google_canonical',
    'not_found_404',
    'alternative_page_with_canonical',
    'soft_404',
    'discovered_currently_not_indexed',
  ]);
  assert.equal(normalizeIssueCategory('Excluded by ‘noindex’ tag'), 'excluded_by_noindex');
  assert.equal(normalizeIssueCategory('Unknown issue'), null);
});

test('coverage template is valid CSV with blank URLs ready for per-category entry', async () => {
  const template = await readFile(new URL('../GSC-COVERAGE-IMPORT-TEMPLATE.csv', import.meta.url), 'utf8');

  assert.throws(() => classifyGscCoverageRows(template), /no rows with a URL/);
});

test('classifies template rows without inventing URL actions and skips empty category placeholders', () => {
  const source = [
    'issue_category,url,export_date,last_crawled,google_selected_canonical,notes',
    'Excluded by noindex,https://www.animoro.in/account.html,2026-12-26,2026-12-20,,Private account route',
    'Page with redirect,https://www.animoro.in/about.html,2026-12-26,2026-12-20,https://www.animoro.in/about,',
    '"Crawled, currently not indexed",,,,,',
  ].join('\r\n');
  const rows = classifyGscCoverageRows(source);

  assert.equal(rows.length, 2);
  assert.equal(rows[0].issue_code, 'excluded_by_noindex');
  assert.equal(rows[0].classification_status, 'pending_url_review');
  assert.equal(rows[1].issue_code, 'page_with_redirect');
  assert.equal(rows[1].classification_status, 'pending_url_review');
  assert.equal(rows[1].google_selected_canonical, 'https://www.animoro.in/about');
  assert.equal(rows[0].redirect_target, '');
});

test('supports single-issue GSC exports, flags duplicates and preserves URL validation findings', () => {
  const source = [
    'Page,Last crawled,Validation status',
    'https://animoro.in/blog/example,2026-12-20,Started',
    'https://animoro.in/blog/example#section,2026-12-20,Started',
    'https://other.example/page,2026-12-19,',
    'not a URL,,',
  ].join('\n');
  const rows = classifyGscCoverageRows(source, { defaultIssue: 'Not found (404)' });

  assert.equal(rows[0].issue_code, 'not_found_404');
  assert.equal(rows[0].normalized_url, 'https://animoro.in/blog/example');
  assert.equal(rows[0].duplicate_url, 'true');
  assert.equal(rows[1].duplicate_url, 'true');
  assert.equal(rows[2].url_status, 'offsite_url');
  assert.equal(rows[2].classification_status, 'offsite_review');
  assert.equal(rows[3].url_status, 'invalid_url');
  assert.equal(rows[3].classification_status, 'invalid_url');
});

test('round-trips quoted commas and quotes in normalized CSV output', () => {
  const rows = classifyGscCoverageRows([
    'issue_category,url,notes',
    '"Soft 404",https://www.animoro.in/page,"Text with a comma, and ""quotes"""',
  ].join('\n'));
  const output = serializeGscCoverageRows(rows);

  assert.match(output, /"Text with a comma, and ""quotes"""/);
  assert.match(output, /soft_404/);
  assert.match(output, /pending_url_review/);
});

test('rejects malformed CSV structure and files with no URLs', () => {
  assert.throws(
    () => classifyGscCoverageRows('issue_category,url\n"unfinished,https://www.animoro.in/'),
    /unterminated quoted field/
  );
  assert.throws(
    () => classifyGscCoverageRows('issue_category,url\nSoft 404,'),
    /no rows with a URL/
  );
});

test('rejects aggregate GSC exports that contain issue counts but no URL column', () => {
  assert.throws(
    () => classifyGscCoverageRows('Reason,Source,Validation,Pages\nExcluded by noindex,Website,Failed,1524\n'),
    /aggregate summary|without affected URL/
  );
});

test('CLI writes a separate classified CSV and does not overwrite existing output', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'animoro-gsc-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const inputPath = join(directory, 'input.csv');
  const outputPath = join(directory, 'classified.csv');
  await writeFile(inputPath, 'Page,Last crawled\nhttps://www.animoro.in/about.html,2026-12-20\n');

  const result = await execFileAsync(process.execPath, [
    scriptPath,
    inputPath,
    '--issue',
    'Page with redirect',
    '--out',
    outputPath,
  ]);
  const output = await readFile(outputPath, 'utf8');
  assert.match(result.stdout, /Imported 1 URL rows/);
  assert.match(output, /page_with_redirect/);
  assert.match(output, /pending_url_review/);
  await assert.rejects(
    execFileAsync(process.execPath, [
      scriptPath,
      inputPath,
      '--issue',
      'Page with redirect',
      '--out',
      outputPath,
    ]),
    /EEXIST|already exists/i
  );
});

test('CLI imports multiple URL CSV files into one classified output and preserves duplicate detection', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'animoro-gsc-multiple-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const firstPath = join(directory, 'noindex.csv');
  const secondPath = join(directory, 'redirects.csv');
  const outputPath = join(directory, 'combined.classified.csv');
  await writeFile(firstPath, 'issue_category,url\nExcluded by noindex,https://www.animoro.in/account.html\n');
  await writeFile(secondPath, 'issue_category,url\nPage with redirect,https://www.animoro.in/about.html\n');

  const result = await execFileAsync(process.execPath, [
    scriptPath,
    firstPath,
    secondPath,
    '--out',
    outputPath,
  ]);
  const output = await readFile(outputPath, 'utf8');
  assert.match(result.stdout, /Imported 2 URL rows/);
  assert.match(output, /excluded_by_noindex/);
  assert.match(output, /page_with_redirect/);
});

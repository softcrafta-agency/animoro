import { open, readFile } from 'node:fs/promises';
import { basename, dirname, extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const GSC_ISSUE_CATEGORIES = [
  'Excluded by noindex',
  'Page with redirect',
  'Crawled, currently not indexed',
  'Duplicate, Google chose different canonical',
  'Not found (404)',
  'Alternative page with canonical',
  'Soft 404',
  'Discovered, currently not indexed',
];

export const OUTPUT_COLUMNS = [
  'source_row',
  'issue_category',
  'issue_code',
  'url',
  'normalized_url',
  'url_status',
  'duplicate_url',
  'classification_status',
  'export_date',
  'first_detected',
  'last_crawled',
  'validation_status',
  'google_selected_canonical',
  'user_declared_canonical',
  'redirect_target',
  'notes',
];

const SITE_HOSTS = new Set(['animoro.in', 'www.animoro.in']);
const URL_HEADERS = new Set(['url', 'page', 'affectedurl', 'landingpage', 'address']);
const ISSUE_HEADERS = new Set([
  'issuecategory',
  'issue',
  'reason',
  'pageindexing',
  'indexingstate',
  'reportedissue',
]);
const HEADER_ALIASES = {
  export_date: ['exportdate', 'dateexported'],
  first_detected: ['firstdetected', 'detected'],
  last_crawled: ['lastcrawled', 'lastcrawl'],
  validation_status: ['validationstatus', 'validation'],
  google_selected_canonical: ['googleselectedcanonical', 'googlecanonical'],
  user_declared_canonical: ['userdeclaredcanonical', 'declaredcanonical'],
  redirect_target: ['redirecttarget', 'destination'],
  notes: ['notes', 'comment', 'comments'],
};

function normalizeHeader(value) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function parseCsvRecords(source) {
  const text = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (inQuotes) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        inQuotes = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field.length === 0) {
      inQuotes = true;
    } else if (character === ',') {
      row.push(field);
      field = '';
    } else if (character === '\n' || character === '\r') {
      row.push(field);
      if (row.some(value => value.length > 0)) rows.push(row);
      row = [];
      field = '';
      if (character === '\r' && text[index + 1] === '\n') index += 1;
    } else {
      field += character;
    }
  }

  if (inQuotes) throw new Error('CSV contains an unterminated quoted field.');
  row.push(field);
  if (row.some(value => value.length > 0)) rows.push(row);
  if (!rows.length) throw new Error('CSV is empty.');

  const headers = rows.shift().map(value => value.trim());
  if (headers.length < 2 || headers.some(header => !header)) {
    throw new Error('CSV must have a non-empty header row with at least two columns.');
  }
  const normalizedHeaders = headers.map(normalizeHeader);
  if (new Set(normalizedHeaders).size !== normalizedHeaders.length) {
    throw new Error('CSV contains duplicate column headers after normalization.');
  }

  return rows.map((values, index) => {
    if (values.length > headers.length) {
      throw new Error(`CSV row ${index + 2} has more values than the header row.`);
    }
    return {
      sourceRow: index + 2,
      headers,
      values: [...values, ...Array(headers.length - values.length).fill('')],
    };
  });
}

function getColumn(record, acceptedHeaders) {
  const index = record.headers.findIndex(header => acceptedHeaders.has(normalizeHeader(header)));
  return index < 0 ? '' : record.values[index].trim();
}

function getMetadataColumn(record, outputColumn) {
  const acceptedHeaders = new Set(HEADER_ALIASES[outputColumn]);
  return getColumn(record, acceptedHeaders);
}

function categoryKey(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

const ISSUE_CODES = new Map([
  ['excludedbynoindex', 'excluded_by_noindex'],
  ['excludedbynoindextag', 'excluded_by_noindex'],
  ['pagewithredirect', 'page_with_redirect'],
  ['crawledcurrentlynotindexed', 'crawled_currently_not_indexed'],
  ['duplicategooglechosedifferentcanonical', 'duplicate_google_canonical'],
  ['duplicategooglechosedifferentcanonicalthanuser', 'duplicate_google_canonical'],
  ['notfound404', 'not_found_404'],
  ['alternatepagewithcanonical', 'alternative_page_with_canonical'],
  ['alternatepagewithpropercanonicaltag', 'alternative_page_with_canonical'],
  ['alternativepagewithcanonical', 'alternative_page_with_canonical'],
  ['alternativepagewithpropercanonicaltag', 'alternative_page_with_canonical'],
  ['soft404', 'soft_404'],
  ['discoveredcurrentlynotindexed', 'discovered_currently_not_indexed'],
]);

export function normalizeIssueCategory(value) {
  return ISSUE_CODES.get(categoryKey(value)) || null;
}

function validateUrl(value) {
  if (!value) return { normalizedUrl: '', urlStatus: 'missing_url' };
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { normalizedUrl: '', urlStatus: 'invalid_scheme' };
    }
    parsed.hash = '';
    const normalizedUrl = parsed.toString();
    return {
      normalizedUrl,
      urlStatus: SITE_HOSTS.has(parsed.hostname.toLowerCase()) ? 'animoro_url' : 'offsite_url',
    };
  } catch (error) {
    if (error instanceof TypeError) return { normalizedUrl: '', urlStatus: 'invalid_url' };
    throw error;
  }
}

export function classifyGscCoverageRows(source, { defaultIssue = '' } = {}) {
  const parsedRows = parseCsvRecords(source);
  const hasUrlHeader = parsedRows.length > 0
    ? parsedRows[0].headers.some(header => URL_HEADERS.has(normalizeHeader(header)))
    : false;
  if (!hasUrlHeader) {
    throw new Error('CSV is an aggregate summary or coverage report without affected URL/Page rows. It cannot be used for URL-level classification.');
  }
  const classified = parsedRows.flatMap(record => {
    const url = getColumn(record, URL_HEADERS);
    if (!url) return [];
    const issue = getColumn(record, ISSUE_HEADERS) || defaultIssue.trim();
    const issueCode = normalizeIssueCategory(issue);
    const { normalizedUrl, urlStatus } = validateUrl(url);
    return [{
      source_row: String(record.sourceRow),
      issue_category: issue,
      issue_code: issueCode || '',
      url,
      normalized_url: normalizedUrl,
      url_status: urlStatus,
      duplicate_url: 'false',
      classification_status: urlStatus === 'animoro_url'
        ? issueCode ? 'pending_url_review' : 'needs_issue_mapping'
        : urlStatus === 'offsite_url' ? 'offsite_review' : 'invalid_url',
      export_date: getMetadataColumn(record, 'export_date'),
      first_detected: getMetadataColumn(record, 'first_detected'),
      last_crawled: getMetadataColumn(record, 'last_crawled'),
      validation_status: getMetadataColumn(record, 'validation_status'),
      google_selected_canonical: getMetadataColumn(record, 'google_selected_canonical'),
      user_declared_canonical: getMetadataColumn(record, 'user_declared_canonical'),
      redirect_target: getMetadataColumn(record, 'redirect_target'),
      notes: getMetadataColumn(record, 'notes'),
    }];
  });

  if (!classified.length) throw new Error('CSV contains no rows with a URL value.');
  const occurrences = new Map();
  for (const row of classified) {
    if (!row.normalized_url) continue;
    occurrences.set(row.normalized_url, (occurrences.get(row.normalized_url) || 0) + 1);
  }
  for (const row of classified) {
    if (row.normalized_url && occurrences.get(row.normalized_url) > 1) {
      row.duplicate_url = 'true';
    }
  }
  return classified;
}

function escapeCsv(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function serializeGscCoverageRows(rows) {
  return [
    OUTPUT_COLUMNS.join(','),
    ...rows.map(row => OUTPUT_COLUMNS.map(column => escapeCsv(row[column])).join(',')),
  ].join('\r\n') + '\r\n';
}

function printUsage() {
  console.log([
    'Usage: node scripts/import-gsc-coverage.mjs <input.csv> [<input-2.csv> ...] [--issue "<GSC issue>"] [--out <output.csv>]',
    '',
    'Input CSV must include a URL, Page, Affected URL, or Landing page column.',
    `Supported issue categories: ${GSC_ISSUE_CATEGORIES.join('; ')}`,
    'If the input has no issue column, pass --issue when importing a single-issue export.',
    'The output is a URL/category import only; URL-level recommendations remain pending review.',
  ].join('\n'));
}

function parseArguments(args) {
  const inputPaths = [];
  let output = '';
  let defaultIssue = '';
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === '--help' || argument === '-h') return { help: true };
    if (argument === '--issue' || argument === '--out') {
      const value = args[index + 1];
      if (!value || value.startsWith('--')) throw new Error(`${argument} requires a value.`);
      if (argument === '--issue') defaultIssue = value;
      else output = value;
      index += 1;
    } else if (argument.startsWith('--')) {
      throw new Error(`Unknown option: ${argument}`);
    } else {
      inputPaths.push(argument);
    }
  }
  if (!inputPaths.length) throw new Error('At least one input CSV path is required.');
  return { inputPaths, output, defaultIssue, help: false };
}

async function run(args) {
  const options = parseArguments(args);
  if (options.help) {
    printUsage();
    return;
  }
  const inputPaths = options.inputPaths.map(input => resolve(input));
  const outputPath = resolve(options.output || (
    inputPaths.length === 1
      ? (() => {
          const extension = extname(inputPaths[0]);
          return resolve(dirname(inputPaths[0]), `${basename(inputPaths[0], extension)}.classified.csv`);
        })()
      : resolve(process.cwd(), 'gsc-exports', 'combined-coverage.classified.csv')
  ));
  if (inputPaths.some(inputPath => inputPath === outputPath)) {
    throw new Error('Output path must differ from every input path.');
  }

  const rows = [];
  for (const inputPath of inputPaths) {
    const source = await readFile(inputPath, 'utf8');
    const imported = classifyGscCoverageRows(source, { defaultIssue: options.defaultIssue });
    rows.push(...imported);
  }
  const occurrences = new Map();
  for (const row of rows) {
    if (!row.normalized_url) continue;
    occurrences.set(row.normalized_url, (occurrences.get(row.normalized_url) || 0) + 1);
  }
  for (const row of rows) {
    if (row.normalized_url && occurrences.get(row.normalized_url) > 1) {
      row.duplicate_url = 'true';
    }
  }
  const file = await open(outputPath, 'wx');
  try {
    await file.writeFile(serializeGscCoverageRows(rows), 'utf8');
  } finally {
    await file.close();
  }

  const totals = rows.reduce((result, row) => {
    result[row.classification_status] = (result[row.classification_status] || 0) + 1;
    return result;
  }, {});
  console.log(`Imported ${rows.length} URL rows to ${outputPath}`);
  console.log(JSON.stringify(totals, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  run(process.argv.slice(2)).catch(error => {
    console.error(`GSC coverage import failed: ${error.message}`);
    process.exitCode = 1;
  });
}

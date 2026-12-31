import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUTPUT = path.join(ROOT, 'reports', 'image-rights-audit.json');

export function auditImageAssetRecords(records) {
  const items = Array.isArray(records) ? records : [];
  const byStatus = { UNVERIFIED: [], APPROVED: [], PROHIBITED: [], UNKNOWN: [] };
  for (const record of items) {
    const status = record.commercialUseStatus || 'UNKNOWN';
    const bucket = Object.hasOwn(byStatus, status) ? status : 'UNKNOWN';
    byStatus[bucket].push({
      id: record.id || '',
      url: record.url || '',
      fileName: record.fileName || '',
      sourceUrl: record.sourceUrl || '',
      rightsHolder: record.rightsHolder || '',
      licenseType: record.licenseType || '',
      commercialUseStatus: record.commercialUseStatus || 'UNKNOWN',
      rightsReviewStatus: record.rightsReviewStatus || 'UNKNOWN',
      issues: [
        ...(!record.sourceUrl ? ['MISSING_SOURCE_URL'] : []),
        ...(!record.rightsHolder ? ['MISSING_RIGHTS_HOLDER'] : []),
        ...(!record.licenseType ? ['MISSING_LICENSE_TYPE'] : []),
        ...(!record.permissionEvidence ? ['MISSING_PERMISSION_EVIDENCE'] : []),
      ],
    });
  }
  return {
    generatedAt: new Date().toISOString(),
    total: items.length,
    counts: Object.fromEntries(Object.entries(byStatus).map(([key, value]) => [key, value.length])),
    assets: byStatus,
  };
}

async function main() {
  const input = process.argv.find(argument => argument.startsWith('--input='))?.slice('--input='.length);
  if (!input) {
    const report = {
      generatedAt: new Date().toISOString(),
      total: null,
      status: 'NOT_VERIFIED',
      reason: 'A local imageAssets JSON export was not provided. Production image records were not queried or modified.',
      codeEvidence: [
        'New embedded/article/cover uploads default commercialUseStatus=UNVERIFIED.',
        'New embedded/article/cover uploads default rightsReviewStatus=FLAGGED_FOR_REVIEW.',
        'Existing imageAssets records cannot be enumerated without authenticated local read access.',
      ],
    };
    await mkdir(path.dirname(DEFAULT_OUTPUT), { recursive: true });
    await writeFile(DEFAULT_OUTPUT, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  const records = JSON.parse(await readFile(path.resolve(input), 'utf8'));
  const report = auditImageAssetRecords(records);
  await mkdir(path.dirname(DEFAULT_OUTPUT), { recursive: true });
  await writeFile(DEFAULT_OUTPUT, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({ status: 'completed', total: report.total, counts: report.counts, output: DEFAULT_OUTPUT }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(JSON.stringify({ status: 'blocked', reason: error instanceof Error ? error.message : String(error) }, null, 2));
    process.exitCode = 1;
  });
}

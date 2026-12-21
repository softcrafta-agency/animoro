import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { pathToFileURL } from 'node:url';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const SEED_PATH = fileURLToPath(new URL('../public/live-historical-events.json', import.meta.url));
const args = new Set(process.argv.slice(2));
const writeEnabled = args.has('--write');
const publishReviewed = args.has('--publish-reviewed');

export function validateHistoricalSeed(records) {
  const errors = [];
  const seenUrls = new Set();
  if (!Array.isArray(records) || records.length === 0) {
    return { valid: false, errors: ['Historical seed must be a non-empty array.'], records: [] };
  }
  for (const record of records) {
    const required = ['id', 'title', 'slug', 'category', 'classification', 'startAt', 'endAt', 'venue', 'location', 'organizer', 'sourceUrl', 'sourceName', 'verificationStatus'];
    for (const field of required) {
      if (!record[field]) errors.push(`${record.id || 'record'} missing ${field}`);
    }
    if (!['event_report', 'archive'].includes(record.classification)) {
      errors.push(`${record.id} has unsupported archive classification`);
    }
    if (!['verified', 'admin_verified'].includes(record.verificationStatus)) {
      errors.push(`${record.id} is not verification-reviewed`);
    }
    try {
      const url = new URL(record.sourceUrl);
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
      if (seenUrls.has(record.sourceUrl)) errors.push(`${record.id} duplicates source URL`);
      seenUrls.add(record.sourceUrl);
    } catch {
      errors.push(`${record.id} has an invalid official source URL`);
    }
    const start = new Date(record.startAt);
    const end = new Date(record.endAt);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
      errors.push(`${record.id} has invalid event dates`);
    } else if (end >= new Date()) {
      errors.push(`${record.id} is not historical`);
    }
    if (record.businessStartAt || record.businessEndAt) {
      const businessStart = record.businessStartAt ? new Date(record.businessStartAt) : null;
      const businessEnd = record.businessEndAt ? new Date(record.businessEndAt) : null;
      if (!businessStart || !businessEnd || Number.isNaN(businessStart.getTime()) ||
          Number.isNaN(businessEnd.getTime()) || businessEnd < businessStart) {
        errors.push(`${record.id} has invalid business-day dates`);
      }
    }
  }
  return { valid: errors.length === 0, errors, records };
}

async function main() {
  const seed = JSON.parse(await readFile(SEED_PATH, 'utf8'));
  const validation = validateHistoricalSeed(seed);
  if (!validation.valid) {
    throw new Error(`Historical seed validation failed: ${validation.errors.join(' | ')}`);
  }
  if (!writeEnabled) {
    console.log(JSON.stringify({ mode: 'dry-run', records: seed.length, recordsValidated: seed.length, writeEnabled: false }, null, 2));
    return;
  }

  if (!args.has('--emulator')) throw new Error('Writes require --emulator. Production Firestore is forbidden.');
  const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
  if (!emulatorHost) throw new Error('FIRESTORE_EMULATOR_HOST is required for emulator writes.');

  const app = getApps()[0] || initializeApp({ projectId: 'demo-animoro-live' });
  const firestore = getFirestore(app);
  const now = Timestamp.now();
  let skipped = 0;
  let created = 0;
  let published = 0;

  for (const record of seed) {
    const sourceMatches = await firestore.collection('live_events').where('sourceUrl', '==', record.sourceUrl).limit(1).get();
    if (!sourceMatches.empty) {
      skipped += 1;
      continue;
    }
    const canonicalId = record.id;
    const canonicalRef = firestore.collection('live_events').doc(canonicalId);
    const existing = await canonicalRef.get();
    if (existing.exists) {
      skipped += 1;
      continue;
    }
    const canonical = {
      ...record,
      startAt: Timestamp.fromDate(new Date(record.startAt)),
      endAt: Timestamp.fromDate(new Date(record.endAt)),
      ...(record.businessStartAt ? { businessStartAt: Timestamp.fromDate(new Date(record.businessStartAt)) } : {}),
      ...(record.businessEndAt ? { businessEndAt: Timestamp.fromDate(new Date(record.businessEndAt)) } : {}),
      sourcePublishedAt: record.sourcePublishedAt ? Timestamp.fromDate(new Date(record.sourcePublishedAt)) : null,
      sourcePublicationDate: record.sourcePublicationDate ? Timestamp.fromDate(new Date(record.sourcePublicationDate)) : null,
      dateDiscovered: now,
      dateAddedToAnimoro: record.dateAddedToAnimoro ? Timestamp.fromDate(new Date(record.dateAddedToAnimoro)) : now,
      classificationReason: 'Verified official historical event record.',
      dateStatus: 'verified',
      approvalStatus: 'approved',
      publicationStatus: publishReviewed ? 'published' : 'draft',
      visibility: publishReviewed ? 'public' : 'private',
      createdAt: now,
      updatedAt: now,
    };
    await canonicalRef.set(canonical);
    created += 1;
    if (publishReviewed) {
      const publicFields = ['title', 'slug', 'description', 'timezone', 'startAt', 'endAt', 'businessStartAt', 'businessEndAt', 'status', 'category', 'location', 'venue', 'organizer', 'officialWebsite', 'sourceName', 'sourceUrl', 'sourcePublishedAt', 'sourcePublicationDate', 'dateDiscovered', 'dateAddedToAnimoro', 'classification', 'classificationReason', 'dateStatus', 'verificationStatus'];
      const projection = { publicationStatus: 'published', visibility: 'public', createdAt: now, updatedAt: now };
      for (const field of publicFields) {
        if (canonical[field] !== undefined) projection[field] = canonical[field];
      }
      await firestore.collection('live_public_events').doc(canonicalId).set(projection);
      published += 1;
    }
  }
  console.log(JSON.stringify({ mode: 'emulator-write', records: seed.length, created, skipped, published, publishReviewed }, null, 2));
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

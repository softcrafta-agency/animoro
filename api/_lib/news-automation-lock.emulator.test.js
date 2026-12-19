import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import {
  releaseNewsAutomationLock,
  renewNewsAutomationLock,
  runNewsAutomationWithLock,
} from './news-automation-lock.js';

const PROJECT_ID = 'demo-animoro-lock-test';
const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST || '';
const emulatorRunRequested = process.env.RUN_NEWS_LOCK_EMULATOR_TESTS === '1';
const isLoopbackEmulator = /^(127\.0\.0\.1|localhost):8080$/.test(emulatorHost);
const emulatorConfigured = process.env.GCLOUD_PROJECT === PROJECT_ID && isLoopbackEmulator;

if (emulatorRunRequested && !emulatorConfigured) {
  throw new Error('Refusing to run lock integration tests without the expected local demo Firestore Emulator.');
}

let clientA;
let clientB;
let firestoreA;
let firestoreB;

function deferred() {
  let resolve;
  const promise = new Promise(resolvePromise => { resolve = resolvePromise; });
  return { promise, resolve };
}

function emulatorTest(name, run) {
  test(name, { skip: !emulatorRunRequested }, run);
}

before(async () => {
  if (!emulatorRunRequested) return;
  clientA = initializeApp({ projectId: PROJECT_ID }, `news-lock-client-a-${randomUUID()}`);
  clientB = initializeApp({ projectId: PROJECT_ID }, `news-lock-client-b-${randomUUID()}`);
  firestoreA = getFirestore(clientA);
  firestoreB = getFirestore(clientB);
});

beforeEach(async () => {
  if (!emulatorRunRequested) return;
  await firestoreA.collection('news_automation_locks').doc('global').delete();
});

after(async () => {
  if (clientB) await deleteApp(clientB);
  if (clientA) await deleteApp(clientA);
});

async function assertIdleLock(firestore, expectedStatus) {
  const snapshot = await firestore.collection('news_automation_locks').doc('global').get();
  assert.equal(snapshot.data().status, 'idle');
  assert.equal(snapshot.data().lastRunStatus, expectedStatus);
}

emulatorTest('independent Firestore clients allow only one simultaneous acquisition', async () => {
  const entered = deferred();
  const holdRunner = deferred();
  const execute = (firestore, runId) => runNewsAutomationWithLock({
    firestore,
    triggerType: 'cron',
    run: async () => {
      entered.resolve(runId);
      await holdRunner.promise;
      return { errors: [] };
    },
  });
  const first = execute(firestoreA, 'client-a');
  const second = execute(firestoreB, 'client-b');
  const winner = await entered.promise;
  const loser = await (winner === 'client-a' ? second : first);

  try {
    assert.equal(loser.acquired, false);
  } finally {
    holdRunner.resolve();
    await Promise.allSettled([first, second]);
  }
});

emulatorTest('cron and manual clients cannot both enter the protected runner', async () => {
  const entered = deferred();
  const holdRunner = deferred();
  let runnerEntries = 0;
  const execute = (firestore, triggerType) => runNewsAutomationWithLock({
    firestore,
    triggerType,
    run: async () => {
      runnerEntries += 1;
      entered.resolve(triggerType);
      await holdRunner.promise;
      return { errors: [] };
    },
  });
  const cron = execute(firestoreA, 'cron');
  const manual = execute(firestoreB, 'manual');
  const winner = await entered.promise;
  const loser = await (winner === 'cron' ? manual : cron);

  try {
    assert.equal(loser.acquired, false);
    assert.equal(runnerEntries, 1);
  } finally {
    holdRunner.resolve();
    await Promise.allSettled([cron, manual]);
  }
});

emulatorTest('expired lease replacement fences old renew, release, and protected writes', async () => {
  let now = new Date('2026-01-01T00:00:00.000Z');
  const oldRunnerStarted = deferred();
  const finishOldRunner = deferred();
  const replacementStarted = deferred();
  const finishReplacement = deferred();
  const staleRecord = firestoreA.collection('news_automation_lock_test_records').doc(randomUUID());
  let oldRun;
  let oldFencingToken;
  let staleWrite;
  const oldExecution = runNewsAutomationWithLock({
    firestore: firestoreA,
    triggerType: 'cron',
    leaseMs: 2000,
    renewalMs: 1000,
    now: () => now,
    run: async context => {
      oldRun = context.runId;
      oldFencingToken = context.fencingToken;
      staleWrite = () => context.writeWithRunLock(transaction =>
        transaction.create(staleRecord, { stale: true }));
      oldRunnerStarted.resolve();
      await finishOldRunner.promise;
      return { errors: [] };
    },
  });
  await oldRunnerStarted.promise;

  now = new Date(now.getTime() + 2001);
  let replacementRun;
  const replacementExecution = runNewsAutomationWithLock({
    firestore: firestoreB,
    triggerType: 'manual',
    leaseMs: 2000,
    renewalMs: 1000,
    now: () => now,
    run: async context => {
      replacementRun = context.runId;
      replacementStarted.resolve();
      await finishReplacement.promise;
      return { errors: [] };
    },
  });
  await replacementStarted.promise;

  try {
    const lock = (await firestoreA.collection('news_automation_locks').doc('global').get()).data();
    assert.equal(lock.runId, replacementRun);
    assert.equal(lock.fencingToken, oldFencingToken + 1);
    assert.equal(await renewNewsAutomationLock(firestoreA, {
      runId: oldRun,
      fencingToken: oldFencingToken,
      now,
      leaseMs: 2000,
    }), false);
    assert.equal(await releaseNewsAutomationLock(firestoreA, {
      runId: oldRun,
      fencingToken: oldFencingToken,
      runStatus: 'success',
    }), false);
    await assert.rejects(staleWrite(), { code: 'NEWS_AUTOMATION_LOCK_LOST' });
    assert.equal((await staleRecord.get()).exists, false);

    finishOldRunner.resolve();
    await assert.rejects(oldExecution, { code: 'NEWS_AUTOMATION_LOCK_LOST' });
    const stillOwned = (await firestoreB.collection('news_automation_locks').doc('global').get()).data();
    assert.equal(stillOwned.runId, replacementRun);
    assert.equal(stillOwned.status, 'running');
  } finally {
    finishOldRunner.resolve();
    finishReplacement.resolve();
    await Promise.allSettled([oldExecution, replacementExecution]);
    await staleRecord.delete();
  }

  await assertIdleLock(firestoreB, 'success');
});

emulatorTest('current owner can renew and commit through the fenced transaction', async () => {
  const record = firestoreA.collection('news_automation_lock_test_records').doc(randomUUID());
  const execution = await runNewsAutomationWithLock({
    firestore: firestoreA,
    triggerType: 'manual',
    leaseMs: 10_000,
    renewalMs: 5_000,
    run: async ({ runId, fencingToken, writeWithRunLock }) => {
      assert.equal(await renewNewsAutomationLock(firestoreA, {
        runId,
        fencingToken,
        now: new Date(),
        leaseMs: 10_000,
      }), true);
      await writeWithRunLock(transaction => transaction.create(record, { runId, fencingToken }));
      return { errors: [] };
    },
  });

  assert.equal(execution.acquired, true);
  assert.equal((await record.get()).data().fencingToken, 1);
  await assertIdleLock(firestoreA, 'success');
  await record.delete();
});

emulatorTest('successful and failed executions both release the real emulator lock', async () => {
  const success = await runNewsAutomationWithLock({
    firestore: firestoreA,
    triggerType: 'cron',
    run: async () => ({ errors: [] }),
  });
  assert.equal(success.runStatus, 'success');
  await assertIdleLock(firestoreA, 'success');

  await firestoreA.collection('news_automation_locks').doc('global').delete();
  await assert.rejects(runNewsAutomationWithLock({
    firestore: firestoreB,
    triggerType: 'manual',
    run: async () => { throw new Error('expected emulator test failure'); },
  }), /expected emulator test failure/);
  await assertIdleLock(firestoreB, 'failure');
});

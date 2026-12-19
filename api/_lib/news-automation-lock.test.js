import assert from 'node:assert/strict';
import test from 'node:test';
import {
  releaseNewsAutomationLock,
  renewNewsAutomationLock,
  runNewsAutomationWithLock,
} from './news-automation-lock.js';

class MemoryFirestore {
  constructor() {
    this.documents = new Map();
    this.transactionQueue = Promise.resolve();
  }

  collection(name) {
    let nextId = 0;
    return {
      doc: id => {
        const documentId = id || `generated-${++nextId}`;
        return {
          id: documentId,
          path: `${name}/${documentId}`,
          get: async () => this.snapshot(`${name}/${documentId}`),
          create: async data => {
            const path = `${name}/${documentId}`;
            if (this.documents.has(path)) throw new Error('Document already exists.');
            this.documents.set(path, { ...data });
          },
          set: async (data, options) => {
            const path = `${name}/${documentId}`;
            const previous = this.documents.get(path);
            this.documents.set(path, options?.merge ? { ...previous, ...data } : { ...data });
          },
        };
      },
    };
  }

  snapshot(path) {
    const data = this.documents.get(path);
    return {
      exists: Boolean(data),
      data: () => data && { ...data },
    };
  }

  runTransaction(callback) {
    const result = this.transactionQueue.then(async () => {
      const writes = [];
      const transaction = {
        get: async reference => this.snapshot(reference.path),
        set: (reference, data, options) => writes.push({ path: reference.path, data, merge: options?.merge }),
        create: (reference, data) => writes.push({ path: reference.path, data, create: true }),
      };
      const value = await callback(transaction);
      for (const write of writes) {
        const previous = this.documents.get(write.path);
        if (write.create && previous) throw new Error('Document already exists.');
        this.documents.set(write.path, write.merge ? { ...previous, ...write.data } : { ...write.data });
      }
      return value;
    });
    this.transactionQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  getLock() {
    return this.documents.get('news_automation_locks/global');
  }
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function execute(firestore, triggerType, run, options = {}) {
  return runNewsAutomationWithLock({
    firestore,
    triggerType,
    run,
    leaseMs: 1000,
    renewalMs: 100,
    ...options,
  });
}

test('first execution atomically acquires and releases the lock with a unique run id', async () => {
  const firestore = new MemoryFirestore();
  let receivedRunId;
  const execution = await execute(firestore, 'cron', async ({ runId, jobId }) => {
    receivedRunId = runId;
    assert.equal(jobId, runId);
    return { errors: [] };
  }, { createRunId: () => 'run-1' });

  assert.equal(execution.acquired, true);
  assert.equal(execution.runId, 'run-1');
  assert.equal(receivedRunId, 'run-1');
  assert.equal(firestore.getLock().fencingToken, 1);
  assert.equal(firestore.getLock().status, 'idle');
  assert.equal(firestore.getLock().runId, null);
  assert.equal(firestore.getLock().lastRunStatus, 'success');
});

test('simultaneous cron and manual executions contend for the same lock', async () => {
  for (const [firstTrigger, secondTrigger] of [['cron', 'manual'], ['manual', 'cron']]) {
    const firestore = new MemoryFirestore();
    const running = deferred();
    const started = deferred();
    const first = execute(firestore, firstTrigger, async () => {
      started.resolve();
      await running.promise;
      return { errors: [] };
    }, { createRunId: () => `${firstTrigger}-run` });
    await started.promise;

    let secondRunnerCalled = false;
    const second = await execute(firestore, secondTrigger, async () => {
      secondRunnerCalled = true;
      return { errors: [] };
    }, { createRunId: () => `${secondTrigger}-run` });
    assert.equal(second.acquired, false);
    assert.equal(secondRunnerCalled, false);
    running.resolve();
    await first;
  }
});

test('simultaneous lock acquisitions grant ownership to only one runner', async () => {
  const firestore = new MemoryFirestore();
  const winnerStarted = deferred();
  const keepWinnerRunning = deferred();
  let winner;
  const startRun = name => execute(firestore, name === 'cron' ? 'cron' : 'manual', async () => {
    winner = name;
    winnerStarted.resolve();
    await keepWinnerRunning.promise;
    return { errors: [] };
  }, { createRunId: () => `${name}-run` });
  const cron = startRun('cron');
  const manual = startRun('manual');
  await winnerStarted.promise;

  const loser = winner === 'cron' ? await manual : await cron;
  assert.equal(loser.acquired, false);
  assert.equal(firestore.getLock().runId, `${winner}-run`);
  keepWinnerRunning.resolve();
  await Promise.all([cron, manual]);
});

test('an active lease cannot be stolen', async () => {
  const firestore = new MemoryFirestore();
  const running = deferred();
  const started = deferred();
  const first = execute(firestore, 'cron', async () => {
    started.resolve();
    await running.promise;
  });
  await started.promise;

  const second = await execute(firestore, 'manual', async () => assert.fail('runner must not execute'));
  assert.equal(second.acquired, false);
  running.resolve();
  await first;
});

test('an expired lease can be recovered and the old run cannot release its replacement', async () => {
  const firestore = new MemoryFirestore();
  let time = new Date('2025-01-01T00:00:00.000Z');
  const original = deferred();
  const replacement = deferred();
  const originalStarted = deferred();
  const replacementStarted = deferred();
  let staleWriter;
  const originalRun = execute(firestore, 'cron', async ({ writeWithRunLock }) => {
    staleWriter = async () => writeWithRunLock(transaction =>
      transaction.create(firestore.collection('news_articles').doc('stale-write'), { title: 'stale' }));
    originalStarted.resolve();
    await original.promise;
    await staleWriter();
  }, { now: () => time, createRunId: () => 'old-run' });
  await originalStarted.promise;

  time = new Date(time.getTime() + 1001);
  const replacementRun = execute(firestore, 'manual', async () => {
    replacementStarted.resolve();
    await replacement.promise;
  }, { now: () => time, createRunId: () => 'new-run' });
  await replacementStarted.promise;
  assert.equal(firestore.getLock().runId, 'new-run');
  assert.equal(firestore.getLock().fencingToken, 2);
  assert.equal(firestore.getLock().lastRunStatus, 'lease_expired');
  assert.equal(await renewNewsAutomationLock(firestore, {
    runId: 'old-run',
    fencingToken: 1,
    now: time,
    leaseMs: 1000,
  }), false);
  assert.equal(await releaseNewsAutomationLock(firestore, {
    runId: 'old-run',
    fencingToken: 1,
    runStatus: 'success',
  }), false);

  original.resolve();
  await assert.rejects(originalRun, { code: 'NEWS_AUTOMATION_LOCK_LOST' });
  assert.equal(firestore.documents.has('news_articles/stale-write'), false);
  assert.equal(firestore.getLock().status, 'running');
  assert.equal(firestore.getLock().runId, 'new-run');

  replacement.resolve();
  await replacementRun;
  assert.equal(firestore.getLock().status, 'idle');
  assert.equal(firestore.getLock().lastRunStatus, 'success');
});

test('a failed execution records failure and releases the lock', async () => {
  const firestore = new MemoryFirestore();
  await assert.rejects(
    execute(firestore, 'manual', async () => { throw new Error('test failure'); }),
    /test failure/,
  );
  assert.equal(firestore.getLock().status, 'idle');
  assert.equal(firestore.getLock().lastRunStatus, 'failure');
  assert.ok(firestore.getLock().lastCompletedAt);
});

test('a run with item errors is recorded as a partial failure', async () => {
  const firestore = new MemoryFirestore();
  await execute(firestore, 'cron', async () => ({ errors: [{ error: 'source unavailable' }] }));
  assert.equal(firestore.getLock().status, 'idle');
  assert.equal(firestore.getLock().lastRunStatus, 'partial_failure');
});

test('a periodic renewal keeps a long-running execution protected past its first lease', async () => {
  const firestore = new MemoryFirestore();
  let time = new Date('2025-01-01T00:00:00.000Z');
  const running = deferred();
  const started = deferred();
  const first = runNewsAutomationWithLock({
    firestore,
    triggerType: 'cron',
    run: async () => {
      started.resolve();
      await running.promise;
    },
    leaseMs: 100,
    renewalMs: 10,
    now: () => time,
    createRunId: () => 'renewed-run',
  });
  await started.promise;
  await new Promise(resolve => setTimeout(resolve, 20));
  time = new Date(time.getTime() + 50);
  await new Promise(resolve => setTimeout(resolve, 20));
  time = new Date(time.getTime() + 60);
  const competingRun = await runNewsAutomationWithLock({
    firestore,
    triggerType: 'manual',
    run: async () => assert.fail('runner must not execute while the renewed lease is active'),
    leaseMs: 100,
    renewalMs: 10,
    now: () => time,
    createRunId: () => 'competing-run',
  });
  assert.equal(competingRun.acquired, false);
  running.resolve();
  await first;
});

test('invalid trigger types are rejected before creating a lock', async () => {
  const firestore = new MemoryFirestore();
  await assert.rejects(execute(firestore, 'unknown', async () => {}), /trigger type/);
  assert.equal(firestore.getLock(), undefined);
});

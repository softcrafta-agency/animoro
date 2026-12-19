import { randomUUID } from 'node:crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';

const LOCK_COLLECTION = 'news_automation_locks';
const LOCK_DOCUMENT = 'global';
const DEFAULT_LEASE_MS = 5 * 60 * 1000;
const DEFAULT_RENEWAL_MS = 60 * 1000;

function timestampMillis(value) {
  if (value && typeof value.toMillis === 'function') return value.toMillis();
  if (value instanceof Date) return value.getTime();
  return Number.NaN;
}

function lockError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

async function acquireLock(firestore, {
  triggerType,
  runId,
  now,
  leaseMs,
}) {
  const reference = firestore.collection(LOCK_COLLECTION).doc(LOCK_DOCUMENT);
  return firestore.runTransaction(async transaction => {
    const snapshot = await transaction.get(reference);
    const current = snapshot.exists ? snapshot.data() || {} : {};
    const leaseExpiresAt = timestampMillis(current.leaseExpiresAt);
    if (current.status === 'running' && leaseExpiresAt > now.getTime()) {
      return { acquired: false };
    }
    if (current.fencingToken !== undefined &&
        (!Number.isSafeInteger(current.fencingToken) || current.fencingToken < 0)) {
      throw lockError('NEWS_AUTOMATION_FENCE_INVALID', 'News Automation fencing token is invalid.');
    }
    const previousFencingToken = current.fencingToken ?? 0;
    if (previousFencingToken === Number.MAX_SAFE_INTEGER) {
      throw lockError('NEWS_AUTOMATION_FENCE_EXHAUSTED', 'News Automation fencing token could not be advanced.');
    }
    const fencingToken = previousFencingToken + 1;

    transaction.set(reference, {
      status: 'running',
      runId,
      fencingToken,
      startedAt: Timestamp.fromDate(now),
      leaseExpiresAt: Timestamp.fromDate(new Date(now.getTime() + leaseMs)),
      triggerType,
      lastCompletedAt: current.lastCompletedAt || null,
      lastRunStatus: current.status === 'running'
        ? 'lease_expired'
        : current.lastRunStatus || null,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { acquired: true, fencingToken };
  });
}

export async function renewNewsAutomationLock(firestore, {
  runId,
  fencingToken,
  now,
  leaseMs,
}) {
  const reference = firestore.collection(LOCK_COLLECTION).doc(LOCK_DOCUMENT);
  return firestore.runTransaction(async transaction => {
    const snapshot = await transaction.get(reference);
    const current = snapshot.exists ? snapshot.data() || {} : {};
    if (current.status !== 'running' || current.runId !== runId ||
        current.fencingToken !== fencingToken ||
        timestampMillis(current.leaseExpiresAt) <= now.getTime()) {
      return false;
    }
    transaction.set(reference, {
      leaseExpiresAt: Timestamp.fromDate(new Date(now.getTime() + leaseMs)),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    return true;
  });
}

export async function releaseNewsAutomationLock(firestore, {
  runId,
  fencingToken,
  runStatus,
}) {
  const reference = firestore.collection(LOCK_COLLECTION).doc(LOCK_DOCUMENT);
  return firestore.runTransaction(async transaction => {
    const snapshot = await transaction.get(reference);
    const current = snapshot.exists ? snapshot.data() || {} : {};
    if (current.status !== 'running' || current.runId !== runId ||
        current.fencingToken !== fencingToken) return false;
    transaction.set(reference, {
      status: 'idle',
      runId: null,
      leaseExpiresAt: null,
      lastCompletedAt: FieldValue.serverTimestamp(),
      lastRunStatus: runStatus,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    return true;
  });
}

export async function runNewsAutomationWithLock({
  firestore,
  triggerType,
  run,
  jobId,
  leaseMs = DEFAULT_LEASE_MS,
  renewalMs = DEFAULT_RENEWAL_MS,
  now = () => new Date(),
  createRunId = randomUUID,
} = {}) {
  if (!firestore || typeof firestore.runTransaction !== 'function') {
    throw new TypeError('Firestore transaction support is required for the News Automation lock.');
  }
  if (!['cron', 'manual'].includes(triggerType)) {
    throw new TypeError('News Automation trigger type must be cron or manual.');
  }
  if (typeof run !== 'function') throw new TypeError('News Automation runner is required.');
  if (!Number.isFinite(leaseMs) || leaseMs <= 0 ||
      !Number.isFinite(renewalMs) || renewalMs <= 0 || renewalMs >= leaseMs) {
    throw new RangeError('News Automation lock lease and renewal intervals are invalid.');
  }

  const runId = createRunId();
  const acquired = await acquireLock(firestore, {
    triggerType,
    runId,
    now: now(),
    leaseMs,
  });
  if (!acquired.acquired) return { acquired: false };
  const { fencingToken } = acquired;

  let leaseLost = false;
  let renewalPromise = null;
  let timer;
  let result;
  let runError;
  let runStatus = 'failure';

  const assertRunLock = async () => {
    if (leaseLost) throw lockError('NEWS_AUTOMATION_LOCK_LOST', 'News Automation lock ownership was lost.');
    try {
      const currentTime = now();
      const owned = await firestore.runTransaction(async transaction => {
        const snapshot = await transaction.get(firestore.collection(LOCK_COLLECTION).doc(LOCK_DOCUMENT));
        const current = snapshot.exists ? snapshot.data() || {} : {};
        return current.status === 'running' &&
          current.runId === runId &&
          current.fencingToken === fencingToken &&
          timestampMillis(current.leaseExpiresAt) > currentTime.getTime();
      });
      if (!owned) {
        leaseLost = true;
        throw lockError('NEWS_AUTOMATION_LOCK_LOST', 'News Automation lock ownership was lost.');
      }
    } catch (error) {
      if (error?.code === 'NEWS_AUTOMATION_LOCK_LOST') throw error;
      throw lockError('NEWS_AUTOMATION_LOCK_CHECK_FAILED', 'News Automation lock ownership could not be verified.');
    }
  };

  const renew = async () => {
    try {
      const renewed = await renewNewsAutomationLock(firestore, {
        runId,
        fencingToken,
        now: now(),
        leaseMs,
      });
      if (!renewed) leaseLost = true;
    } catch {
      // The next ownership check fails closed if the lease cannot be verified.
    }
  };

  timer = setInterval(() => {
    if (!renewalPromise) {
      renewalPromise = renew().finally(() => { renewalPromise = null; });
    }
  }, renewalMs);
  timer.unref?.();

  const writeWithRunLock = write => firestore.runTransaction(async transaction => {
    const lockReference = firestore.collection(LOCK_COLLECTION).doc(LOCK_DOCUMENT);
    const snapshot = await transaction.get(lockReference);
    const current = snapshot.exists ? snapshot.data() || {} : {};
    const currentTime = now();
    if (current.status !== 'running' || current.runId !== runId ||
        current.fencingToken !== fencingToken ||
        timestampMillis(current.leaseExpiresAt) <= currentTime.getTime()) {
      leaseLost = true;
      throw lockError('NEWS_AUTOMATION_LOCK_LOST', 'News Automation lock ownership was lost.');
    }

    const result = write(transaction);
    transaction.set(lockReference, {
      leaseExpiresAt: Timestamp.fromDate(new Date(currentTime.getTime() + leaseMs)),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    return result;
  });

  try {
    await assertRunLock();
    result = await run({
      firestore,
      jobId: jobId || runId,
      runId,
      fencingToken,
      assertRunLock,
      writeWithRunLock,
    });
    await assertRunLock();
    runStatus = Array.isArray(result?.errors) && result.errors.length > 0
      ? 'partial_failure'
      : 'success';
  } catch (error) {
    runError = error;
  } finally {
    clearInterval(timer);
    if (renewalPromise) await renewalPromise;
    try {
      const released = await releaseNewsAutomationLock(firestore, { runId, fencingToken, runStatus });
      if (!released && !runError) {
        runError = lockError('NEWS_AUTOMATION_LOCK_LOST', 'News Automation lock ownership was lost.');
      }
    } catch {
      if (!runError) runError = new Error('News Automation lock completion could not be recorded.');
    }
  }

  if (runError) throw runError;
  return { acquired: true, runId, result, runStatus };
}

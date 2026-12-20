import assert from 'node:assert/strict';
import test from 'node:test';
import { createLiveDiscoveryHandler, createScheduledAutomationHandler } from './live-discovery-handler.js';

function response() {
  return {
    statusCode: null,
    headers: {},
    body: '',
    setHeader(name, value) { this.headers[name] = value; },
    end(body) { this.body = body; },
  };
}

test('Live discovery cron requires the exact configured Bearer secret', async () => {
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'live-cron-test-secret';
  try {
    let runs = 0;
    const handler = createLiveDiscoveryHandler({
      getServices: () => ({ firestore: {} }),
      run: async () => { runs += 1; return { published: 1 }; },
    });
    const denied = response();
    await handler({ method: 'GET', headers: { authorization: 'Bearer wrong' } }, denied);
    assert.equal(denied.statusCode, 401);
    assert.equal(runs, 0);

    const allowed = response();
    await handler({ method: 'GET', headers: { authorization: 'Bearer live-cron-test-secret' } }, allowed);
    assert.equal(allowed.statusCode, 200);
    assert.equal(JSON.parse(allowed.body).published, 1);
    assert.equal(runs, 1);
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});

test('existing scheduled news and Live jobs run independently under the shared cron', async () => {
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'combined-cron-secret';
  try {
    const calls = [];
    const handler = createScheduledAutomationHandler({
      getServices: () => ({ firestore: { shared: true } }),
      runNews: async ({ firestore }) => {
        calls.push(`news-${firestore.shared}`);
        return { discovered: 2 };
      },
      runLive: async ({ firestore }) => {
        calls.push(`live-${firestore.shared}`);
        return { published: 1 };
      },
    });
    const res = response();
    await handler({ method: 'GET', headers: { authorization: 'Bearer combined-cron-secret' } }, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(calls.sort(), ['live-true', 'news-true']);
    assert.equal(JSON.parse(res.body).live.published, 1);
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});

test('shared cron returns failure details when a job rejects', async () => {
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'combined-cron-secret';
  try {
    const handler = createScheduledAutomationHandler({
      getServices: () => ({ firestore: {} }),
      runNews: async () => ({ discovered: 0 }),
      runLive: async () => { throw new Error('Firestore unavailable'); },
    });
    const res = response();
    await handler({ method: 'GET', headers: { authorization: 'Bearer combined-cron-secret' } }, res);
    assert.equal(res.statusCode, 503);
    assert.match(res.body, /Firestore unavailable/);
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});

test('cron handlers return failure status for partial official-source results', async () => {
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'partial-cron-secret';
  try {
    const partial = { status: 'partial', errors: [{ sourceId: 'official-source', error: 'HTTP 503' }] };
    const liveResponse = response();
    await createLiveDiscoveryHandler({
      getServices: () => ({ firestore: {} }),
      run: async () => partial,
    })({ method: 'GET', headers: { authorization: 'Bearer partial-cron-secret' } }, liveResponse);
    assert.equal(liveResponse.statusCode, 503);
    assert.match(liveResponse.body, /official-source/);

    const scheduledResponse = response();
    await createScheduledAutomationHandler({
      getServices: () => ({ firestore: {} }),
      runNews: async () => ({ errors: [] }),
      runLive: async () => partial,
    })({ method: 'GET', headers: { authorization: 'Bearer partial-cron-secret' } }, scheduledResponse);
    assert.equal(scheduledResponse.statusCode, 503);
    assert.match(scheduledResponse.body, /HTTP 503/);
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});

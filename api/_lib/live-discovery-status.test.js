import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createLiveDiscoveryStatusHandler, safeMessage } from './live-discovery-status.js';

function response() {
  return {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    end(body) { this.body = JSON.parse(body); },
  };
}

function services({ role = 'admin', latest = {} } = {}) {
  return {
    auth: {
      async verifyIdToken(token, checkRevoked) {
        assert.equal(token, 'valid-token');
        assert.equal(checkRevoked, true);
        return { uid: 'user-1' };
      },
    },
    firestore: {
      collection(name) {
        if (name === 'admins') {
          return {
            doc(uid) {
              assert.equal(uid, 'user-1');
              return {
                async get() {
                  return { exists: Boolean(role), data: () => ({ role }) };
                },
              };
            },
          };
        }
        assert.equal(name, 'live_discovery_state');
        return {
          doc(id) {
            assert.equal(id, 'latest');
            return {
              async get() {
                return { exists: Object.keys(latest).length > 0, data: () => latest };
              },
            };
          },
        };
      },
    },
  };
}

test('Live discovery diagnostics require an authenticated admin', async () => {
  const handler = createLiveDiscoveryStatusHandler({ getServices: () => services({ role: 'editor' }) });
  const missing = response();
  await handler({ method: 'GET', headers: {} }, missing);
  assert.equal(missing.statusCode, 401);

  const denied = response();
  await handler({ method: 'GET', headers: { authorization: 'Bearer valid-token' } }, denied);
  assert.equal(denied.statusCode, 403);
});

test('Live discovery diagnostics expose safe, typed counts and sanitized source failures', async () => {
  const handler = createLiveDiscoveryStatusHandler({
    getServices: () => services({
      latest: {
        status: 'partial',
        lastAttemptAt: new Date('2027-01-01T00:00:00Z'),
        lastSuccessfulAt: new Date('2026-12-30T00:00:00Z'),
        sourcesChecked: 8,
        sourcesPending: 0,
        sourcesFailed: 1,
        eventsDiscovered: 2,
        eventsRejected: 1,
        eventsSaved: 1,
        eventsPublished: 1,
        announcementsDiscovered: 4,
        announcementsRejected: 0,
        announcementsSaved: 3,
        announcementsPublished: 3,
        sources: [{
          sourceId: 'jump-festa',
          status: 'error',
          checkedAt: new Date('2027-01-01T00:02:00Z'),
          error: 'Bearer private-token failed at https://user:password@example.test/?access_token=secret-a&api_key=secret-b&client_secret=secret-c&refresh-token=secret-d&credential=secret-e&keep=visible private_key=secret-f',
          discovered: 2,
          rejected: 1,
          rejectionReasons: [{ recordType: 'event', errors: ['An official event start date is required.'] }],
        }],
      },
    }),
  });
  const result = response();
  await handler({ method: 'GET', headers: { authorization: 'Bearer valid-token' } }, result);

  assert.equal(result.statusCode, 200);
  assert.equal(result.body.status, 'partial');
  assert.equal(result.body.eventsDiscovered, 2);
  assert.equal(result.body.eventsRejected, 1);
  assert.equal(result.body.eventsSaved, 1);
  assert.equal(result.body.announcementsPublished, 3);
  assert.equal(result.body.sourcesPending, 0);
  assert.equal(result.body.sources[0].name, 'Jump Festa');
  assert.equal(result.body.sources[0].checkedAt, '2027-01-01T00:02:00.000Z');
  assert.deepEqual(result.body.sources[0].rejectionReasons[0], {
    recordType: 'event',
    reasons: ['An official event start date is required.'],
  });
  const serialized = JSON.stringify(result.body);
  assert.doesNotMatch(serialized, /private-token|password|secret-[a-f]|user:/);
  assert.match(serialized, /keep=visible/);
  assert.match(serialized, /\[redacted\]/);
  assert.equal(result.headers['Cache-Control'], 'no-store');
});

test('diagnostics redaction covers credential-bearing query names and key-value variants', () => {
  const text = [
    'https://example.test/?access_token=alpha&refresh_token=beta&api_key=gamma',
    'client_secret=delta id_token=epsilon private_key=zeta',
    'Authorization: Bearer abc123 password=quux',
  ].join(' ');
  const sanitized = safeMessage(text);
  assert.doesNotMatch(sanitized, /alpha|beta|gamma|delta|epsilon|zeta|abc123|quux/i);
  assert.match(sanitized, /\[redacted\]/);
});

test('Live discovery diagnostics reject non-GET methods', async () => {
  const handler = createLiveDiscoveryStatusHandler();
  const result = response();
  await handler({ method: 'POST', headers: {} }, result);
  assert.equal(result.statusCode, 405);
  assert.equal(result.headers.Allow, 'GET');
});

test('pending sources are not reported as checked before their requests complete', async () => {
  const handler = createLiveDiscoveryStatusHandler({
    getServices: () => services({
      latest: {
        status: 'running',
        lastAttemptAt: new Date('2027-01-01T00:00:00Z'),
        sourcesChecked: 0,
        sourcesPending: 8,
        sourcesFailed: 0,
        sources: [{ sourceId: 'jump-festa', status: 'pending' }],
      },
    }),
  });
  const result = response();
  await handler({ method: 'GET', headers: { authorization: 'Bearer valid-token' } }, result);
  assert.equal(result.body.sourcesChecked, 0);
  assert.equal(result.body.sourcesPending, 8);
  assert.equal(result.body.sources[0].checkedAt, null);
});

test('admin page exposes Live discovery diagnostics and the manual event form', async () => {
  const html = await readFile(new URL('../../admin.html', import.meta.url), 'utf8');
  assert.match(html, /data-tab="live"/);
  assert.match(html, /id="tab-live"/);
  assert.match(html, /id="liveDiscoveryRefresh"/);
  assert.match(html, /id="liveDiscoverySources"/);
  assert.match(html, /id="liveEventForm"/);
  assert.match(html, /name="startAt"/);
  for (const formId of [
    'liveDayForm',
    'liveStageForm',
    'liveProgrammeForm',
    'liveAnnouncementForm',
    'liveStreamForm',
  ]) {
    assert.match(html, new RegExp(`id="${formId}"`));
  }
  for (const listId of [
    'liveEventList',
    'liveDayList',
    'liveStageList',
    'liveProgrammeList',
    'liveAnnouncementList',
    'liveStreamList',
  ]) {
    assert.match(html, new RegExp(`id="${listId}"`));
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADVERTISING_CONSENT_KEY,
  getAdvertisingConsent,
  setAdvertisingConsent,
} from './advertising-consent.js';

test('advertising consent remains independently configurable', () => {
  const values = new Map();
  globalThis.localStorage = {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, value),
  };

  assert.equal(getAdvertisingConsent(), null);
  setAdvertisingConsent('denied');
  assert.equal(getAdvertisingConsent(), 'denied');
  assert.equal(values.get(ADVERTISING_CONSENT_KEY), 'denied');
});

test('advertising consent rejects unknown states', () => {
  assert.throws(
    () => setAdvertisingConsent('personalized'),
    /valid advertising consent state/,
  );
});

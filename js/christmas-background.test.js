import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getIndiaDate,
  initializeChristmasBackground,
  isChristmasAnimationDate,
} from './christmas-background.js';

test('Christmas dates use India time and include December 31 through midnight', () => {
  assert.equal(getIndiaDate(new Date('2026-12-23T20:00:00.000Z')), '2026-12-24');
  assert.equal(isChristmasAnimationDate('2026-12-24'), true);
  assert.equal(isChristmasAnimationDate('2026-12-31'), true);
  assert.equal(getIndiaDate(new Date('2026-12-31T18:30:00.000Z')), '2027-01-01');
  assert.equal(isChristmasAnimationDate('2027-01-01'), false);
});

test('seasonal backdrop elements are removed', () => {
  const elements = [
    { remove() { this.removed = true; } },
    { remove() { this.removed = true; } },
  ];
  const documentRef = {
    querySelectorAll(selector) {
      assert.equal(selector, '.christmas-background, .christmas-sleighs');
      return elements;
    },
  };

  initializeChristmasBackground(documentRef);

  assert.equal(elements[0].removed, true);
  assert.equal(elements[1].removed, true);
});

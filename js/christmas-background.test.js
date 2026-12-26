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

test('the background creates four sleighs during the period and removes them after expiry', () => {
  const timers = [];
  const elements = [];
  const listeners = new Map();
  const hero = {
    append(element) { this.sleighs = element; },
  };
  const documentRef = {
    hidden: false,
    body: {
      prepend(element) { this.background = element; },
    },
    querySelector: () => hero,
    addEventListener(name, callback) { listeners.set(name, callback); },
    removeEventListener(name) { listeners.delete(name); },
    createElement() {
      const element = {
        setAttribute() {},
        innerHTML: '',
        className: '',
        classList: { toggle(name, value) { this[name] = value; } },
        remove() { this.removed = true; },
      };
      elements.push(element);
      return element;
    },
  };
  const windowRef = {
    setTimeout(callback) {
      timers.push(callback);
      return timers.length;
    },
  };
  const NativeDate = globalThis.Date;
  let now = new NativeDate('2026-12-31T18:29:59.000Z');

  initializeChristmasBackground(documentRef, windowRef, () => now);
  assert.equal(documentRef.body.background.className, 'christmas-background');
  assert.equal((hero.sleighs.innerHTML.match(/class="christmas-sleigh"/g) || []).length, 4);
  assert.equal((hero.sleighs.innerHTML.match(/christmas-sleigh\.webp/g) || []).length, 4);
  assert.equal(timers.length, 1);
  documentRef.hidden = true;
  listeners.get('visibilitychange')();
  assert.equal(documentRef.body.background.classList['is-paused'], true);
  assert.equal(hero.sleighs.classList['is-paused'], true);

  now = new NativeDate('2026-12-31T18:30:00.000Z');
  timers[0]();

  assert.equal(elements[0].removed, true);
  assert.equal(hero.sleighs.removed, true);
  assert.equal(listeners.size, 0);
  assert.equal(timers.length, 1);
});

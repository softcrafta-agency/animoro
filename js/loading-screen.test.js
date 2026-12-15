import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('./loading-screen.js', import.meta.url), 'utf8');

const runLoader = pathname => {
  const timers = new Map();
  const addedClasses = [];
  const removedClasses = [];
  const listeners = {};
  let timerId = 0;
  const loader = {
    addEventListener() {},
    removeEventListener() {},
    remove() {},
  };
  const document = {
    readyState: 'loading',
    documentElement: { classList: {
      add: value => addedClasses.push(value),
      remove: value => removedClasses.push(value),
    } },
    getElementById: () => loader,
    addEventListener: (event, callback) => { listeners[event] = callback; },
    removeEventListener: () => {},
  };
  const window = {
    location: { pathname },
    setTimeout: (callback, delay) => {
      const id = ++timerId;
      timers.set(id, { callback, delay });
      return id;
    },
    clearTimeout: id => timers.delete(id),
  };

  runInNewContext(source, { Date, document, window });
  listeners.DOMContentLoaded();

  return { addedClasses, removedClasses, timers };
};

test('non-home pages keep the loader visible for a brief minimum duration', () => {
  for (const pathname of ['/discover', '/anime-list', '/schedule', '/about.html']) {
    const { removedClasses, timers } = runLoader(pathname);
    const finishTimer = [...timers.values()].find(timer => timer.delay > 0 && timer.delay <= 900);

    assert.ok(finishTimer, `${pathname} should schedule the loader delay`);
    assert.deepEqual(removedClasses, []);
    finishTimer.callback();
    assert.deepEqual(removedClasses, ['is-loading']);
  }
});

test('home routes keep their existing immediate loader timing', () => {
  for (const pathname of ['/', '/index.html']) {
    const { removedClasses, timers } = runLoader(pathname);
    const finishTimer = [...timers.values()].find(timer => timer.delay <= 0);

    assert.ok(finishTimer, `${pathname} should not add a loader delay`);
    finishTimer.callback();
    assert.deepEqual(removedClasses, ['is-loading']);
  }
});

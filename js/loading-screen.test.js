import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('./loading-screen.js', import.meta.url), 'utf8');

const runLoader = pathname => {
  const timers = new Map();
  const addedClasses = [];
  const removedClasses = [];
  const documentListeners = {};
  const windowListeners = {};
  const loaderListeners = {};
  let timerId = 0;
  let now = 0;
  const loader = {
    inert: false,
    addEventListener: (event, callback) => { loaderListeners[event] = callback; },
    removeEventListener: event => { delete loaderListeners[event]; },
    remove() { this.removed = true; },
  };
  const document = {
    readyState: 'loading',
    documentElement: { classList: {
      add: value => addedClasses.push(value),
      remove: value => removedClasses.push(value),
    } },
    getElementById: () => loader,
    addEventListener: (event, callback) => { documentListeners[event] = callback; },
    removeEventListener: event => { delete documentListeners[event]; },
  };
  const window = {
    location: { pathname },
    addEventListener: (event, callback) => { windowListeners[event] = callback; },
    removeEventListener: event => { delete windowListeners[event]; },
    setTimeout: (callback, delay) => {
      const id = ++timerId;
      timers.set(id, { callback, delay });
      return id;
    },
    clearTimeout: id => timers.delete(id),
  };

  runInNewContext(source, { Date: { now: () => now }, document, window });

  return {
    addedClasses,
    removedClasses,
    timers,
    loader,
    documentListeners,
    windowListeners,
    setNow(value) { now = value; },
  };
};

function runTimer(timers, delay) {
  const entry = [...timers.entries()].find(([, timer]) => timer.delay === delay);
  assert.ok(entry, `expected a timer with delay ${delay}ms`);
  timers.delete(entry[0]);
  entry[1].callback();
}

test('only article and Discover routes activate the shared loader', () => {
  for (const pathname of [
    '/', '/index.html', '/blogs.html', '/blog.html', '/about.html',
    '/account.html', '/search.html', '/anime-list', '/category.html',
  ]) {
    const { addedClasses, timers } = runLoader(pathname);
    assert.deepEqual(addedClasses, [], `${pathname} should not show the loader`);
    assert.equal(timers.size, 0, `${pathname} should not schedule a loader timer`);
  }

  for (const pathname of ['/discover', '/discover/', '/discover.html', '/blog/a-story', '/blog.html/a-story']) {
    const { addedClasses } = runLoader(pathname);
    assert.deepEqual(addedClasses, ['is-loading'], `${pathname} should show the loader`);
  }
});

test('loader waits for content readiness and remains visible for at least 800ms', () => {
  const { removedClasses, timers, documentListeners, windowListeners } = runLoader('/discover');
  documentListeners.DOMContentLoaded();
  assert.deepEqual(removedClasses, [], 'DOMContentLoaded alone must not hide the loader');

  windowListeners['animoro:page-ready']();
  const finishTimer = [...timers.values()].find(timer => timer.delay === 800);
  assert.ok(finishTimer, 'loader should wait at least 800ms');
  assert.deepEqual(removedClasses, []);

  finishTimer.callback();
  assert.deepEqual(removedClasses, ['is-loading']);
  assert.equal(documentListeners.DOMContentLoaded, undefined);
  assert.equal(windowListeners['animoro:page-ready'], undefined);
});

test('slow content keeps the loader visible until ready, without adding another delay', () => {
  const { removedClasses, timers, documentListeners, windowListeners, setNow } = runLoader('/blog/an-article');
  documentListeners.DOMContentLoaded();
  setNow(1200);
  windowListeners['animoro:page-ready']();

  runTimer(timers, 0);
  assert.deepEqual(removedClasses, ['is-loading']);
});

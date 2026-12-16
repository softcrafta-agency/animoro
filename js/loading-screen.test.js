import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('./loading-screen.js', import.meta.url), 'utf8');
const handoffKey = 'animoro:detail-loader';

const runLoader = (pathname, sessionValues = new Map()) => {
  const timers = new Map();
  const addedClasses = [];
  const removedClasses = [];
  const documentListeners = {};
  const windowListeners = {};
  const loaderListeners = {};
  const classes = new Set();
  let timerId = 0;
  let now = 0;
  const loader = {
    inert: true,
    attributes: { 'aria-hidden': 'true' },
    addEventListener: (event, callback) => { loaderListeners[event] = callback; },
    removeEventListener: event => { delete loaderListeners[event]; },
    setAttribute(name, value) { this.attributes[name] = value; },
    remove() { this.removed = true; },
  };
  const document = {
    readyState: 'loading',
    documentElement: { classList: {
      add(value) { classes.add(value); addedClasses.push(value); },
      remove(value) { classes.delete(value); removedClasses.push(value); },
      contains: value => classes.has(value),
    } },
    getElementById: () => loader,
    addEventListener: (event, callback) => { documentListeners[event] = callback; },
    removeEventListener: event => { delete documentListeners[event]; },
  };
  const origin = 'https://www.animoro.in';
  const window = {
    location: { pathname, origin, href: `${origin}${pathname}` },
    sessionStorage: {
      getItem: key => sessionValues.get(key) ?? null,
      setItem: (key, value) => sessionValues.set(key, value),
      removeItem: key => sessionValues.delete(key),
    },
    addEventListener: (event, callback) => { windowListeners[event] = callback; },
    removeEventListener: event => { delete windowListeners[event]; },
    setTimeout: (callback, delay) => {
      const id = ++timerId;
      timers.set(id, { callback, delay });
      return id;
    },
    clearTimeout: id => timers.delete(id),
  };

  runInNewContext(source, { Date: { now: () => now }, URL, document, window, console });

  return {
    addedClasses,
    removedClasses,
    timers,
    loader,
    documentListeners,
    windowListeners,
    click({ href, card = true, cardClass = 'poster-card', button = 0, ...modifiers } = {}) {
      const link = {
        href: new URL(href, window.location.href).href,
        target: '',
        closest: selector => card && selector.includes(`.${cardClass}`) ? {} : null,
        hasAttribute: name => name === 'download' && Boolean(modifiers.download),
      };
      documentListeners.click({
        target: { closest: selector => selector === 'a[href]' ? link : null },
        button,
        defaultPrevented: false,
        ...modifiers,
      });
    },
    setNow(value) { now = value; },
  };
};

function runTimer(timers, delay) {
  const entry = [...timers.entries()].find(([, timer]) => timer.delay === delay);
  assert.ok(entry, `expected a timer with delay ${delay}ms`);
  timers.delete(entry[0]);
  entry[1].callback();
}

test('initial loads and non-detail navigation do not activate the loader', () => {
  for (const pathname of [
    '/', '/index.html', '/discover', '/anime-list', '/genres', '/recommendations',
    '/schedule', '/blogs.html', '/news', '/anime/naruto--20', '/blog/a-story',
  ]) {
    const { addedClasses, timers } = runLoader(pathname);
    assert.deepEqual(addedClasses, [], `${pathname} should not show the loader on load`);
    assert.equal(timers.size, 0, `${pathname} should not schedule a loader timer`);
  }

  const { addedClasses, click } = runLoader('/');
  click({ href: '/discover' });
  click({ href: '/news' });
  click({ href: '/blog/a-story', card: false });
  click({ href: '/anime/naruto--20', button: 1 });
  assert.deepEqual(addedClasses, [], 'section links and non-card clicks should not show the loader');
});

test('a detail-card click activates the loader once and hands it off to the detail page', () => {
  const sessionValues = new Map();
  const listing = runLoader('/anime-list', sessionValues);
  listing.click({ href: '/anime/naruto--20' });
  listing.click({ href: '/anime/naruto--20' });
  assert.deepEqual(listing.addedClasses, ['is-loading'], 'repeated clicks should not retrigger loading');
  assert.equal(sessionValues.get(handoffKey), '/anime/naruto--20');

  const detail = runLoader('/anime/naruto--20', sessionValues);
  assert.deepEqual(detail.addedClasses, ['is-loading']);
  assert.equal(sessionValues.has(handoffKey), false, 'the handoff should be consumed once');
  detail.documentListeners.DOMContentLoaded();
  detail.windowListeners['animoro:page-ready']();
  assert.ok([...detail.timers.values()].some(timer => timer.delay === 400));
  assert.equal(detail.loader.inert, false);
  assert.equal(detail.loader.attributes['aria-hidden'], 'false');
});

test('article cards use the same detail loading handoff', () => {
  const sessionValues = new Map();
  const listing = runLoader('/blogs.html', sessionValues);
  listing.click({ href: '/blog/an-article', cardClass: 'article-card' });
  assert.deepEqual(listing.addedClasses, ['is-loading']);
  assert.equal(sessionValues.get(handoffKey), '/blog/an-article');
});

test('the loader waits for detail readiness and fades out once content is available', () => {
  const sessionValues = new Map([[handoffKey, '/blog/an-article']]);
  const detail = runLoader('/blog/an-article', sessionValues);
  detail.documentListeners.DOMContentLoaded();
  assert.deepEqual(detail.removedClasses, [], 'DOMContentLoaded alone must not hide the loader');

  detail.windowListeners['animoro:page-ready']();
  const finishTimer = [...detail.timers.values()].find(timer => timer.delay === 400);
  assert.ok(finishTimer, 'loader should remain visible briefly');
  finishTimer.callback();
  assert.deepEqual(detail.removedClasses, ['is-loading']);
  assert.equal(detail.loader.inert, true);
  assert.equal(detail.loader.attributes['aria-hidden'], 'true');
});

test('restoring the listing from the back-forward cache clears the previous loader', () => {
  const sessionValues = new Map();
  const listing = runLoader('/anime-list', sessionValues);
  listing.click({ href: '/anime/naruto--20' });
  listing.windowListeners.pageshow({ persisted: true });
  assert.deepEqual(listing.removedClasses, ['is-loading']);
  assert.equal(listing.loader.inert, true);
  assert.equal(listing.loader.attributes['aria-hidden'], 'true');
  assert.equal(sessionValues.has(handoffKey), false);
});

test('slow content hides the loader as soon as it is ready without adding another delay', () => {
  const sessionValues = new Map([[handoffKey, '/upcoming-anime/a-title']]);
  const detail = runLoader('/upcoming-anime/a-title', sessionValues);
  detail.documentListeners.DOMContentLoaded();
  detail.setNow(500);
  detail.windowListeners['animoro:page-ready']();
  runTimer(detail.timers, 0);
  assert.deepEqual(detail.removedClasses, ['is-loading']);
});

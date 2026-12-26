import assert from 'node:assert/strict';
import test from 'node:test';
import { initializeCardSnow } from './card-snow.js';

class FakeClassList {
  constructor(element) {
    this.element = element;
  }

  add(...names) {
    const classes = new Set(this.element.className.split(/\s+/).filter(Boolean));
    names.forEach(name => classes.add(name));
    this.element.className = [...classes].join(' ');
  }

  remove(...names) {
    const classes = new Set(this.element.className.split(/\s+/).filter(Boolean));
    names.forEach(name => classes.delete(name));
    this.element.className = [...classes].join(' ');
  }

  contains(name) {
    return this.element.className.split(/\s+/).includes(name);
  }

  toggle(name, force) {
    const shouldAdd = force ?? !this.contains(name);
    if (shouldAdd) this.add(name);
    else this.remove(name);
    return shouldAdd;
  }
}

class FakeElement {
  constructor(tagName = 'div', className = '') {
    this.nodeType = 1;
    this.tagName = tagName.toUpperCase();
    this.className = className;
    this.classList = new FakeClassList(this);
    this.children = [];
    this.parentElement = null;
    this.attributes = new Map();
    this.style = { setProperty() {} };
  }

  get firstElementChild() {
    return this.children[0] || null;
  }

  append(child) {
    child.parentElement = this;
    this.children.push(child);
  }

  prepend(child) {
    child.parentElement = this;
    this.children.unshift(child);
  }

  matches(selector) {
    return selector.split(',').some(value =>
      this.classList.contains(value.trim().slice(1)),
    );
  }

  querySelectorAll(selector) {
    const matches = [];
    for (const child of this.children) {
      if (child.matches(selector)) matches.push(child);
      matches.push(...child.querySelectorAll(selector));
    }
    return matches;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  setAttribute(name, value) {
    this.attributes.set(name, value);
  }

  remove() {
    if (!this.parentElement) return;
    this.parentElement.children = this.parentElement.children.filter(child => child !== this);
    this.parentElement = null;
  }

  contains(node) {
    for (let current = node; current; current = current.parentElement) {
      if (current === this) return true;
    }
    return false;
  }
}

test('card snow handles dynamic cards, pauses offscreen, and expires after December 31', () => {
  const now = new Date('2026-12-31T18:29:59.000Z');
  const timeouts = new Map();
  const listeners = new Map();
  let nextTimeoutId = 0;
  let mutationObserver;
  let intersectionObserver;
  const body = new FakeElement('body');
  const initialCard = new FakeElement('article', 'poster-card');
  const posterFrame = new FakeElement('div', 'poster-frame');
  initialCard.append(posterFrame);
  body.append(initialCard);

  class FakeMutationObserver {
    constructor(callback) {
      this.callback = callback;
      mutationObserver = this;
    }

    observe() {}
    disconnect() { this.disconnected = true; }
  }

  class FakeIntersectionObserver {
    constructor(callback) {
      this.callback = callback;
      this.observed = new Set();
      intersectionObserver = this;
    }

    observe(target) { this.observed.add(target); }
    unobserve(target) { this.observed.delete(target); }
    disconnect() { this.disconnected = true; }
    intersect(target, isIntersecting) {
      this.callback([{ target, isIntersecting }]);
    }
  }

  const documentRef = {
    body,
    hidden: false,
    createElement: tag => new FakeElement(tag),
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: name => listeners.delete(name),
  };
  const windowRef = {
    MutationObserver: FakeMutationObserver,
    IntersectionObserver: FakeIntersectionObserver,
    matchMedia: () => ({ matches: false }),
    setTimeout(callback) {
      const id = ++nextTimeoutId;
      timeouts.set(id, callback);
      return id;
    },
    clearTimeout(id) { timeouts.delete(id); },
  };
  const dispose = initializeCardSnow(documentRef, windowRef, () => now, () => 0.5);

  const initialLayer = posterFrame.firstElementChild;
  assert.equal(initialLayer.className, 'card-snow-layer');
  assert.equal(intersectionObserver.observed.has(initialCard), true);
  assert.equal(initialLayer.classList.contains('is-active'), false);

  intersectionObserver.intersect(initialCard, true);
  assert.equal(initialLayer.classList.contains('is-active'), true);
  documentRef.hidden = true;
  listeners.get('visibilitychange')();
  assert.equal(initialLayer.classList.contains('is-active'), false);
  documentRef.hidden = false;
  listeners.get('visibilitychange')();
  assert.equal(initialLayer.classList.contains('is-active'), true);

  const dynamicCard = new FakeElement('article', 'article-card');
  const image = new FakeElement('a', 'card-img-wrap');
  dynamicCard.append(image);
  body.append(dynamicCard);
  mutationObserver.callback([{ addedNodes: [dynamicCard], removedNodes: [] }]);
  mutationObserver.callback([{ addedNodes: [dynamicCard], removedNodes: [] }]);
  assert.equal(image.children.filter(child => child.classList.contains('card-snow-layer')).length, 1);

  now.setTime(new Date('2026-12-31T18:30:00.000Z').getTime());
  [...timeouts.values()][0]();
  assert.equal(posterFrame.children.length, 0);
  assert.equal(image.children.length, 0);
  assert.equal(posterFrame.classList.contains('card-snow-media-host'), false);
  assert.equal(mutationObserver.disconnected, true);
  assert.equal(intersectionObserver.disconnected, true);
  assert.equal(listeners.has('visibilitychange'), false);

  dispose();
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  loadArticleEditorDraft,
  removeArticleEditorDraft,
  saveArticleEditorDraft,
} from './article-editor-autosave.js';

test('article editor drafts use localStorage when IndexedDB is unavailable', async () => {
  const originalStorage = globalThis.localStorage;
  const originalIndexedDB = globalThis.indexedDB;
  const values = new Map();
  globalThis.indexedDB = undefined;
  globalThis.localStorage = {
    getItem: key => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };

  try {
    const draft = { savedAt: Date.now(), content: '<p>Draft content</p>' };
    await saveArticleEditorDraft('article-editor-test', draft);
    assert.deepEqual(await loadArticleEditorDraft('article-editor-test'), draft);
    await removeArticleEditorDraft('article-editor-test');
    assert.equal(await loadArticleEditorDraft('article-editor-test'), null);
  } finally {
    if (originalStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = originalStorage;
    if (originalIndexedDB === undefined) delete globalThis.indexedDB;
    else globalThis.indexedDB = originalIndexedDB;
  }
});

test('article editor autosave reports when neither browser storage is writable', async () => {
  const originalStorage = globalThis.localStorage;
  const originalIndexedDB = globalThis.indexedDB;
  globalThis.indexedDB = undefined;
  globalThis.localStorage = {
    setItem() {
      const error = new Error('quota exceeded');
      error.name = 'QuotaExceededError';
      throw error;
    },
  };

  try {
    await assert.rejects(
      saveArticleEditorDraft('article-editor-test', { content: '<p>Draft</p>' }),
      /Local recovery storage failed: quota exceeded/
    );
  } finally {
    if (originalStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = originalStorage;
    if (originalIndexedDB === undefined) delete globalThis.indexedDB;
    else globalThis.indexedDB = originalIndexedDB;
  }
});

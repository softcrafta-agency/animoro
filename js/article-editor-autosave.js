const DATABASE_NAME = 'animoro-article-editor';
const DATABASE_VERSION = 1;
const STORE_NAME = 'drafts';

function openDraftDatabase() {
  if (!globalThis.indexedDB) {
    return Promise.reject(new Error('IndexedDB is unavailable in this browser.'));
  }

  return new Promise((resolve, reject) => {
    const request = globalThis.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open local draft storage.'));
    request.onblocked = () => reject(new Error('Local draft storage is blocked by another browser tab.'));
  });
}

async function runDraftTransaction(mode, operation) {
  const database = await openDraftDatabase();

  return new Promise((resolve, reject) => {
    let result;
    let settled = false;
    const transaction = database.transaction(STORE_NAME, mode);
    const request = operation(transaction.objectStore(STORE_NAME));

    request.onsuccess = () => {
      result = request.result;
    };
    request.onerror = () => {
      if (!settled) {
        settled = true;
        reject(request.error || new Error('Could not access local draft storage.'));
      }
    };
    transaction.oncomplete = () => {
      database.close();
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };
    transaction.onerror = () => {
      database.close();
      if (!settled) {
        settled = true;
        reject(transaction.error || new Error('Could not complete local draft storage.'));
      }
    };
    transaction.onabort = () => {
      database.close();
      if (!settled) {
        settled = true;
        reject(transaction.error || new Error('Local draft storage was interrupted.'));
      }
    };
  });
}

function readLegacyDraft(key) {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(key) || 'null');
  } catch (error) {
    console.warn('Could not read the previous local article recovery draft:', error);
    return null;
  }
}

export async function saveArticleEditorDraft(key, draft) {
  try {
    await runDraftTransaction('readwrite', store => store.put(draft, key));
    try {
      globalThis.localStorage?.removeItem(key);
    } catch (error) {
      console.warn('Could not remove the previous local article recovery draft:', error);
    }
  } catch (databaseError) {
    try {
      if (!globalThis.localStorage) throw new Error('Local storage is unavailable.');
      globalThis.localStorage.setItem(key, JSON.stringify(draft));
    } catch (storageError) {
      throw new Error(
        `Local recovery storage failed: ${storageError.message}. IndexedDB error: ${databaseError.message}`,
        { cause: storageError }
      );
    }
  }
}

export async function loadArticleEditorDraft(key) {
  if (!globalThis.indexedDB) return readLegacyDraft(key);
  try {
    const savedDraft = await runDraftTransaction('readonly', store => store.get(key));
    return savedDraft || readLegacyDraft(key);
  } catch (error) {
    console.warn('Could not read the IndexedDB article recovery draft:', error);
    return readLegacyDraft(key);
  }
}

export async function removeArticleEditorDraft(key) {
  if (!globalThis.indexedDB) {
    globalThis.localStorage?.removeItem(key);
    return;
  }

  let databaseError = null;
  try {
    await runDraftTransaction('readwrite', store => store.delete(key));
  } catch (error) {
    databaseError = error;
  }

  try {
    globalThis.localStorage?.removeItem(key);
  } catch (storageError) {
    if (databaseError) {
      throw new Error(
        `Could not clear local recovery drafts: ${storageError.message}. IndexedDB error: ${databaseError.message}`,
        { cause: storageError }
      );
    }
    throw storageError;
  }

  if (databaseError && globalThis.indexedDB) throw databaseError;
}

const FIREBASE_PROJECT_ID = 'animoro-b9268';
const FIRESTORE_DOCUMENTS_URL =
  `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;

function decodeFirestoreValue(value) {
  if (Object.prototype.hasOwnProperty.call(value, 'stringValue')) return value.stringValue;
  if (Object.prototype.hasOwnProperty.call(value, 'integerValue')) return Number(value.integerValue);
  if (Object.prototype.hasOwnProperty.call(value, 'doubleValue')) return value.doubleValue;
  if (Object.prototype.hasOwnProperty.call(value, 'booleanValue')) return value.booleanValue;
  if (Object.prototype.hasOwnProperty.call(value, 'nullValue')) return null;
  if (Object.prototype.hasOwnProperty.call(value, 'timestampValue')) return new Date(value.timestampValue);
  if (Object.prototype.hasOwnProperty.call(value, 'arrayValue')) {
    return (value.arrayValue.values || []).map(decodeFirestoreValue);
  }
  if (Object.prototype.hasOwnProperty.call(value, 'mapValue')) {
    return decodeFirestoreFields(value.mapValue.fields || {});
  }
  if (Object.prototype.hasOwnProperty.call(value, 'geoPointValue')) return value.geoPointValue;
  if (Object.prototype.hasOwnProperty.call(value, 'referenceValue')) return value.referenceValue;
  if (Object.prototype.hasOwnProperty.call(value, 'bytesValue')) return value.bytesValue;
  return undefined;
}

export function decodeFirestoreFields(fields) {
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [key, decodeFirestoreValue(value)]),
  );
}

export async function queryFirestoreDocuments(collectionId, structuredQuery, {
  fetchImpl = fetch,
  signal,
} = {}) {
  if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(collectionId)) {
    throw new TypeError('Firestore collection ID is invalid.');
  }
  const response = await fetchImpl(`${FIRESTORE_DOCUMENTS_URL}:runQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ structuredQuery: { ...structuredQuery, from: [{ collectionId }] } }),
    signal,
  });
  if (!response.ok) {
    const error = new Error(`Firestore query failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  const results = await response.json();
  if (!Array.isArray(results)) {
    throw new TypeError('Firestore returned an invalid query result.');
  }
  return results.flatMap(result => {
    const document = result?.document;
    if (!document) return [];
    return [{
      ...decodeFirestoreFields(document.fields || {}),
      id: document.name?.split('/').pop() || '',
    }];
  });
}

const ENDPOINT = '/api/analytics?operation=live-publication';

export async function requestLivePublication({
  collectionName,
  id,
  operation,
  user,
  fetchImpl = fetch,
}) {
  if (!user || typeof user.getIdToken !== 'function') {
    throw new Error('Authentication required.');
  }
  const token = await user.getIdToken();
  const response = await fetchImpl(ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ collectionName, id, operation }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Live publication request failed (${response.status}).`);
  }
  return payload;
}

export async function publishLiveRecord(options) {
  await requestLivePublication({ ...options, operation: 'approve' });
  return requestLivePublication({ ...options, operation: 'publish' });
}

export async function updateLiveRecord(options) {
  await requestLivePublication({ ...options, operation: 'approve' });
  return requestLivePublication({ ...options, operation: 'update' });
}

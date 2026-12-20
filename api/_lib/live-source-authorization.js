export function authorizeLiveSourceSynchronization({ authorization, sourceWriteAllowed = false, isCron = false } = {}) {
  if (isCron) {
    if (!sourceWriteAllowed) return { authorized: false, status: 403, message: 'Live source synchronization is disabled.' };
    return { authorized: true, principal: 'cron' };
  }
  if (!authorization?.authorized) return { authorized: false, status: authorization?.status || 401, message: authorization?.message || 'Authentication required.' };
  if (authorization.role !== 'admin') return { authorized: false, status: 403, message: 'Admin access required.' };
  if (!sourceWriteAllowed) return { authorized: false, status: 403, message: 'Live source synchronization is disabled.' };
  return { authorized: true, principal: authorization.uid || 'admin' };
}

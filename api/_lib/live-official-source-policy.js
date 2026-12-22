import { resolve4, resolve6 } from 'node:dns/promises';

export const OFFICIAL_SOURCE_LIFECYCLES = ['pending', 'verified', 'disabled', 'rejected'];

function normalizeHostname(hostname) {
  return String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
}

function ipv4Parts(hostname) {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(normalizeHostname(hostname));
  if (!match) return null;
  const parts = match.slice(1).map(Number);
  return parts.every(part => part >= 0 && part <= 255) ? parts : null;
}

export function isPrivateOrUnsafeIpAddress(address) {
  const host = normalizeHostname(address);
  const ipv4 = ipv4Parts(host);
  if (ipv4) {
    const [a, b] = ipv4;
    return a === 0 || a === 10 || a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127);
  }
  if (!host.includes(':')) return false;
  const compact = host.toLowerCase();
  if (compact === '::1' || compact === '::' ||
      compact.startsWith('fc') || compact.startsWith('fd') ||
      compact.startsWith('fe8') || compact.startsWith('fe9') ||
      compact.startsWith('fea') || compact.startsWith('feb') ||
      /^::ffff:(?:0*:)?([0-9a-f.]+)$/i.test(compact)) return true;
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(compact);
  return Boolean(mapped && isPrivateOrUnsafeIpAddress(mapped[1]));
}

export function isPrivateOrUnsafeHostname(hostname) {
  const host = normalizeHostname(hostname);
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') ||
      host === 'local' || host.endsWith('.local') ||
      host.endsWith('.internal') || host.endsWith('.home.arpa')) return true;
  return isPrivateOrUnsafeIpAddress(host);
}

export function hostnameMatchesAllowedHost(hostname, allowedHosts) {
  const host = normalizeHostname(hostname);
  if (!host || isPrivateOrUnsafeHostname(host)) return false;
  return (Array.isArray(allowedHosts) ? allowedHosts : []).some(value => {
    const allowed = normalizeHostname(value);
    return allowed && (host === allowed || host.endsWith(`.${allowed}`));
  });
}

export function validateOfficialSourcePolicy(source, { allowHttp = false } = {}) {
  const errors = [];
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return { valid: false, errors: ['Official source must be an object.'] };
  }
  if (typeof source.id !== 'string' || !/^[-a-zA-Z0-9_]{1,100}$/.test(source.id)) errors.push('Source ID is invalid.');
  if (typeof source.name !== 'string' || !source.name.trim() || source.name.trim().length > 200) errors.push('Name is invalid.');
  if (!OFFICIAL_SOURCE_LIFECYCLES.includes(source.lifecycle)) errors.push('Lifecycle is invalid.');
  if (typeof source.enabled !== 'boolean') errors.push('Enabled must be a boolean.');
  if (source.verificationStatus !== undefined && source.verificationStatus !== 'verified' && source.verificationStatus !== 'pending' && source.verificationStatus !== 'rejected') {
    errors.push('Verification status is invalid.');
  }
  if (source.verified !== undefined && typeof source.verified !== 'boolean') errors.push('Verified must be a boolean.');

  let requestUrl;
  try {
    requestUrl = new URL(source.url);
  } catch {
    errors.push('Source URL is invalid.');
  }
  if (requestUrl) {
    if (requestUrl.username || requestUrl.password) errors.push('Source URL cannot contain credentials.');
    if (!allowHttp && requestUrl.protocol !== 'https:') errors.push('Source URL must use HTTPS.');
    if (allowHttp && !['http:', 'https:'].includes(requestUrl.protocol)) errors.push('Source URL must use HTTP(S).');
    if (isPrivateOrUnsafeHostname(requestUrl.hostname)) errors.push('Source URL is private or unsafe.');
  }

  let officialUrl;
  try {
    officialUrl = new URL(source.officialWebsite);
  } catch {
    errors.push('Official website URL is invalid.');
  }
  if (officialUrl) {
    if (officialUrl.username || officialUrl.password) errors.push('Official website cannot contain credentials.');
    if (!allowHttp && officialUrl.protocol !== 'https:') errors.push('Official website must use HTTPS.');
    if (allowHttp && !['http:', 'https:'].includes(officialUrl.protocol)) errors.push('Official website must use HTTP(S).');
    if (isPrivateOrUnsafeHostname(officialUrl.hostname)) errors.push('Official website is private or unsafe.');
  }

  const allowedHosts = Array.isArray(source.allowedHosts) ? source.allowedHosts :
    Array.isArray(source.officialHosts) ? source.officialHosts : [];
  if (!allowedHosts.length) errors.push('Allowed hostnames are required.');
  if (requestUrl && allowedHosts.length && !hostnameMatchesAllowedHost(requestUrl.hostname, allowedHosts)) {
    errors.push('Source URL is outside allowed hostnames.');
  }
  if (officialUrl && allowedHosts.length && !hostnameMatchesAllowedHost(officialUrl.hostname, allowedHosts)) {
    errors.push('Official website is outside allowed hostnames.');
  }
  return { valid: errors.length === 0, errors };
}

export async function validateResolvedOfficialSource(source, {
  allowHttp = false,
  resolver4 = resolve4,
  resolver6 = resolve6,
} = {}) {
  const policy = validateOfficialSourcePolicy(source, { allowHttp });
  if (!policy.valid) return policy;
  const urls = [source.url, source.officialWebsite];
  for (const value of urls) {
    const hostname = normalizeHostname(new URL(value).hostname);
    if (ipv4Parts(hostname)) {
      if (isPrivateOrUnsafeIpAddress(hostname)) return { valid: false, errors: ['Resolved address is private or unsafe.'] };
      continue;
    }
    const resolved = [];
    try {
      resolved.push(...await resolver4(hostname));
    } catch {}
    try {
      resolved.push(...await resolver6(hostname));
    } catch {}
    if (!resolved.length) return { valid: false, errors: ['Official source hostname could not be resolved safely.'] };
    if (resolved.some(address => isPrivateOrUnsafeIpAddress(address))) {
      return { valid: false, errors: ['Official source resolves to a private or unsafe address.'] };
    }
  }
  return policy;
}

export function isEligibleVerifiedOfficialSource(source) {
  if (!source || source.lifecycle !== 'verified' || source.enabled !== true) return false;
  if (source.verificationStatus !== 'verified' || source.verified !== true) return false;
  return validateOfficialSourcePolicy(source).valid;
}

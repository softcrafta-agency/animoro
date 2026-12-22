import { resolve4, resolve6 } from 'node:dns/promises';
import { Agent, request as undiciRequest } from 'undici';
import { isPrivateOrUnsafeIpAddress } from './live-official-source-policy.js';

export const SAFE_FETCH_DEFAULTS = {
  timeoutMs: 10_000,
  maxBytes: 2_000_000,
  maxRedirects: 4,
};

function hostMatchesAllowed(hostname, allowedHosts) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  return (Array.isArray(allowedHosts) ? allowedHosts : []).some(value => {
    const allowed = String(value || '').toLowerCase().replace(/\.$/, '');
    return Boolean(allowed) && (host === allowed || host.endsWith(`.${allowed}`));
  });
}

function parseAllowedUrl(value, allowedHosts) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Malformed source URL.');
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('Source URL must use HTTPS without credentials.');
  }
  if (isPrivateOrUnsafeIpAddress(url.hostname)) {
    throw new Error('Source URL destination is private or unsafe.');
  }
  if (!hostMatchesAllowed(url.hostname, allowedHosts)) {
    throw new Error('Source URL host is not approved.');
  }
  return url;
}

async function resolveApprovedAddresses(hostname, resolver4, resolver6) {
  const addresses = [];
  try {
    addresses.push(...await resolver4(hostname));
  } catch {}
  try {
    addresses.push(...await resolver6(hostname));
  } catch {}
  const unique = [...new Set(addresses)];
  if (!unique.length) throw new Error('Source hostname could not be resolved.');
  if (unique.some(address => isPrivateOrUnsafeIpAddress(address))) {
    throw new Error('Source hostname resolved to a private or unsafe address.');
  }
  return unique;
}

function familyForAddress(address) {
  return address.includes(':') ? 6 : 4;
}

function createPinnedAgent(addresses, hostname) {
  let index = 0;
  const lookup = (requestedHostname, options, callback) => {
    if (String(requestedHostname).toLowerCase().replace(/\.$/, '') !== hostname) {
      const error = new Error('Pinned DNS hostname mismatch.');
      if (typeof callback === 'function') callback(error);
      return;
    }
    const ordered = addresses.map((address, offset) => ({
      address,
      family: familyForAddress(address),
      offset,
    }));
    if (options?.all) {
      callback(null, ordered.map(({ address, family }) => ({ address, family })));
    } else {
      const selected = ordered[index++ % ordered.length];
      callback(null, selected.address, selected.family);
    }
  };
  return new Agent({
    connect: {
      lookup,
      rejectUnauthorized: true,
    },
  });
}

async function readLimitedBody(body, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of body) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBytes) throw new Error('Source response exceeds the size limit.');
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function safeFetchOfficialSource(initialUrl, {
  allowedHosts,
  resolver4 = resolve4,
  resolver6 = resolve6,
  timeoutMs = SAFE_FETCH_DEFAULTS.timeoutMs,
  maxBytes = SAFE_FETCH_DEFAULTS.maxBytes,
  maxRedirects = SAFE_FETCH_DEFAULTS.maxRedirects,
  requestImpl = undiciRequest,
  agentFactory = createPinnedAgent,
  headers = {},
  allowedContentTypes = ['text/html', 'application/xhtml+xml', 'application/json', 'application/xml', 'text/xml', 'application/rss+xml', 'application/atom+xml'],
} = {}) {
  let current = parseAllowedUrl(initialUrl, allowedHosts);
  let redirects = 0;
  let agent;
  while (true) {
    const hostname = current.hostname.toLowerCase();
    const addresses = await resolveApprovedAddresses(hostname, resolver4, resolver6);
    agent = agentFactory(addresses, hostname);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await requestImpl(current.href, {
        dispatcher: agent,
        method: 'GET',
        headers,
        headersTimeout: timeoutMs,
        bodyTimeout: timeoutMs,
        maxRedirections: 0,
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted) throw new Error('Source request timed out.');
      throw new Error(error instanceof Error ? error.message : 'Source request failed.');
    } finally {
      clearTimeout(timer);
    }

    const status = response.statusCode;
    if ([301, 302, 303, 307, 308].includes(status)) {
      await agent.close();
      redirects += 1;
      if (redirects > maxRedirects) throw new Error('Source exceeded redirect limit.');
      const location = response.headers.location;
      if (typeof location !== 'string' || !location) throw new Error('Source redirect has no location.');
      try {
        current = parseAllowedUrl(new URL(location, current).href, allowedHosts);
      } catch (error) {
        throw new Error(error instanceof Error ? error.message : 'Source redirect is invalid.');
      }
      continue;
    }

    if (status < 200 || status >= 300) {
      await agent.close();
      throw new Error(`Source returned HTTP ${status}.`);
    }
    const contentType = String(response.headers['content-type'] || '').toLowerCase().split(';')[0].trim();
    if (!allowedContentTypes.includes(contentType)) {
      await agent.close();
      throw new Error('Source returned unsupported content type.');
    }
    const contentLength = Number(response.headers['content-length'] || 0);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      await agent.close();
      throw new Error('Source response exceeds the size limit.');
    }
    try {
      const body = await readLimitedBody(response.body, maxBytes);
      return {
        statusCode: status,
        headers: response.headers,
        body,
        url: current.href,
      };
    } catch (error) {
      throw error instanceof Error ? error : new Error('Source response could not be read.');
    } finally {
      await agent.close();
    }
  }
}

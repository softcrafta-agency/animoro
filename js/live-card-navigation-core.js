export function getLiveEventDetailUrl(event) {
  const slug = typeof event?.slug === 'string' ? event.slug.trim() : '';
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)
    ? `/live/${encodeURIComponent(slug)}`
    : '';
}

export function shouldNavigateFromLiveCard(target) {
  return target instanceof Element &&
    !target.closest('a, button, [data-card-action]');
}

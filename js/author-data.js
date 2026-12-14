export function normalizeAuthorSlug(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100)
    .replace(/-+$/g, '');
}

export function isValidAuthorSlug(value) {
  return typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 100 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

export function formatAuthorDisplayName(value) {
  if (typeof value !== 'string') return '';

  const trimmed = value.trim();
  if (/[<>]/u.test(trimmed)) return trimmed;

  return trimmed.replace(/(^|[\s-])([^\s-]+)/gu, (_match, separator, word) => {
    const normalized = word.toLocaleLowerCase('en');
    if (word !== normalized) return `${separator}${word}`;
    return `${separator}${word.replace(/\p{L}/u, letter => letter.toLocaleUpperCase('en'))}`;
  });
}

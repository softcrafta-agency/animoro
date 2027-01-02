export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getSafeImageUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch (error) {
    if (error instanceof TypeError) return '';
    throw error;
  }
}

export function setMeta(html, attribute, name, content) {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const expression = new RegExp(`<meta\\s+([^>]*\\b${attribute}\\s*=\\s*(["'])${escapedName}\\2[^>]*)>`, 'i');
  const match = html.match(expression);
  if (!match) {
    return html.replace(
      /<\/head>/i,
      `<meta ${attribute}="${escapeHtml(name)}" content="${escapeHtml(content)}" />\n</head>`,
    );
  }
  return html.replace(expression, (_tag, attributes) => {
    const normalizedAttributes = attributes.replace(/\s*\/\s*$/, '');
    const updatedAttributes = /\bcontent\s*=/i.test(normalizedAttributes)
      ? normalizedAttributes.replace(/\bcontent\s*=\s*(["']).*?\1/i, `content="${escapeHtml(content)}"`)
      : `${normalizedAttributes} content="${escapeHtml(content)}"`;
    return `<meta ${updatedAttributes} />`;
  });
}

export function setSeoMetadata(html, { title, description, canonical }) {
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);
  html = setMeta(html, 'name', 'description', description);
  html = setMeta(html, 'property', 'og:title', title);
  html = setMeta(html, 'property', 'og:description', description);
  html = setMeta(html, 'property', 'og:url', canonical);
  html = setMeta(html, 'name', 'twitter:url', canonical);
  html = setMeta(html, 'name', 'twitter:card', 'summary_large_image');
  html = setMeta(html, 'name', 'twitter:title', title);
  html = setMeta(html, 'name', 'twitter:description', description);
  return html.replace(/<link\s+rel=["']canonical["'][^>]*>/i, `<link rel="canonical" href="${escapeHtml(canonical)}" />`);
}

export function replaceElementContents(html, id, content, { reveal = false } = {}) {
  const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const openingExpression = new RegExp(`<([a-z][a-z0-9:-]*)\\b(?=[^>]*\\bid="${escapedId}")[^>]*>`, 'i');
  const opening = openingExpression.exec(html);
  if (!opening) return html;
  const tagName = opening[1];
  const openingTag = reveal ? opening[0].replace(/\s+hidden(?:=(["']).*?\1)?/i, '') : opening[0];
  const contentStart = opening.index + opening[0].length;
  const tagExpression = new RegExp(`<\\/?${tagName}\\b[^>]*>`, 'gi');
  tagExpression.lastIndex = contentStart;
  let depth = 1;
  let match;
  while ((match = tagExpression.exec(html))) {
    if (match[0].startsWith('</')) depth -= 1;
    else if (!/\/>$/.test(match[0])) depth += 1;
    if (depth === 0) {
      return `${html.slice(0, opening.index)}${openingTag}${content}${html.slice(match.index)}`;
    }
  }
  return html;
}

export function hideElement(html, id) {
  return html.replace(new RegExp(`(<[^>]*\\bid="${id}"[^>]*)(>)`, 'i'), (element, opening, close) =>
    /\shidden(?:\s|=|$)/i.test(opening) ? element : `${opening} hidden${close}`
  );
}

export function revealElement(html, id) {
  return html.replace(new RegExp(`(<[^>]*\\bid="${id}"[^>]*)(>)`, 'i'), (_element, opening, close) =>
    `${opening.replace(/\s+hidden(?:=(["']).*?\1)?/i, '')}${close}`
  );
}

export function setStructuredData(html, id, value) {
  const json = JSON.stringify(value).replace(/</g, '\\u003c');
  const script = `<script id="${id}" type="application/ld+json">${json}</script>`;
  const expression = new RegExp(`<script\\s+id=["']${id}["']\\s+type=["']application/ld\\+json["']>[\\s\\S]*?<\\/script>`, 'i');
  return expression.test(html) ? html.replace(expression, script) : html.replace(/<\/head>/i, `${script}\n</head>`);
}

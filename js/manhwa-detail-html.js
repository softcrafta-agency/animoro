import {
  getManhwaPath,
  getOfficialPlatforms,
  getOfficialPlatformButtonText,
} from './manhwa-service.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeImageUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

function renderCover(manhwa, className) {
  const image = safeImageUrl(manhwa.coverImage);
  return image
    ? `<img class="${className}" src="${escapeHtml(image)}" alt="Cover art for ${escapeHtml(manhwa.title)}" width="600" height="900" loading="eager" decoding="async" />`
    : '<div class="manhwa-cover-placeholder">Cover image unavailable</div>';
}

function renderTags(labels) {
  return `<ul class="manhwa-tag-list">${labels.map(label => `<li class="manhwa-tag">${escapeHtml(label)}</li>`).join('')}</ul>`;
}

function renderFacts(facts) {
  return `<dl class="manhwa-detail-facts">${facts
    .filter(([, value]) => value)
    .map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`)
    .join('')}</dl>`;
}

function renderOfficialPlatformLinks(manhwa) {
  return getOfficialPlatforms(manhwa)
    .filter(platform => platform.verified)
    .map(platform => {
      const label = getOfficialPlatformButtonText(platform);
      return `<a class="btn-outline manhwa-platform-link" href="${escapeHtml(platform.url)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(label)} for ${escapeHtml(manhwa.title)}">${escapeHtml(label)}<svg class="manhwa-external-link-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M14 3h7v7m-1-6L10 14M19 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h6"></path></svg></a>`;
    })
    .join('');
}

export function renderManhwaDetailsHtml(manhwa) {
  const genres = Array.isArray(manhwa.genres) ? manhwa.genres : [];
  const tags = Array.isArray(manhwa.tags) ? manhwa.tags : [];
  const authors = Array.isArray(manhwa.authors) ? manhwa.authors : [];
  const artists = Array.isArray(manhwa.artists) ? manhwa.artists : [];
  const classification = manhwa.countryName
    ? `${manhwa.contentType} · Country of origin: ${manhwa.countryName}`
    : `${manhwa.contentType} · Unknown origin`;
  const synopsis = manhwa.synopsis
    ? `<p>${escapeHtml(manhwa.synopsis)}</p>`
    : '<p>Synopsis is not available from the metadata provider.</p>';
  const genreMarkup = genres.length
    ? renderTags(genres)
    : '<p>Genre information is not available.</p>';
  const tagMarkup = tags.length
    ? renderTags(tags)
    : '<p>Tag information is not available.</p>';
  const rating = manhwa.rating ? `${(manhwa.rating / 10).toFixed(1)} / 10` : '';
  const officialPlatformLinks = renderOfficialPlatformLinks(manhwa);

  return `<article class="manhwa-detail-layout">
    <div class="manhwa-detail-cover-wrap">${renderCover(manhwa, 'manhwa-detail-cover')}</div>
    <div class="manhwa-detail-content">
      <p class="manhwa-featured-label">${escapeHtml(classification)}</p>
      <h1 class="manhwa-detail-title" id="manhwaDetailTitle">${escapeHtml(manhwa.title)}</h1>
      <section class="manhwa-detail-copy"><h2>Synopsis</h2>${synopsis}</section>
      <section class="manhwa-detail-copy"><h2>Genres</h2>${genreMarkup}</section>
      ${renderFacts([
        ['English title', manhwa.title],
        ['Original title', manhwa.originalTitle || 'Not available'],
        ['Content type', manhwa.contentType],
        ['Country of origin', manhwa.countryName || 'Unknown'],
        ['Original language', manhwa.originalLanguageName],
        ['Author', authors.join(', ') || 'Not available'],
        ['Artist', artists.join(', ') || 'Not available'],
        ['Release year', manhwa.releaseYear || 'Not available'],
        ['Publication status', manhwa.status || 'Not available'],
        ['AniList rating', rating],
      ])}
      <section class="manhwa-detail-copy"><h2>Tags</h2>${tagMarkup}</section>
      <div class="manhwa-actions">
        <button class="btn-outline" type="button" data-manhwa-my-list aria-label="Add ${escapeHtml(manhwa.title)} to My List">＋ Add to My List</button>
        ${officialPlatformLinks}
        <a class="btn-outline" href="/manhwa/">Back to Comics &amp; Webcomics</a>
      </div>
    </div>
  </article>`;
}

export function renderManhwaCardHtml(manhwa) {
  const image = safeImageUrl(manhwa.coverImage);
  const title = escapeHtml(manhwa.title);
  const path = escapeHtml(getManhwaPath(manhwa));
  const metadata = [
    manhwa.contentType,
    manhwa.countryName ? `Origin: ${manhwa.countryName}` : 'Unknown origin',
    manhwa.originalLanguageName ? `Original language: ${manhwa.originalLanguageName}` : '',
  ].filter(Boolean).map(escapeHtml).join(' · ');
  const cover = image
    ? `<img class="manhwa-card-cover" src="${escapeHtml(image)}" alt="Cover art for ${title}" width="600" height="900" loading="lazy" decoding="async" />`
    : '<div class="manhwa-cover-placeholder">Cover image unavailable</div>';
  const synopsis = manhwa.synopsis
    ? `<p class="manhwa-card-synopsis">${escapeHtml(manhwa.synopsis)}</p>`
    : '';
  const genres = Array.isArray(manhwa.genres) && manhwa.genres.length
    ? renderTags(manhwa.genres.slice(0, 3))
    : '';
  const status = manhwa.status ? `<p class="manhwa-card-status">${escapeHtml(manhwa.status)}</p>` : '';

  return `<article class="manhwa-card">
    <a class="manhwa-card-cover-link" href="${path}" aria-label="View details for ${title}">${cover}</a>
    <div class="manhwa-card-body">
      <h3 class="manhwa-card-title"><a href="${path}">${title}</a></h3>
      <p class="manhwa-card-metadata">${metadata}</p>
      ${synopsis}${genres}${status}
      ${renderOfficialPlatformLinks(manhwa)}
      <a class="btn-outline manhwa-card-link" href="${path}">View Details</a>
    </div>
  </article>`;
}

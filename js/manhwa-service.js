import { requestAniList } from './manhwa-api.js';
import {
  getMangaDexDetails as fetchMangaDexDetails,
  searchMangaDex as fetchMangaDexSearch,
} from './manhwa-mangadex-api.js';

export const FEATURED_MANHWA_ID = 140407;
export const FEATURED_MANHWA_SLUG = 'the-greatest-estate-developer';
export const OFFICIAL_FEATURED_URL =
  'https://www.webtoons.com/en/fantasy/the-greatest-estate-developer/list?title_no=3596';

const CACHE_PREFIX = 'animoro_manhwa_v3:';
const CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_STALE_MS = 24 * 60 * 60 * 1000;
const CONFIRMING_TAGS = new Set(['webtoon', 'webcomic', 'web comics', 'long strip', 'manhwa']);
const COMIC_FORMATS = new Set(['MANGA', 'WEBTOON', 'ONE_SHOT']);
const COUNTRY_FILTERS = new Set(['KR', 'JP', 'CN', 'US', 'OTHER', 'UNKNOWN']);
const CORE_COUNTRIES = new Set(['KR', 'JP', 'CN', 'US']);
const CONTENT_TYPES = new Set(['Manhwa', 'Manga', 'Manhua', 'Western Comics', 'Webcomics', 'Other']);
const GENRES = new Set([
  'Action', 'Adventure', 'Fantasy', 'Comedy', 'Romance',
  'Drama', 'Horror', 'Thriller', 'Mystery', 'Isekai',
]);
const EXPLICIT_CONTENT_LABEL =
  /\b(?:hentai|erotica|pornographic|pornography|explicit)\b|(?:^|[^a-z0-9])(?:r[\s-]?18\+?|18\s*\+|18\s+plus|nc[\s-]?17)(?:$|[^a-z0-9])/i;

const OFFICIAL_PLATFORM_RULES = [
  {
    name: 'WEBTOON',
    aliases: ['webtoon'],
    hosts: ['webtoons.com', 'www.webtoons.com'],
    path: /^\/[^/]+\/[^/]+\/[^/]+\/list\/?$/,
    query: url => /^\d+$/.test(url.searchParams.get('title_no') || ''),
    region: 'GLOBAL',
  },
  {
    name: 'Tapas',
    aliases: ['tapas'],
    hosts: ['tapas.io', 'www.tapas.io'],
    path: /^\/series\/[^/]+\/info\/?$/,
    region: 'GLOBAL',
  },
  {
    name: 'Tappytoon',
    aliases: ['tappytoon'],
    hosts: ['tappytoon.com', 'www.tappytoon.com'],
    path: /^\/en\/(?:book|comics)\/[^/]+\/?$/,
    region: 'GLOBAL',
  },
  {
    name: 'Manta',
    aliases: ['manta'],
    hosts: ['manta.net', 'www.manta.net'],
    path: /^\/en\/series\/[^/]+\/?$/,
    region: 'GLOBAL',
  },
  {
    name: 'Lezhin Comics',
    aliases: ['lezhin', 'lezhin comics'],
    hosts: [
      'lezhinus.com', 'www.lezhinus.com', 'lezhin.com', 'www.lezhin.com',
      'www.lezhinfr.com', 'www.delitoon.com', 'www.delitoon.de',
    ],
    path: /^\/(?:(?:en|ko)\/comics?\/[^/]+|detail\/[^/]+)\/?$/,
    region: 'GLOBAL',
  },
  {
    name: 'Pocket Comics',
    aliases: ['pocket comics'],
    hosts: ['pocketcomics.com', 'www.pocketcomics.com'],
    path: /^\/comics?\/[^/]+(?:\/[^/]+)*\/?$/,
    region: 'GLOBAL',
  },
  {
    name: 'Official publisher website',
    aliases: ['naver webtoon'],
    hosts: ['comic.naver.com'],
    path: /^\/webtoon\/list\/?$/,
    query: url => /^\d+$/.test(url.searchParams.get('titleId') || ''),
    region: 'KR',
  },
  {
    name: 'Official publisher website',
    aliases: ['naver series'],
    hosts: ['series.naver.com'],
    path: /^\/comic\/detail\.series\/?$/,
    query: url => /^\d+$/.test(url.searchParams.get('productNo') || ''),
    region: 'KR',
  },
  {
    name: 'Official publisher website',
    aliases: ['kakao page', 'kakaopage'],
    hosts: ['page.kakao.com'],
    path: /^\/content\/\d+\/?$/,
    region: 'KR',
  },
  {
    name: 'Official publisher website',
    aliases: ['kakao webtoon', 'kakaowebtoon'],
    hosts: ['webtoon.kakao.com', 'th.kakaowebtoon.com'],
    path: /^\/content\/(?:[^/]+\/)?\d+\/?$/,
    region: 'KR',
  },
  {
    name: 'Official publisher website',
    aliases: ['manga plus', 'mangaplus'],
    hosts: ['mangaplus.shueisha.co.jp'],
    path: /^\/titles\/\d+\/?$/,
    region: 'GLOBAL',
  },
  {
    name: 'Official publisher website',
    aliases: ['shonen jump'],
    hosts: ['shonenjump.com', 'www.shonenjump.com'],
    path: /^\/j\/rensai\/[^/]+\.html$/,
    region: 'JP',
  },
  {
    name: 'Official publisher website',
    aliases: ['viz'],
    hosts: ['viz.com', 'www.viz.com'],
    path: /^\/(?:shonenjump\/chapters\/)?[^/]+\/?$/,
    region: 'US',
  },
  {
    name: 'Official publisher website',
    aliases: ['shonen jump plus'],
    hosts: ['shonenjumpplus.com', 'www.shonenjumpplus.com'],
    path: /^\/episode\/\d+\/?$/,
    region: 'JP',
  },
  {
    name: 'Official publisher website',
    aliases: ['manga million'],
    hosts: ['mangamillion.shueisha.co.jp'],
    path: /^\/en\/title\/\d+\/?$/,
    region: 'GLOBAL',
  },
  {
    name: 'Official publisher website',
    aliases: ['bilibili'],
    hosts: ['manga.bilibili.com'],
    path: /^\/detail\/mc\d+\/?$/,
    region: 'CN',
  },
  {
    name: 'Official publisher website',
    aliases: ['piccoma'],
    hosts: ['piccoma.com', 'jp.piccoma.com'],
    path: /^\/web\/product\/\d+\/?$/,
    region: 'JP',
  },
  {
    name: 'Official publisher website',
    aliases: ['comikey'],
    hosts: ['comikey.com', 'www.comikey.com', 'br.comikey.com'],
    path: /^\/comics\/[^/]+\/\d+\/?$/,
    region: 'GLOBAL',
  },
  {
    name: 'Official publisher website',
    aliases: ['kadocomi'],
    hosts: ['comic-walker.com'],
    path: /^\/contents\/detail\/[a-z0-9_-]+\/?$/i,
    region: 'JP',
  },
  {
    name: 'Official publisher website',
    aliases: ['yen press'],
    hosts: ['yenpress.com', 'www.yenpress.com'],
    path: /^\/\d+\/[^/]+\/?$/,
    region: 'US',
  },
  {
    name: 'Official publisher website',
    aliases: ['yanmaga'],
    hosts: ['yanmaga.jp'],
    path: /^\/comics\/[^/]+\/?$/,
    region: 'JP',
  },
  {
    name: 'Official publisher website',
    aliases: ['k manga', 'kmanga'],
    hosts: ['kmanga.kodansha.com'],
    path: /^\/title\/\d+(?:\/episode\/\d+)?\/?$/,
    region: 'US',
  },
  {
    name: 'Official publisher website',
    aliases: ['pocket magazine'],
    hosts: ['pocket.shonenmagazine.com'],
    path: /^\/title\/\d+\/episode\/\d+\/?$/,
    region: 'JP',
  },
  {
    name: 'Official publisher website',
    aliases: ['comic days'],
    hosts: ['comic-days.com'],
    path: /^\/episode\/\d+\/?$/,
    region: 'JP',
  },
  {
    name: 'Official publisher website',
    aliases: ['seven seas entertainment'],
    hosts: ['sevenseasentertainment.com', 'www.sevenseasentertainment.com'],
    path: /^\/series\/[^/]+\/?$/,
    region: 'US',
  },
  {
    name: 'Official publisher website',
    aliases: ['kodansha usa'],
    hosts: ['kodansha.us', 'www.kodansha.us'],
    path: /^\/series\/[^/]+\/?$/,
    region: 'US',
  },
  {
    name: 'Official publisher website',
    aliases: ['mangaplaza'],
    hosts: ['mangaplaza.com', 'www.mangaplaza.com'],
    path: /^\/title\/\d+\/?$/,
    region: 'US',
  },
  {
    name: 'Official publisher website',
    aliases: ['inkr'],
    hosts: ['comics.inkr.com'],
    path: /^\/title\/\d+-[^/]+\/?$/,
    region: 'GLOBAL',
  },
  {
    name: 'Official publisher website',
    aliases: ['omoi'],
    hosts: ['omoi.com', 'www.omoi.com'],
    path: /^\/series\/[^/]+\/?$/,
    region: 'US',
  },
  {
    name: 'Official publisher website',
    aliases: ['manga up'],
    hosts: ['global.manga-up.com'],
    path: /^\/manga\/\d+\/?$/,
    region: 'GLOBAL',
  },
  {
    name: 'Official publisher website',
    aliases: ['mangas io', 'mangas.io'],
    hosts: ['mangas.io', 'www.mangas.io'],
    path: /^\/lire\/[^/]+\/?$/,
    region: 'FR',
  },
  {
    name: 'Official publisher website',
    aliases: ['pixiv comic'],
    hosts: ['comic.pixiv.net'],
    path: /^\/works\/\d+\/?$/,
    region: 'JP',
  },
  {
    name: 'Official publisher website',
    aliases: ['tonari no young jump'],
    hosts: ['tonarinoyj.jp'],
    path: /^\/episode\/\d+\/?$/,
    region: 'JP',
  },
  {
    name: 'Official publisher website',
    aliases: ['big comics'],
    hosts: ['bigcomics.jp'],
    path: /^\/series\/[a-z0-9]+\/?$/i,
    region: 'JP',
  },
  {
    name: 'Official publisher website',
    aliases: ['ridibooks', 'ridi books'],
    hosts: ['ridibooks.com', 'www.ridibooks.com'],
    path: /^\/books\/\d+\/?$/,
    region: 'KR',
  },
  {
    name: 'Official publisher website',
    aliases: ['official site'],
    hosts: ['www.kadokawa.com.tw'],
    path: /^\/collections\/[^/]+\/products\/\d+\/?$/,
    region: 'TW',
  },
  {
    name: 'Official publisher website',
    aliases: ['official site'],
    hosts: ['ebook.tongli.com.tw'],
    path: /^\/book\/?$/,
    query: url => /^[a-f0-9-]+$/i.test(url.searchParams.get('id') || ''),
    region: 'TW',
  },
  {
    name: 'Official publisher website',
    aliases: ['official site'],
    hosts: ['zebrack-comic.shueisha.co.jp'],
    path: /^\/title\/\d+\/?$/,
    region: 'JP',
  },
  {
    name: 'Official publisher website',
    aliases: ['official site'],
    hosts: ['www.shueisha.co.jp'],
    path: /^\/books\/search\/search\.html\/?$/,
    query: url => /^\d+$/.test(url.searchParams.get('seriesid') || ''),
    region: 'JP',
  },
  {
    name: 'Official publisher website',
    aliases: ['official site'],
    hosts: ['www.normaeditorial.com'],
    path: /^\/catalogo\/manga\/serie\/[^/]+\/?$/,
    region: 'ES',
  },
  {
    name: 'Official publisher website',
    aliases: ['official site'],
    hosts: ['www.darkhorse.com'],
    path: /^\/books\/[^/]+\/[^/]+\/?$/,
    region: 'US',
  },
  {
    name: 'Official publisher website',
    aliases: ['official site'],
    hosts: ['www.glenat.com'],
    path: /^\/glenat-manga\/series-[^/]+\/?$/,
    region: 'FR',
  },
  {
    name: 'Official publisher website',
    aliases: ['official site'],
    hosts: ['magazine.younganimal.com'],
    path: /^\/title\/?$/,
    query: url => /^\d+$/.test(url.searchParams.get('id') || ''),
    region: 'JP',
  },
  {
    name: 'Official publisher website',
    aliases: ['official site'],
    hosts: ['www.kodansha.co.jp'],
    path: /^\/titles\/\d+\/?$/,
    region: 'JP',
  },
  {
    name: 'Official publisher website',
    aliases: ['official site'],
    hosts: ['shonenmagazine.com'],
    path: /^\/special_page\/[^/]+\/?$/,
    region: 'JP',
  },
  {
    name: 'Official publisher website',
    aliases: ['official site'],
    hosts: ['ynjn.jp'],
    path: /^\/title\/\d+\/?$/,
    region: 'JP',
  },
  {
    name: 'Official publisher website',
    aliases: ['official site'],
    hosts: ['shogakukan-comic.jp'],
    path: /^\/book\/?$/,
    query: url => /^\d{10,13}$/.test(url.searchParams.get('isbn') || ''),
    region: 'JP',
  },
  {
    name: 'Official publisher website',
    aliases: ['official site'],
    hosts: ['morning.kodansha.co.jp'],
    path: /^\/c\/[^/]+\.html$/,
    region: 'JP',
  },
  {
    name: 'Official publisher website',
    aliases: ['official site'],
    hosts: ['afternoon.kodansha.co.jp'],
    path: /^\/c\/[^/]+\/?$/,
    region: 'JP',
  },
  {
    name: 'Official publisher website',
    aliases: ['official site'],
    hosts: ['www.pika.fr'],
    path: /^\/livres-series-[^/]+\/?$/,
    region: 'FR',
  },
  {
    name: 'Official publisher website',
    aliases: ['official site'],
    hosts: ['magazine.jp.square-enix.com'],
    path: /^\/gfantasy\/story\/[^/]+\/?$/,
    region: 'JP',
  },
  {
    name: 'Official publisher website',
    aliases: ['official site'],
    hosts: ['www.nobi-nobi.fr'],
    path: /^\/livres-series-[^/]+\/?$/,
    region: 'FR',
  },
  {
    name: 'Official publisher website',
    aliases: ['official site'],
    hosts: ['www.ivrea.com.ar'],
    path: /^\/titulo\/[^/]+\/?$/,
    region: 'AR',
  },
  {
    name: 'Official publisher website',
    aliases: ['official site'],
    hosts: ['youngjump.jp'],
    path: /^\/[^/]+\/?$/,
    region: 'JP',
  },
  {
    name: 'Official publisher website',
    aliases: ['official site'],
    hosts: ['kazemanga.fr'],
    path: /^\/products\/\d+\/?$/,
    region: 'FR',
  },
  {
    name: 'Official publisher website',
    aliases: ['official site'],
    hosts: ['sp.shonenjump.com'],
    path: /^\/p\/sp\/\d+\/[^/]+\/?$/,
    region: 'JP',
  },
  {
    name: 'Official publisher website',
    aliases: ['official site'],
    hosts: ['www.shogakukan.co.jp'],
    path: /^\/books\/volume\/\d+\/?$/,
    region: 'JP',
  },
];

const CARD_FIELDS = `
  fragment ManhwaCardFields on Media {
    id
    type
    title { romaji english native userPreferred }
    synonyms
    countryOfOrigin
    format
    source
    status
    description(asHtml: false)
    isAdult
    genres
    tags { name }
    meanScore
    coverImage { extraLarge large }
    bannerImage
    siteUrl
    externalLinks { site url }
    trending
    popularity
    startDate { year month day }
  }
`;

const STAFF_FIELDS = `
  staff(perPage: 25, sort: RELEVANCE) {
    edges { role node { name { full } } }
  }
`;

const DISCOVERY_QUERY = `
  query ManhwaDiscovery {
    trending: Page(page: 1, perPage: 12) {
      media(type: MANGA, isAdult: false, sort: TRENDING_DESC) { ...ManhwaCardFields }
    }
    popular: Page(page: 1, perPage: 12) {
      media(type: MANGA, isAdult: false, sort: POPULARITY_DESC) { ...ManhwaCardFields }
    }
    recent: Page(page: 1, perPage: 12) {
      media(type: MANGA, isAdult: false, sort: ID_DESC) { ...ManhwaCardFields }
    }
    search: Page(page: 1, perPage: 24) {
      pageInfo { currentPage hasNextPage total }
      media(type: MANGA, isAdult: false, sort: POPULARITY_DESC) { ...ManhwaCardFields }
    }
    featured: Media(id: ${FEATURED_MANHWA_ID}, type: MANGA) {
      ...ManhwaCardFields
      ${STAFF_FIELDS}
      recommendations(perPage: 20, sort: RATING_DESC) {
        nodes { mediaRecommendation { ...ManhwaCardFields } }
      }
    }
  }
  ${CARD_FIELDS}
`;

function getSearchQuery(includeCountry) {
  const countryVariable = includeCountry ? ', $countryOfOrigin: CountryCode' : '';
  const countryArgument = includeCountry ? 'countryOfOrigin: $countryOfOrigin' : '';
  return `
  query SearchManhwa($page: Int!, $perPage: Int!, $search: String, $genreIn: [String], $tagIn: [String]${countryVariable}, $sort: [MediaSort]) {
    Page(page: $page, perPage: $perPage) {
      pageInfo { currentPage hasNextPage total }
      media(
        type: MANGA
        isAdult: false
        ${countryArgument}
        search: $search
        genre_in: $genreIn
        tag_in: $tagIn
        sort: $sort
      ) {
        ...ManhwaCardFields
      }
    }
  }
  ${CARD_FIELDS}
`;
}

const DETAIL_QUERY = `
  query ManhwaDetails($id: Int!) {
    Media(id: $id, type: MANGA) {
      ...ManhwaCardFields
      ${STAFF_FIELDS}
      recommendations(perPage: 20, sort: RATING_DESC) {
        nodes { mediaRecommendation { ...ManhwaCardFields } }
      }
    }
  }
  ${CARD_FIELDS}
`;

function safeStorage() {
  try {
    return globalThis.window?.localStorage || null;
  } catch {
    return null;
  }
}

function readCache(key, allowStale = false) {
  try {
    const raw = safeStorage()?.getItem(`${CACHE_PREFIX}${key}`);
    const cache = raw ? JSON.parse(raw) : null;
    if (!cache || !Object.hasOwn(cache, 'value') || !Number.isFinite(cache.expiresAt)) return null;
    if (cache.expiresAt < Date.now() &&
        (!allowStale || !Number.isFinite(cache.staleUntil) || cache.staleUntil < Date.now())) return null;
    return cache;
  } catch {
    return null;
  }
}

function writeCache(key, value) {
  try {
    safeStorage()?.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify({
      value,
      expiresAt: Date.now() + CACHE_TTL_MS,
      staleUntil: Date.now() + CACHE_TTL_MS + MAX_STALE_MS,
    }));
  } catch {
    // The API response remains usable when browser storage is unavailable.
  }
}

async function cachedQuery(key, query, variables = {}) {
  return cachedValue(key, () => requestAniList(query, variables));
}

async function cachedValue(key, load) {
  const cached = readCache(key);
  if (cached) return { data: cached.value, stale: false, cached: true };

  try {
    const data = await load();
    writeCache(key, data);
    return { data, stale: false, cached: false };
  } catch (error) {
    const stale = readCache(key, true);
    if (stale) return { data: stale.value, stale: true, cached: true };
    throw error;
  }
}

function normalizedText(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function comicNotFoundError(message) {
  const error = new Error(message);
  error.status = 404;
  error.notFound = true;
  return error;
}

function uniqueNames(values) {
  return [...new Set(values.map(value => String(value || '').trim()).filter(Boolean))];
}

export function getOfficialWebtoonUrl(manhwa) {
  return getOfficialPlatforms(manhwa).find(platform => platform.name === 'WEBTOON')?.url || '';
}

function normalizeOfficialPlatform(link) {
  if (!link || typeof link !== 'object' || link.verified === false) return null;
  const site = normalizedText(link.site || link.name).replace(/[^a-z0-9]+/g, ' ').trim();
  let url;
  try {
    url = new URL(link.url);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) {
    return null;
  }

  const rule = OFFICIAL_PLATFORM_RULES.find(candidate =>
    candidate.aliases.includes(site) &&
    candidate.hosts.includes(url.hostname.toLowerCase()) &&
    candidate.path.test(url.pathname) &&
    (!candidate.query || candidate.query(url))
  ) || (site === 'official publisher website'
    ? OFFICIAL_PLATFORM_RULES.find(candidate =>
      candidate.name === 'Official publisher website' &&
      candidate.hosts.includes(url.hostname.toLowerCase()) &&
      candidate.path.test(url.pathname) &&
      (!candidate.query || candidate.query(url))
    )
    : null);
  if (!rule) return null;

  for (const key of [...url.searchParams.keys()]) {
    if (/^(?:utm_.+|fbclid|gclid|ref|referrer|source|campaign|affiliate(?:_id)?)$/i.test(key)) {
      url.searchParams.delete(key);
    }
  }
  url.hash = '';

  return {
    name: rule.name,
    url: url.href,
    verified: true,
    region: rule.region,
  };
}

export function getOfficialPlatforms(manhwa) {
  const sourceLinks = Array.isArray(manhwa?.externalLinks) && manhwa.externalLinks.length
    ? manhwa.externalLinks
    : Array.isArray(manhwa?.officialPlatforms)
      ? manhwa.officialPlatforms.filter(platform => platform?.verified === true)
      : [];
  const platforms = [];
  const seenNames = new Set();
  const verified = sourceLinks.map(normalizeOfficialPlatform).filter(Boolean);
  verified.sort((left, right) => {
    const leftEnglishWebtoon = left.name === 'WEBTOON' && new URL(left.url).pathname.startsWith('/en/');
    const rightEnglishWebtoon = right.name === 'WEBTOON' && new URL(right.url).pathname.startsWith('/en/');
    return Number(rightEnglishWebtoon) - Number(leftEnglishWebtoon);
  });
  for (const platform of verified) {
    if (!platform || seenNames.has(platform.name)) continue;
    seenNames.add(platform.name);
    platforms.push(platform);
  }

  if (Number(manhwa?.id) === FEATURED_MANHWA_ID && !seenNames.has('WEBTOON')) {
    platforms.unshift({
      name: 'WEBTOON',
      url: OFFICIAL_FEATURED_URL,
      verified: true,
      region: 'GLOBAL',
    });
  }
  return platforms;
}

export function getOfficialPlatformButtonText(platform) {
  if (platform?.name === 'Official publisher website') return 'Visit Official Site';
  if (platform?.name === 'Lezhin Comics') return 'Read on Lezhin';
  return `Read on ${platform?.name || 'official platform'}`;
}

function numericValue(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function getTagNames(tags) {
  return Array.isArray(tags)
    ? tags.map(tag => typeof tag === 'string' ? tag : tag?.name).filter(name => typeof name === 'string')
    : [];
}

function getMetadataLabels(values) {
  const entries = Array.isArray(values) ? values : [values];
  return entries.map(value => {
    if (typeof value === 'string') return value;
    if (!value || typeof value !== 'object') return '';
    return value.name || value.label || value.value || '';
  }).filter(value => typeof value === 'string');
}

function isExplicitComic(media) {
  if (media?.isAdult === true || normalizedText(media?.isAdult) === 'true') return true;
  const labels = [
    ...getMetadataLabels(media?.genres),
    ...getTagNames(media?.tags),
    ...getMetadataLabels(media?.categories),
    ...getMetadataLabels(media?.contentRating),
    ...getMetadataLabels(typeof media?.rating === 'string' ? media.rating : null),
  ];
  return labels.some(label => {
    const normalized = normalizedText(label).replace(/[_-]+/g, ' ');
    return EXPLICIT_CONTENT_LABEL.test(normalized) ||
      /^adult(?:\s+(?:content|only|rating|material|themes?|explicit))?$/.test(normalized);
  });
}

function hasWebcomicEvidence(media) {
  if (media?.format === 'WEBTOON') return true;
  const source = normalizedText(media?.source);
  if (['manhwa', 'webtoon', 'webcomic', 'web comics'].includes(source)) return true;
  return getTagNames(media?.tags).some(tag => CONFIRMING_TAGS.has(normalizedText(tag)));
}

export function classifyComic(media) {
  const country = typeof media?.countryOfOrigin === 'string'
    ? media.countryOfOrigin.trim().toUpperCase()
    : '';
  const format = typeof media?.format === 'string' ? media.format.trim().toUpperCase() : '';
  const webcomic = hasWebcomicEvidence(media);
  const language = typeof media?.originalLanguage === 'string'
    ? media.originalLanguage.trim().toLowerCase()
    : '';

  if (media?.provider === 'mangadex') {
    if (language === 'ko' && webcomic) return 'Manhwa';
    if (webcomic) return 'Webcomics';
    if (language === 'ja') return 'Manga';
    if (language === 'zh' || language.startsWith('zh-')) return 'Manhua';
    return 'Other';
  }
  if (country === 'KR' && COMIC_FORMATS.has(format) && (webcomic || format === 'WEBTOON')) return 'Manhwa';
  if (country === 'JP' && ['MANGA', 'ONE_SHOT'].includes(format)) return 'Manga';
  if (country === 'CN' && ['MANGA', 'ONE_SHOT'].includes(format)) return 'Manhua';
  if (country === 'US' && COMIC_FORMATS.has(format)) return webcomic ? 'Webcomics' : 'Western Comics';
  if (webcomic && COMIC_FORMATS.has(format)) return 'Webcomics';
  return 'Other';
}

export function isConfirmedManhwa(media) {
  return classifyComic(media) === 'Manhwa';
}

export function getCountryName(countryCode) {
  const code = typeof countryCode === 'string' ? countryCode.trim().toUpperCase() : '';
  if (!/^[A-Z]{2}$/.test(code)) return '';
  const knownNames = { KR: 'South Korea', JP: 'Japan', CN: 'China', US: 'United States' };
  if (knownNames[code]) return knownNames[code];
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code;
  } catch {
    return code;
  }
}

function getLanguageName(languageCode) {
  const code = typeof languageCode === 'string' ? languageCode.trim().toLowerCase() : '';
  if (!code) return '';
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) || code;
  } catch {
    return code;
  }
}

function getStatus(status) {
  const values = {
    FINISHED: 'Completed',
    RELEASING: 'Publishing',
    NOT_YET_RELEASED: 'Not yet released',
    CANCELLED: 'Cancelled',
    HIATUS: 'On hiatus',
  };
  return values[status] || '';
}

function getContributors(staff) {
  const authors = [];
  const artists = [];
  const edges = Array.isArray(staff?.edges) ? staff.edges : [];
  for (const edge of edges) {
    const role = String(edge?.role || '');
    const name = String(edge?.node?.name?.full || '').trim();
    if (!name) continue;
    if (/art|illustrat|pencill/i.test(role)) artists.push(name);
    if (/story|author|writer/i.test(role)) authors.push(name);
  }
  return { authors: uniqueNames(authors), artists: uniqueNames(artists) };
}

export function normalizeManhwa(media) {
  if (!media || typeof media !== 'object') return null;
  if (isExplicitComic(media)) return null;
  const title = media.title || {};
  const alternatives = uniqueNames([
    title.english,
    title.romaji,
    title.native,
    title.userPreferred,
    ...(Array.isArray(media.synonyms) ? media.synonyms : []),
  ]);
  const contributors = getContributors(media.staff);
  const tags = getTagNames(media.tags);
  const image = media.coverImage?.extraLarge || media.coverImage?.large || '';
  const externalLinks = Array.isArray(media.externalLinks)
    ? media.externalLinks
      .filter(link => link && typeof link === 'object')
      .map(link => ({
        site: typeof link.site === 'string' ? link.site : '',
        url: typeof link.url === 'string' ? link.url : '',
      }))
      .filter(link => link.url)
    : [];

  return {
    id: Number(media.id) || 0,
    type: media.type || 'MANGA',
    provider: media.provider || 'anilist',
    providerId: typeof media.providerId === 'string' ? media.providerId : '',
    title: String(title.english || title.userPreferred || title.romaji || title.native || 'Untitled comic').trim(),
    originalTitle: String(media.originalTitle || title.native || '').trim(),
    alternativeTitles: alternatives,
    countryOfOrigin: typeof media.countryOfOrigin === 'string' ? media.countryOfOrigin.trim().toUpperCase() : '',
    countryName: getCountryName(media.countryOfOrigin),
    format: media.format || '',
    source: media.source || '',
    originalLanguage: typeof media.originalLanguage === 'string' ? media.originalLanguage : '',
    originalLanguageName: getLanguageName(media.originalLanguage),
    isConfirmedManhwa: isConfirmedManhwa(media),
    contentType: classifyComic(media),
    synopsis: typeof media.description === 'string' ? media.description.trim() : '',
    genres: uniqueNames(Array.isArray(media.genres) ? media.genres : []),
    tags,
    authors: contributors.authors,
    artists: contributors.artists,
    status: getStatus(media.status),
    releaseYear: numericValue(media.startDate?.year),
    rating: numericValue(media.meanScore ?? media.rating),
    coverImage: typeof image === 'string' ? image : '',
    bannerImage: typeof media.bannerImage === 'string' ? media.bannerImage : '',
    siteUrl: typeof media.siteUrl === 'string' ? media.siteUrl : '',
    externalLinks,
    officialPlatforms: getOfficialPlatforms({ id: media.id, externalLinks }),
    trending: numericValue(media.trending),
    popularity: numericValue(media.popularity),
    startDate: media.startDate || null,
    recommendations: Array.isArray(media.recommendations?.nodes)
      ? media.recommendations.nodes.map(item => normalizeManhwa(item?.mediaRecommendation)).filter(Boolean)
      : [],
  };
}

export function getManhwaSlug(media) {
  if (Number(media?.id) === FEATURED_MANHWA_ID) return FEATURED_MANHWA_SLUG;
  const savedSlug = typeof media?.slug === 'string' ? media.slug.trim().toLowerCase() : '';
  if (/^[a-z0-9]+(?:-[a-z0-9]+)*(?:--[1-9]\d*|-md-[0-9a-f-]{36})$/i.test(savedSlug)) {
    return savedSlug;
  }
  const title = String(media?.title || '').normalize('NFKD').toLowerCase();
  const slug = title.replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 120).replace(/-+$/g, '');
  if (media?.provider === 'mangadex' && /^[0-9a-f-]{36}$/i.test(media.providerId || '')) {
    return `${slug || 'comic'}-md-${media.providerId.toLowerCase()}`;
  }
  const id = Number(media?.id);
  if (Number.isSafeInteger(id) && id > 0) return `${slug || 'comic'}--${id}`;
  return slug || 'comic';
}

export function getManhwaPath(media) {
  return `/manhwa/${encodeURIComponent(getManhwaSlug(media))}`;
}

function getLegacyManhwaSlug(media) {
  const titles = [media?.title, ...(Array.isArray(media?.alternativeTitles) ? media.alternativeTitles : [])];
  return titles.map(title => String(title || '').normalize('NFKD').toLowerCase()
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
}

function normalizeResults(values) {
  return Array.isArray(values)
    ? values.map(normalizeManhwa).filter(item =>
      item && item.type === 'MANGA' && !['NOVEL', 'LIGHT_NOVEL'].includes(item.format)
    )
    : [];
}

function selectMangaDexMetadata(record) {
  if (!record || typeof record !== 'object') return null;
  const attributes = record.attributes || {};
  const metadataAttributes = Object.fromEntries(
    ['title', 'altTitles', 'description', 'originalLanguage', 'status', 'tags', 'contentRating']
      .filter(field => Object.hasOwn(attributes, field))
      .map(field => [field, attributes[field]])
  );
  const relationships = Array.isArray(record.relationships)
    ? record.relationships.filter(item => ['cover_art', 'author', 'artist'].includes(item.type)).map(item => ({
      type: item.type,
      attributes: item.type === 'cover_art'
        ? { fileName: item.attributes?.fileName || '' }
        : { name: item.attributes?.name || '' },
    }))
    : [];
  return { id: record.id, attributes: metadataAttributes, relationships };
}

function selectMangaDexResponse(payload) {
  return {
    total: Number(payload?.total) || 0,
    data: Array.isArray(payload?.data)
      ? payload.data.map(selectMangaDexMetadata).filter(Boolean)
      : selectMangaDexMetadata(payload?.data),
  };
}

function normalizeMangaDexRecord(record) {
  const attributes = record?.attributes;
  if (!record?.id || !attributes || typeof attributes !== 'object') return null;
  const localized = value => {
    if (typeof value === 'string') return value;
    if (!value || typeof value !== 'object') return '';
    return String(value.en || Object.values(value).find(text => typeof text === 'string') || '');
  };
  const title = localized(attributes.title);
  if (!title) return null;
  const originalTitle = typeof attributes.title?.[attributes.originalLanguage] === 'string'
    ? attributes.title[attributes.originalLanguage]
    : '';
  const tags = Array.isArray(attributes.tags) ? attributes.tags : [];
  const tagValues = tags.map(tag => ({
    name: localized(tag?.attributes?.name),
    group: String(tag?.attributes?.group || ''),
  })).filter(tag => tag.name);
  const formats = tagValues.map(tag => tag.name.toLowerCase());
  const hasWebcomicFormat = formats.some(tag =>
    ['long strip', 'webtoon', 'webcomic', 'web comics'].includes(tag)
  );
  const cover = record.relationships?.find(item => item.type === 'cover_art')?.attributes?.fileName;
  const coverImage = cover
    ? `https://uploads.mangadex.org/covers/${encodeURIComponent(record.id)}/${encodeURIComponent(cover)}.512.jpg`
    : '';
  const names = Array.isArray(attributes.altTitles)
    ? attributes.altTitles.flatMap(item => Object.values(item || {}).map(localized))
    : [];
  const staff = (record.relationships || [])
    .filter(item => ['author', 'artist'].includes(item.type) && item.attributes?.name)
    .map(item => ({ role: item.type, node: { name: { full: item.attributes.name } } }));
  const statusNames = {
    completed: 'FINISHED',
    ongoing: 'RELEASING',
    hiatus: 'HIATUS',
    cancelled: 'CANCELLED',
  };
  const mapped = {
    id: 0,
    provider: 'mangadex',
    providerId: record.id,
    type: 'MANGA',
    title: { english: title },
    originalTitle,
    synonyms: names,
    countryOfOrigin: '',
    originalLanguage: attributes.originalLanguage,
    format: hasWebcomicFormat ? 'WEBTOON' : 'MANGA',
    source: 'OTHER',
    status: statusNames[String(attributes.status || '').toLowerCase()] || '',
    contentRating: attributes.contentRating,
    description: localized(attributes.description),
    genres: tagValues.filter(tag => tag.group === 'genre').map(tag => tag.name),
    tags: tagValues.map(tag => ({ name: tag.name })),
    coverImage: { extraLarge: coverImage },
    siteUrl: '',
    staff: { edges: staff },
  };
  return normalizeManhwa(mapped);
}

function normalizeMangaDexResults(values) {
  return Array.isArray(values) ? values.map(normalizeMangaDexRecord).filter(Boolean) : [];
}

function interleaveComics(primary, secondary, limit = Infinity) {
  const merged = [];
  const seenTitles = new Set();
  const count = Math.max(primary.length, secondary.length);
  for (let index = 0; index < count && merged.length < limit; index += 1) {
    for (const item of [primary[index], secondary[index]]) {
      if (!item || merged.length >= limit) continue;
      const title = normalizedText(item.title).replace(/[^\p{L}\p{N}]+/gu, '');
      if (title && seenTitles.has(title)) continue;
      if (title) seenTitles.add(title);
      merged.push(item);
    }
  }
  return merged;
}

function uniqueComics(items) {
  const seenIds = new Set();
  const seenTitles = new Set();
  return items.filter(item => {
    const id = item.provider === 'mangadex'
      ? `mangadex:${String(item.providerId || '').toLowerCase()}`
      : `anilist:${item.id}`;
    const title = normalizedText(item.title).replace(/[^\p{L}\p{N}]+/gu, '');
    if (seenIds.has(id) || (title && seenTitles.has(title))) return false;
    seenIds.add(id);
    if (title) seenTitles.add(title);
    return true;
  });
}

function normalizeGenre(genre) {
  const value = String(genre || '').trim();
  if (value && !GENRES.has(value)) throw new TypeError(`Unsupported comic genre: ${value}`);
  return value;
}

export function filterManhwaByGenre(entries, genre) {
  const selected = normalizedText(normalizeGenre(genre));
  if (!selected) return entries;
  return entries.filter(item => {
    const source = selected === 'isekai' ? item.tags : item.genres;
    return Array.isArray(source) && source.some(value => normalizedText(value) === selected);
  });
}

function normalizeCountryFilter(country) {
  const value = String(country || '').trim().toUpperCase();
  if (value && !COUNTRY_FILTERS.has(value) && !/^[A-Z]{2}$/.test(value)) {
    throw new TypeError(`Unsupported country filter: ${country}`);
  }
  return value;
}

function normalizeContentType(contentType) {
  const value = String(contentType || '').trim();
  if (!value) return '';
  const match = [...CONTENT_TYPES].find(type => normalizedText(type) === normalizedText(value));
  if (!match) throw new TypeError(`Unsupported comic content type: ${contentType}`);
  return match;
}

export function filterComicsByCountry(entries, country) {
  const selected = normalizeCountryFilter(country);
  if (!selected) return entries;
  if (selected === 'UNKNOWN') return entries.filter(item => !item.countryOfOrigin);
  if (selected === 'OTHER') {
    return entries.filter(item => item.countryOfOrigin && !CORE_COUNTRIES.has(item.countryOfOrigin.toUpperCase()));
  }
  return entries.filter(item => item.countryOfOrigin.toUpperCase() === selected);
}

export function filterComicsByContentType(entries, contentType) {
  const selected = normalizeContentType(contentType);
  return selected ? entries.filter(item => item.contentType === selected) : entries;
}

function getSearchIntent(query) {
  const value = normalizedText(query);
  const genre = [...GENRES].find(item => normalizedText(item) === value);
  if (genre) return { genre };
  const contentType = [...CONTENT_TYPES].find(item => normalizedText(item) === value);
  if (contentType) return { contentType };
  const countryAliases = {
    kr: 'KR',
    jp: 'JP',
    cn: 'CN',
    us: 'US',
    'south korea': 'KR',
    korea: 'KR',
    korean: 'KR',
    japan: 'JP',
    japanese: 'JP',
    china: 'CN',
    chinese: 'CN',
    'united states': 'US',
    'united states of america': 'US',
    america: 'US',
    american: 'US',
    'other countries': 'OTHER',
    'unknown origin': 'UNKNOWN',
  };
  const country = countryAliases[value];
  return country ? { country } : {};
}

export async function getManhwaFeatured() {
  const result = await cachedQuery('featured-details', DETAIL_QUERY, { id: FEATURED_MANHWA_ID });
  const featured = normalizeManhwa(result.data?.Media);
  if (featured?.contentType !== 'Manhwa' || featured.id !== FEATURED_MANHWA_ID) {
    throw new Error('The featured title could not be verified as Korean manhwa in AniList metadata.');
  }
  return { item: featured, stale: result.stale, cached: result.cached };
}

export async function getManhwaDiscovery() {
  const result = await cachedQuery('discovery', DISCOVERY_QUERY);
  const data = result.data || {};
  const featured = normalizeManhwa(data.featured);
  if (featured?.contentType !== 'Manhwa' || featured.id !== FEATURED_MANHWA_ID) {
    throw new Error('The featured title could not be verified as Korean manhwa in AniList metadata.');
  }
  const trending = normalizeResults(data.trending?.media);
  const popular = normalizeResults(data.popular?.media);
  const recommended = uniqueComics(featured.recommendations.filter(item =>
    item.type === 'MANGA' && !['NOVEL', 'LIGHT_NOVEL'].includes(item.format) && item.id !== featured.id
  ));
  const recent = normalizeResults(data.recent?.media);
  const mangaDexErrors = [];
  let mangaDexResult = null;
  try {
    mangaDexResult = await cachedValue('mangadex:discovery:page:1', async () =>
      selectMangaDexResponse(await fetchMangaDexSearch({ limit: 12, offset: 0 }))
    );
  } catch (error) {
    mangaDexErrors.push({ source: 'MangaDex', error });
  }
  const aniListResults = normalizeResults(data.search?.media);
  const mangaDexResults = normalizeMangaDexResults(mangaDexResult?.data?.data);
  const results = interleaveComics(aniListResults, mangaDexResults, 24);
  const countries = [...new Set([featured, ...trending, ...popular, ...recommended, ...recent, ...results]
    .map(item => item.countryOfOrigin.trim().toUpperCase()).filter(code => /^[A-Z]{2}$/.test(code)))];

  return {
    featured,
    trending,
    popular,
    recommended,
    recent,
    results,
    countries,
    pagination: {
      ...(data.search?.pageInfo || {}),
      hasNextPage: Boolean(data.search?.pageInfo?.hasNextPage) ||
        Number(mangaDexResult?.data?.total || 0) > 12,
    },
    sourceErrors: mangaDexErrors,
    stale: result.stale || Boolean(mangaDexResult?.stale),
    cached: result.cached && Boolean(mangaDexResult?.cached),
  };
}

export async function searchManhwa({
  query = '',
  genre = '',
  country = '',
  contentType = '',
  sort = 'popular',
  page = 1,
  perPage = 24,
} = {}) {
  const intent = getSearchIntent(query);
  const normalizedGenre = normalizeGenre(genre || intent.genre);
  const normalizedCountry = normalizeCountryFilter(country || intent.country);
  const normalizedContentType = normalizeContentType(contentType || intent.contentType);
  const safePage = Math.max(1, Math.floor(Number(page) || 1));
  const safePerPage = Math.min(50, Math.max(1, Math.floor(Number(perPage) || 24)));
  const apiSort = {
    popular: ['POPULARITY_DESC'],
    rating: ['SCORE_DESC'],
    latest: ['ID_DESC'],
    title: ['TITLE_ENGLISH'],
  }[sort] || ['POPULARITY_DESC'];
  const search = String(query || '').trim();
  const apiSearch = Object.keys(intent).length ? '' : search;
  const apiCountry = /^[A-Z]{2}$/.test(normalizedCountry) ? normalizedCountry : null;
  const includeMangaDex = !normalizedCountry || normalizedCountry === 'UNKNOWN';
  const sourcePageSize = includeMangaDex ? Math.ceil(safePerPage / 2) : safePerPage;
  const variables = {
    page: safePage,
    perPage: sourcePageSize,
    search: apiSearch || null,
    genreIn: normalizedGenre && normalizedGenre !== 'Isekai' ? [normalizedGenre] : null,
    tagIn: normalizedGenre === 'Isekai' ? ['Isekai'] : null,
    sort: apiSort,
  };
  if (apiCountry) variables.countryOfOrigin = apiCountry;
  const key = `search:${JSON.stringify(variables)}`;
  const requests = [
    cachedQuery(key, getSearchQuery(Boolean(apiCountry)), variables),
  ];
  if (includeMangaDex) {
    requests.push(cachedValue(
      `mangadex:search:${JSON.stringify({ title: apiSearch, page: safePage, limit: sourcePageSize })}`,
      async () => selectMangaDexResponse(await fetchMangaDexSearch({
        title: apiSearch,
        limit: sourcePageSize,
        offset: (safePage - 1) * sourcePageSize,
      }))
    ));
  }
  const settled = await Promise.allSettled(requests);
  const sourceErrors = [];
  const aniListResult = settled[0].status === 'fulfilled' ? settled[0].value : null;
  if (!aniListResult) sourceErrors.push({ source: 'AniList', error: settled[0].reason });
  const mangaDexResult = includeMangaDex && settled[1]?.status === 'fulfilled' ? settled[1].value : null;
  if (includeMangaDex && !mangaDexResult) sourceErrors.push({ source: 'MangaDex', error: settled[1].reason });
  if (!aniListResult && !mangaDexResult) {
    throw new AggregateError(sourceErrors.map(item => item.error), 'Comic metadata services are unavailable.');
  }

  const rawItems = Array.isArray(aniListResult?.data?.Page?.media) ? aniListResult.data.Page.media : [];
  const aniListItems = normalizeResults(rawItems);
  const mangaDexItems = normalizeMangaDexResults(mangaDexResult?.data?.data);
  const items = uniqueComics(interleaveComics(aniListItems, mangaDexItems));
  const matchingItems = filterComicsByContentType(
    filterComicsByCountry(filterManhwaByGenre(items, normalizedGenre), normalizedCountry),
    normalizedContentType
  );
  const queryText = Object.keys(intent).length ? '' : normalizedText(search);
  const titleMatches = !queryText
    ? matchingItems
    : matchingItems.filter(item => [
      item.title,
      ...item.alternativeTitles,
      ...item.genres,
      item.contentType,
      item.countryName,
      item.originalLanguageName,
    ].some(value => normalizedText(value).includes(queryText)));

  return {
    items: titleMatches,
    pagination: {
      ...(aniListResult?.data?.Page?.pageInfo || {}),
      currentPage: safePage,
      total: Number(aniListResult?.data?.Page?.pageInfo?.total || 0) +
        Number(mangaDexResult?.data?.total || 0),
      hasNextPage: Boolean(aniListResult?.data?.Page?.pageInfo?.hasNextPage) ||
        Boolean(mangaDexResult && Number(mangaDexResult.data.total || 0) > safePage * sourcePageSize),
    },
    countries: [...new Set([
      ...rawItems.map(item =>
        typeof item?.countryOfOrigin === 'string' ? item.countryOfOrigin.trim().toUpperCase() : ''
      ),
      ...mangaDexItems.map(item => item.countryOfOrigin),
    ].filter(code => /^[A-Z]{2}$/.test(code)))],
    sourceErrors,
    stale: Boolean(aniListResult?.stale || mangaDexResult?.stale),
    cached: Boolean(aniListResult?.cached && mangaDexResult?.cached),
  };
}

export async function getManhwaDetailsBySlug(slug) {
  const safeSlug = String(slug || '');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*(?:--[1-9]\d*|-md-[0-9a-f-]{36})?$/i.test(safeSlug)) {
    throw comicNotFoundError('A valid comic title slug is required.');
  }
  const mangaDexMatch = safeSlug.match(/-md-([0-9a-f-]{36})$/i);
  if (mangaDexMatch) {
    const result = await cachedValue(`mangadex:detail:${mangaDexMatch[1]}`, async () =>
      selectMangaDexResponse(await fetchMangaDexDetails(mangaDexMatch[1]))
    );
    const item = normalizeMangaDexRecord(result.data?.data);
    if (!item || item.providerId.toLowerCase() !== mangaDexMatch[1].toLowerCase()) {
      throw comicNotFoundError('No MangaDex metadata matched this comic URL.');
    }
    return { item, recommendations: [], stale: result.stale, cached: result.cached };
  }

  const aniListIdMatch = safeSlug.match(/--([1-9]\d*)$/i);
  let aniListId = aniListIdMatch ? Number(aniListIdMatch[1]) : null;
  if (safeSlug.toLowerCase() === FEATURED_MANHWA_SLUG) {
    const discoveryCache = readCache('discovery', true);
    if (Number(discoveryCache?.value?.featured?.id) === FEATURED_MANHWA_ID) {
      const cachedItem = normalizeManhwa(discoveryCache.value.featured);
      if (cachedItem?.contentType === 'Manhwa' && cachedItem.id === FEATURED_MANHWA_ID) {
        return {
          item: cachedItem,
          recommendations: uniqueComics(cachedItem.recommendations.filter(candidate =>
            candidate.type === 'MANGA' && !['NOVEL', 'LIGHT_NOVEL'].includes(candidate.format) && candidate.id !== cachedItem.id
          )),
          stale: discoveryCache.expiresAt < Date.now(),
          cached: true,
        };
      }
    }
    aniListId = FEATURED_MANHWA_ID;
  }

  if (!aniListId) {
    const result = await searchManhwa({ query: safeSlug.replace(/-/g, ' '), perPage: 50 });
    const match = result.items.find(candidate =>
      getLegacyManhwaSlug(candidate).includes(safeSlug.toLowerCase())
    );
    if (!match) {
      if (result.sourceErrors.length) {
        throw new AggregateError(
          result.sourceErrors.map(source => source.error),
          'Comic metadata providers could not verify this title.'
        );
      }
      throw comicNotFoundError('No comic title matched this URL.');
    }
    if (match.provider === 'mangadex') {
      const detail = await cachedValue(`mangadex:detail:${match.providerId}`, async () =>
        selectMangaDexResponse(await fetchMangaDexDetails(match.providerId))
      );
      const item = normalizeMangaDexRecord(detail.data?.data);
      if (!item) {
        throw comicNotFoundError('No MangaDex metadata matched this comic URL.');
      }
      return { item, recommendations: [], stale: detail.stale, cached: detail.cached };
    }
    aniListId = match.id;
  }

  const result = await cachedQuery(`comic:detail:anilist:${aniListId}`, DETAIL_QUERY, { id: aniListId });
  const item = normalizeManhwa(result.data?.Media);
  if (!item || item.id !== aniListId) {
    throw comicNotFoundError('No comic title matched this URL.');
  }
  if (aniListId === FEATURED_MANHWA_ID && item.contentType !== 'Manhwa') {
    throw new Error('AniList did not return verified manhwa metadata for the featured title.');
  }
  return {
    item,
    recommendations: uniqueComics(item.recommendations.filter(candidate =>
      candidate.type === 'MANGA' && !['NOVEL', 'LIGHT_NOVEL'].includes(candidate.format) && candidate.id !== item.id
    )),
    stale: result.stale,
    cached: result.cached,
  };
}

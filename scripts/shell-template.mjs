/**
 * Single source of truth for the ANIMORO 2.0 site shell.
 * Used by scripts/apply-shell.mjs (static HTML) and the shell tests.
 */

export const PRIMARY_NAV = [
  { key: 'home', href: '/', label: 'Home' },
  { key: 'discover', href: '/discover', label: 'Discover' },
  { key: 'live', href: '/live', label: 'LIVE' },
  { key: 'anime', href: '/anime-list', label: 'Anime' },
  { key: 'manhwa', href: '/manhwa/', label: 'Manhwa' },
  { key: 'genres', href: '/genres', label: 'Genres' },
  { key: 'recommendations', href: '/recommendations', label: 'Recommendations' },
  { key: 'schedule', href: '/schedule', label: 'Schedule' },
  { key: 'articles', href: '/blogs.html', label: 'Articles' },
];

export const DISCOVERY_NAV = {
  anime: [
    { href: '/best-anime-2026/', label: 'Best Anime 2026' },
    { href: '/upcoming-anime-2027/', label: 'Upcoming Anime 2027' },
    { href: '/hindi-dubbed-anime/', label: 'Hindi Dubbed Anime' },
    { href: '/anime-movies/', label: 'Anime Movies' },
    { href: '/anime-status/completed/', label: 'Completed Anime' },
    { href: '/anime-status/ongoing/', label: 'Ongoing Anime' },
    { href: '/anime-status/multiple-seasons/', label: 'Multiple Seasons Anime' },
  ],
  articles: [
    { href: '/best-anime-articles-2026/', label: 'Best Anime Articles 2026' },
    { href: '/hidden-gems/', label: 'Hidden Gems' },
    { href: '/most-read-anime-articles/', label: 'Most Read Articles' },
    { href: '/trending-anime-articles/', label: 'Trending Articles' },
  ],
};

/**
 * Add real profile URLs here, e.g. { label: 'Instagram', href: 'https://instagram.com/animoro' }.
 * Nothing is rendered for an empty list so the footer never links to a profile that does not exist.
 */
export const SOCIAL_LINKS = [];

// Public pages that receive the shell, and which primary nav item is active on each.
export const SHELL_PAGES = {
  'index.html': { active: 'home' },
  'discover.html': { active: 'discover' },
  'search.html': { active: 'search' },
  'anime.html': { active: 'anime' },
  'genres.html': { active: 'genres' },
  'genre.html': { active: 'genres' },
  'recommendations.html': { active: 'recommendations' },
  'schedule.html': { active: 'schedule' },
  'upcoming-anime.html': { active: 'schedule' },
  'anime-calendar.html': { active: 'schedule' },
  'news.html': { active: 'news' },
  'blogs.html': { active: 'articles' },
  'blog.html': { active: 'articles' },
  'category.html': { active: 'articles' },
  'author.html': { active: 'articles' },
  'my-list.html': { active: 'my-list' },
  'account.html': { active: 'profile' },
  'login.html': { active: 'login' },
  'register.html': { active: 'login' },
  'manhwa.html': { active: 'manhwa' },
  'about.html': { active: '' },
  'contact.html': { active: '' },
  'privacy.html': { active: '' },
  'terms.html': { active: '' },
  'editorial-policy.html': { active: '' },
  'copyright.html': { active: '' },
};

export const ICONS = {
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-4-4"></path></svg>',
  bookmark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z"></path></svg>',
  menu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"></path></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>',
  home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1Z"></path></svg>',
  compass: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="m15.5 8.5-2 5-5 2 2-5Z"></path></svg>',
  bookOpen: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7v14"></path><path d="M3 18V5a1 1 0 0 1 1-1h4a4 4 0 0 1 4 4 4 4 0 0 1 4-4h4a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-4a4 4 0 0 0-4 2 4 4 0 0 0-4-2H4a1 1 0 0 1-1-1Z"></path></svg>',
  more: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1"></circle><circle cx="12" cy="12" r="1"></circle><circle cx="19" cy="12" r="1"></circle></svg>',
};

const esc = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function navLinks(active) {
  return PRIMARY_NAV.map(item =>
    `<a href="${item.href}" data-nav="${item.key}"${item.key === active ? ' aria-current="page"' : ''}>${esc(item.label)}</a>`
  ).join('');
}

function discoveryLinks(items) {
  return items.map(item => `<a href="${item.href}">${esc(item.label)}</a>`).join('');
}

export function renderShell({ active = '' } = {}) {
  const primaryActive = active === 'search' ? 'discover' : active;
  const header = `<div class="page-loader" id="pageLoader" aria-hidden="true" inert>
    <div class="page-loader-content">
      <img class="page-loader-logo" src="/animoro-logo.png" alt="" width="180" height="72" />
      <img class="page-loader-gif" src="/Kei%20%EC%BC%80%EC%9D%B4%20GIF.gif" alt="" width="200" height="200" fetchpriority="low" />
      <p class="page-loader-message">Preparing your anime experience<span class="page-loader-ellipsis" aria-hidden="true">...</span></p>
      <span class="page-loader-indicator" aria-hidden="true"></span>
    </div>
  </div>
  <header class="site-header" data-shell="animoro-2">
    <div class="container header-inner">
      <a href="/" class="brand" aria-label="Animoro home">
        <img src="/animoro-logo-circle.png" alt="" width="36" height="36" />
        <span class="brand-word">ANIMORO</span>
      </a>
      <nav class="main-nav" aria-label="Main navigation">${navLinks(primaryActive)}</nav>
      <div class="header-actions">
        <a href="/search.html" class="icon-btn header-search-btn" data-open-search aria-label="Search anime" title="Search">${ICONS.search}</a>
        <a href="/my-list" class="header-mylist" data-nav="my-list"${active === 'my-list' ? ' aria-current="page"' : ''}>${ICONS.bookmark}<span>My List</span></a>
        <div class="header-account-actions">
          <div class="user-menu" id="headerUserMenu">
            <a href="/login.html" class="btn btn-primary user-signin" id="headerSignInBtn">Log in</a>
          </div>
          <button class="icon-btn menu-btn" id="hamburgerBtn" type="button" aria-controls="mobileNavDrawer" aria-expanded="false" aria-label="Open menu">${ICONS.menu}</button>
        </div>
      </div>
    </div>
  </header>
  <div class="drawer-backdrop" id="mobileBackdrop"></div>
  <aside class="drawer" id="mobileNavDrawer" aria-label="Site menu" aria-hidden="true" inert>
    <div class="drawer-head">
      <a href="/" class="brand" aria-label="Animoro home"><img src="/animoro-logo-circle.png" alt="" width="36" height="36" /><span class="brand-word">ANIMORO</span></a>
      <button class="icon-btn" id="drawerCloseBtn" type="button" aria-label="Close menu">${ICONS.close}</button>
    </div>
    <nav class="drawer-nav" aria-label="Mobile navigation">${navLinks(primaryActive)}</nav>
    <section aria-labelledby="drawerDiscoveryHeading">
      <p class="drawer-label" id="drawerDiscoveryHeading">SEO Pages / Discover</p>
      <p class="drawer-sub-label">Anime Discovery</p>
      <nav class="drawer-nav" aria-label="Anime discovery">${discoveryLinks(DISCOVERY_NAV.anime)}</nav>
      <p class="drawer-sub-label">Article Discovery</p>
      <nav class="drawer-nav" aria-label="Article discovery">${discoveryLinks(DISCOVERY_NAV.articles)}</nav>
    </section>
    <p class="drawer-label">Your account</p>
    <nav class="drawer-nav" aria-label="Account">
      <a href="/my-list" data-nav="my-list"${active === 'my-list' ? ' aria-current="page"' : ''}>My List</a>
      <a href="/account.html" data-nav="profile" data-auth="signed-in" hidden>Profile</a>
      <a href="/login.html" data-nav="login" data-auth="signed-out">Log in</a>
    </nav>
  </aside>
  <nav class="bottom-nav" id="mobileBottomNav" aria-label="Quick navigation">
    <a href="/" data-nav="home"${active === 'home' ? ' aria-current="page"' : ''}>${ICONS.home}<span>Home</span></a>
    <a href="/blogs.html" data-nav="articles"${active === 'articles' ? ' aria-current="page"' : ''}>${ICONS.bookOpen}<span>Articles</span></a>
    <a href="/discover" data-nav="discover"${active === 'discover' ? ' aria-current="page"' : ''}>${ICONS.compass}<span>Discover</span></a>
    <a href="/search.html" data-nav="search" data-open-search${active === 'search' ? ' aria-current="page"' : ''}>${ICONS.search}<span>Search</span></a>
    <button type="button" id="mobileMoreNavButton" aria-controls="mobileNavDrawer" aria-expanded="false" aria-label="More navigation">${ICONS.more}<span>More</span></button>
  </nav>`;

  const social = SOCIAL_LINKS.length
    ? `<div class="footer-social">${SOCIAL_LINKS.map(link =>
      `<a class="chip chip-sm" href="${esc(link.href)}" rel="noopener me" target="_blank">${esc(link.label)}</a>`).join('')}</div>`
    : '';

  const footer = `<footer class="site-footer">
    <div class="container footer-top">
      <div class="footer-brand">
        <a href="/" class="brand" aria-label="Animoro home"><img src="/animoro-logo-circle.png" alt="" width="36" height="36" loading="lazy" /><span class="brand-word">ANIMORO</span></a>
        <p class="footer-tagline">Explore Beyond Anime.</p>
        <p>Animoro helps you find your next anime by mood, story and genre, follow what airs this week, and read news and guides from our editors.</p>
        ${social}
      </div>
      <div class="footer-col">
        <h2>Explore</h2>
        <ul>
          <li><a href="/discover">Discover</a></li>
          <li><a href="/anime-list">Anime catalogue</a></li>
          <li><a href="/collections/">Anime collections</a></li>
          <li><a href="/genres">Genres</a></li>
          <li><a href="/recommendations">Recommendations</a></li>
          <li><a href="/schedule">Schedule</a></li>
          <li><a href="/anime-calendar.html">Anime Airing Today</a></li>
          <li><a href="/upcoming-anime">Upcoming anime</a></li>
        </ul>
      </div>
      <div class="footer-col">
        <h2>Read</h2>
        <ul>
          <li><a href="/news">News</a></li>
          <li><a href="/blogs.html">Articles</a></li>
          <li><a href="/category.html?category=Guides">Guides</a></li>
          <li><a href="/category.html?category=Reviews">Reviews</a></li>
          <li><a href="/manhwa/">Comics &amp; webcomics</a></li>
        </ul>
      </div>
      <div class="footer-col">
        <h2>Animoro</h2>
        <ul>
          <li><a href="/about">About Animoro</a></li>
          <li><a href="/contact">Contact</a></li>
          <li><a href="/privacy">Privacy</a></li>
          <li><a href="/terms">Terms</a></li>
          <li><a href="/editorial-policy">Editorial policy</a></li>
          <li><a href="/copyright">Copyright &amp; DMCA</a></li>
          <li><a href="/my-list">My List</a></li>
        </ul>
      </div>
    </div>
    <div class="container footer-bottom">
      <p>&copy; <span data-year>2026</span> Animoro. Anime titles and artwork belong to their creators and studios.</p>
      <p>Made by <a href="https://softcrafta.in/">Softcrafta</a></p>
    </div>
  </footer>`;

  return { header, footer };
}

/**
 * Single source of truth for the ANIMORO 2.0 site shell.
 * Used by scripts/apply-shell.mjs (static HTML) and the shell tests.
 */

export const PRIMARY_NAV = [
  { key: 'home', href: '/', label: 'Home' },
  { key: 'discover', href: '/discover', label: 'Discover' },
  { key: 'anime', href: '/anime-list', label: 'Anime' },
  { key: 'genres', href: '/genres', label: 'Genres' },
  { key: 'recommendations', href: '/recommendations', label: 'Recommendations' },
  { key: 'schedule', href: '/schedule', label: 'Schedule' },
  { key: 'news', href: '/news', label: 'News' },
  { key: 'articles', href: '/blogs.html', label: 'Articles' },
];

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
  'manhwa.html': { active: '' },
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

const INTRO_LOADER = `<div class="intro-loader" data-intro-loader role="dialog" aria-modal="true" aria-labelledby="intro-loader-title" hidden>
  <button class="intro-loader__skip" type="button" data-intro-skip>Skip intro</button>
  <div class="intro-loader__headline" id="intro-loader-title"><span>Loading</span><strong>Animation</strong></div>
  <div class="intro-loader__signature" aria-hidden="true"><strong>ANIMORO</strong><span>Explore beyond anime.</span></div>
  <svg class="intro-loader__eyes" viewBox="0 0 720 220" aria-hidden="true">
    <defs>
      <clipPath id="intro-eye-left-clip"><path d="M66 110C128 54 251 54 324 110 251 166 128 166 66 110Z" /></clipPath>
      <clipPath id="intro-eye-right-clip"><path d="M396 110C469 54 592 54 654 110 592 166 469 166 396 110Z" /></clipPath>
      <radialGradient id="intro-iris-red" cx="38%" cy="35%">
        <stop offset="0" stop-color="#ffaaa1" /><stop offset=".58" stop-color="#f34352" /><stop offset="1" stop-color="#99142d" />
      </radialGradient>
      <radialGradient id="intro-iris-violet" cx="38%" cy="35%">
        <stop offset="0" stop-color="#ffeaff" /><stop offset=".55" stop-color="#d47cff" /><stop offset="1" stop-color="#6421ae" />
      </radialGradient>
    </defs>
    <g class="intro-loader__eye intro-loader__eye--left">
      <path class="intro-loader__sclera" d="M66 110C128 54 251 54 324 110 251 166 128 166 66 110Z" />
      <g clip-path="url(#intro-eye-left-clip)">
        <circle class="intro-loader__iris-red" cx="200" cy="110" r="39" />
        <g class="intro-loader__iris-details intro-loader__iris-details--red">
          <circle cx="200" cy="110" r="32" /><circle cx="200" cy="110" r="24" />
          <path d="M200 78c16 5 25 19 15 31-9 12-24 10-30 21-5 10 2 21 15 22 10 1 18-6 17-14-1-7-10-10-15-5" />
          <path d="M168 92l11 6m37-18 1 14m15 40-12-4m-30 16-2-13" />
        </g>
        <circle class="intro-loader__iris-violet" cx="200" cy="110" r="39" />
        <g class="intro-loader__iris-details intro-loader__iris-details--violet">
          <circle cx="200" cy="110" r="34" /><circle cx="200" cy="110" r="26" />
          <circle cx="200" cy="110" r="18" /><circle cx="200" cy="110" r="10" />
          <path d="M200 77c18 5 28 20 26 37-2 17-16 31-34 32-18 1-33-14-32-31 1-15 13-27 28-27 12 0 21 8 21 19 0 8-7 15-15 15-7 0-12-5-12-12 0-5 4-9 9-9" />
        </g>
        <circle class="intro-loader__pupil" cx="200" cy="110" r="7" />
        <circle class="intro-loader__glint" cx="195" cy="105" r="3" />
      </g>
      <path class="intro-loader__lid" d="M66 110C128 54 251 54 324 110" />
      <path class="intro-loader__lower-lid" d="M66 110C128 166 251 166 324 110" />
    </g>
    <g class="intro-loader__eye intro-loader__eye--right">
      <path class="intro-loader__sclera" d="M396 110C469 54 592 54 654 110 592 166 469 166 396 110Z" />
      <g clip-path="url(#intro-eye-right-clip)">
        <circle class="intro-loader__iris-red" cx="520" cy="110" r="39" />
        <g class="intro-loader__iris-details intro-loader__iris-details--red">
          <circle cx="520" cy="110" r="32" /><circle cx="520" cy="110" r="24" />
          <path d="M520 78c16 5 25 19 15 31-9 12-24 10-30 21-5 10 2 21 15 22 10 1 18-6 17-14-1-7-10-10-15-5" />
          <path d="M488 92l11 6m37-18 1 14m15 40-12-4m-30 16-2-13" />
        </g>
        <circle class="intro-loader__iris-violet" cx="520" cy="110" r="39" />
        <g class="intro-loader__iris-details intro-loader__iris-details--violet">
          <circle cx="520" cy="110" r="34" /><circle cx="520" cy="110" r="26" />
          <circle cx="520" cy="110" r="18" /><circle cx="520" cy="110" r="10" />
          <path d="M520 77c18 5 28 20 26 37-2 17-16 31-34 32-18 1-33-14-32-31 1-15 13-27 28-27 12 0 21 8 21 19 0 8-7 15-15 15-7 0-12-5-12-12 0-5 4-9 9-9" />
        </g>
        <circle class="intro-loader__pupil" cx="520" cy="110" r="7" />
        <circle class="intro-loader__glint" cx="515" cy="105" r="3" />
      </g>
      <path class="intro-loader__lid" d="M396 110C469 54 592 54 654 110" />
      <path class="intro-loader__lower-lid" d="M396 110C469 166 592 166 654 110" />
    </g>
  </svg>
  <p class="intro-loader__welcome" aria-live="polite">WELCOME TO ANIMORO</p>
</div>
<script type="module" src="/js/intro-loader.js"></script>`;

export function renderShell({ active = '' } = {}) {
  const primaryActive = active === 'search' ? 'discover' : active;
  const header = `<header class="site-header" data-shell="animoro-2">
    <div class="container header-inner">
      <a href="/" class="brand" aria-label="Animoro home">
        <img src="/logo-small.webp" alt="" width="36" height="36" />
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
  ${INTRO_LOADER}
  <div class="drawer-backdrop" id="mobileBackdrop"></div>
  <aside class="drawer" id="mobileNavDrawer" aria-label="Site menu" aria-hidden="true" inert>
    <div class="drawer-head">
      <a href="/" class="brand" aria-label="Animoro home"><img src="/logo-small.webp" alt="" width="36" height="36" /><span class="brand-word">ANIMORO</span></a>
      <button class="icon-btn" id="drawerCloseBtn" type="button" aria-label="Close menu">${ICONS.close}</button>
    </div>
    <nav class="drawer-nav" aria-label="Mobile navigation">${navLinks(primaryActive)}</nav>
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
        <a href="/" class="brand" aria-label="Animoro home"><img src="/logo-small.webp" alt="" width="36" height="36" loading="lazy" /><span class="brand-word">ANIMORO</span></a>
        <p class="footer-tagline">Explore Beyond Anime.</p>
        <p>Animoro helps you find your next anime by mood, story and genre, follow what airs this week, and read news and guides from our editors.</p>
        ${social}
      </div>
      <div class="footer-col">
        <h2>Explore</h2>
        <ul>
          <li><a href="/discover">Discover</a></li>
          <li><a href="/anime-list">Anime catalogue</a></li>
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
          <li><a href="/manhwa">Comics &amp; webcomics</a></li>
        </ul>
      </div>
      <div class="footer-col">
        <h2>Animoro</h2>
        <ul>
          <li><a href="/about.html">About Animoro</a></li>
          <li><a href="/contact.html">Contact</a></li>
          <li><a href="/privacy.html">Privacy</a></li>
          <li><a href="/terms">Terms</a></li>
          <li><a href="/editorial-policy.html">Editorial policy</a></li>
          <li><a href="/copyright.html">Copyright &amp; DMCA</a></li>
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

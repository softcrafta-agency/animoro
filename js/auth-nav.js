const ICON = {
  user: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 21a8 8 0 0 0-16 0m8-10a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z"/></svg>',
  list: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z"/></svg>',
  heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z"/></svg>',
  settings: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>',
  logout: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 17l5-5-5-5m5 5H3m8-9h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-8"/></svg>',
};

function createAuthControls(container) {
  container.classList.add('user-menu');
  container.id = 'headerUserMenu';
  container.innerHTML = `
    <a href="/login.html" class="btn btn-primary user-signin" id="headerSignInBtn">Log in</a>
    <div id="headerAccountActions" hidden>
      <button type="button" class="avatar-btn" id="headerAvatarButton" aria-label="Open account menu" aria-haspopup="menu" aria-expanded="false" aria-controls="headerUserDropdown">
        <img id="headerAvatarImage" alt="" width="40" height="40" hidden />
        <span id="headerAvatarFallback" aria-hidden="true">A</span>
      </button>
      <div class="menu-pop" id="headerUserDropdown" role="menu" aria-label="Account menu" hidden>
        <div class="menu-pop-head"><strong id="headerUserName">Animoro fan</strong><span id="headerUserEmail"></span></div>
        <a href="/account.html" role="menuitem">${ICON.user}<span>Profile</span></a>
        <a href="/my-list" role="menuitem">${ICON.list}<span>My List</span></a>
        <a href="/my-list?tab=favourites" role="menuitem">${ICON.heart}<span>Favourites</span></a>
        <a href="/account.html#settings" role="menuitem">${ICON.settings}<span>Account settings</span></a>
        <button type="button" id="headerLogoutBtn" class="menu-danger" role="menuitem">${ICON.logout}<span>Log out</span></button>
        <p class="menu-feedback" id="headerAuthFeedback" role="status" hidden></p>
      </div>
    </div>
  `;
}

export function initializeAuthNavigation() {
  const actions = document.querySelector('.site-header .header-actions');
  if (!actions) return;

  let container = document.getElementById('headerUserMenu');
  if (!container) {
    container = document.createElement('div');
    actions.insertBefore(container, actions.querySelector('.menu-btn'));
  }
  if (container.dataset.authNavInitialized === 'true') return;
  createAuthControls(container);
  container.dataset.authNavInitialized = 'true';

  const signInLink = container.querySelector('#headerSignInBtn');
  const accountActions = container.querySelector('#headerAccountActions');
  const avatarButton = container.querySelector('#headerAvatarButton');
  const avatarImage = container.querySelector('#headerAvatarImage');
  const avatarFallback = container.querySelector('#headerAvatarFallback');
  const dropdown = container.querySelector('#headerUserDropdown');
  const logoutButton = container.querySelector('#headerLogoutBtn');
  const feedback = container.querySelector('#headerAuthFeedback');
  const items = () => [...dropdown.querySelectorAll('[role="menuitem"]')];

  // Keep the login link pointing back to the current page.
  const here = `${window.location.pathname}${window.location.search}`;
  if (!/^\/(login|register)\.html/.test(window.location.pathname)) {
    signInLink.href = `/login.html?redirect=${encodeURIComponent(here)}`;
  }

  const setMenuOpen = (open, focusFirst = false) => {
    dropdown.hidden = !open;
    avatarButton.setAttribute('aria-expanded', String(open));
    if (open && focusFirst) items()[0]?.focus();
  };

  const setAuthenticatedUser = (user) => {
    signInLink.hidden = Boolean(user);
    accountActions.hidden = !user;
    document.querySelectorAll('[data-auth="signed-in"]').forEach(node => { node.hidden = !user; });
    document.querySelectorAll('[data-auth="signed-out"]').forEach(node => { node.hidden = Boolean(user); });
    document.documentElement.dataset.auth = user ? 'signed-in' : 'signed-out';
    setMenuOpen(false);
    if (!user) return;

    const displayName = user.displayName || user.email || 'Animoro fan';
    container.querySelector('#headerUserName').textContent = displayName;
    container.querySelector('#headerUserEmail').textContent = user.email || '';
    avatarFallback.textContent = displayName.trim().charAt(0).toUpperCase() || 'A';
    avatarImage.onerror = () => {
      avatarImage.hidden = true;
      avatarFallback.hidden = false;
    };
    if (user.photoURL) {
      avatarImage.src = user.photoURL;
      avatarImage.hidden = false;
      avatarFallback.hidden = true;
    } else {
      avatarImage.removeAttribute('src');
      avatarImage.hidden = true;
      avatarFallback.hidden = false;
    }
    avatarButton.setAttribute('aria-label', `Account menu for ${displayName}`);
  };

  avatarButton.addEventListener('click', () => setMenuOpen(dropdown.hidden));
  avatarButton.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown') { event.preventDefault(); setMenuOpen(true, true); }
  });
  dropdown.addEventListener('keydown', event => {
    const list = items();
    const index = list.indexOf(document.activeElement);
    if (event.key === 'ArrowDown') { event.preventDefault(); list[(index + 1) % list.length]?.focus(); }
    if (event.key === 'ArrowUp') { event.preventDefault(); list[(index - 1 + list.length) % list.length]?.focus(); }
  });

  document.addEventListener('click', (event) => {
    if (!container.contains(event.target)) setMenuOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !dropdown.hidden) {
      setMenuOpen(false);
      avatarButton.focus();
    }
  });

  logoutButton.addEventListener('click', async () => {
    logoutButton.disabled = true;
    feedback.hidden = true;
    try {
      const { logoutUser } = await import('./auth-session.js');
      await logoutUser();
      setMenuOpen(false);
    } catch (error) {
      console.error('Logout failed:', error);
      feedback.textContent = 'Could not log out. Try again.';
      feedback.hidden = false;
    } finally {
      logoutButton.disabled = false;
    }
  });

  void import('./auth-session.js').then(({ watchAuthState }) => {
    watchAuthState((user) => setAuthenticatedUser(user));
  }).catch(error => {
    console.warn('Account state could not be loaded.', error);
  });
}

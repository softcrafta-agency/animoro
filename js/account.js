/** /account.html (and /profile) — profile, local settings and security actions. Logic unchanged from the previous inline script. */
import { setupMobileNav } from './ui.js';
import { auth } from './auth-init.js';
import { logoutUser, requestPasswordReset, sendVerificationEmail, updateUserProfile, watchAuthState } from './auth.js';
import { readFavorites, readUserList } from './my-list.js';

const $ = id => document.getElementById(id);
const PREF_MOTION = 'animoro_pref_reduced_motion';
let statsRequest = 0;

function setStatus(message, type = 'error') {
  const status = $('accountStatus');
  status.hidden = false;
  status.textContent = message;
  status.className = `form-feedback ${type === 'success' ? 'success' : 'error'}`;
  status.setAttribute('role', type === 'success' ? 'status' : 'alert');
}

async function renderUser(user) {
  if (!user) {
    window.location.href = `/login.html?redirect=${encodeURIComponent('/account.html')}`;
    return;
  }
  const name = user.displayName || 'Animoro Fan';
  const avatar = $('accountAvatar');
  avatar.textContent = '';
  if (/^https:\/\//.test(user.photoURL || '')) {
    const img = document.createElement('img');
    Object.assign(img, { src: user.photoURL, alt: '', width: 64, height: 64, referrerPolicy: 'no-referrer' });
    avatar.append(img);
  } else {
    avatar.textContent = (name || user.email || 'A').charAt(0).toUpperCase();
  }
  $('accountName').textContent = name;
  $('accountEmail').textContent = `${user.email || 'No email on file'}${user.emailVerified ? ' · verified' : ''}`;
  $('displayNameInput').value = name;
  const request = ++statsRequest;
  $('accountStats').textContent = 'Loading your library…';
  try {
    const [list, favourites] = await Promise.all([readUserList(user), readFavorites(user)]);
    if (request !== statsRequest) return;
    $('accountStats').replaceChildren(...[
      ['Saved Anime', list.filter(item => item.kind !== 'comic').length],
      ['Favourite Items', favourites.length],
    ].map(([label, value]) => {
      const stat = document.createElement('div');
      const count = document.createElement('strong');
      const caption = document.createElement('span');
      count.textContent = Number(value).toLocaleString();
      caption.textContent = label;
      stat.append(count, caption);
      return stat;
    }));
  } catch (error) {
    if (request !== statsRequest) return;
    console.error('Could not load account library statistics.', error);
    $('accountStats').textContent = 'Library statistics are unavailable.';
  }
  $('verifyEmailBtn').hidden = Boolean(user.emailVerified);
}

function setupSettings() {
  const motion = $('prefReducedMotion');
  try { motion.checked = localStorage.getItem(PREF_MOTION) === '1'; } catch { /* storage unavailable */ }
  motion.addEventListener('change', () => {
    try { localStorage.setItem(PREF_MOTION, motion.checked ? '1' : '0'); } catch { /* ignore */ }
    document.documentElement.classList.toggle('reduce-motion', motion.checked);
    setStatus(motion.checked ? 'Motion reduced on this device.' : 'Motion restored on this device.', 'success');
  });
  $('prefTimezone').textContent = Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, ' ');
  $('prefShowTimes').disabled = true;
  $('prefShowTimes').closest('label').title = 'Broadcast times are always converted to your time zone.';
}

function syncNav() {
  const links = [...document.querySelectorAll('.account-nav a[href^="#"]')];
  const update = () => links.forEach(link => link.setAttribute('aria-current', String(link.getAttribute('href') === (window.location.hash || '#profile'))));
  window.addEventListener('hashchange', update);
  update();
}

setupMobileNav();
setupSettings();
syncNav();
watchAuthState(renderUser);

$('verifyEmailBtn').addEventListener('click', async () => {
  try { await sendVerificationEmail(); setStatus('Verification email sent.', 'success'); }
  catch (error) { setStatus(error?.message || 'The verification email could not be sent.'); }
});
$('resetPasswordBtn').addEventListener('click', async () => {
  try {
    const email = auth?.currentUser?.email;
    if (!email) { setStatus('This account has no email address.'); return; }
    await requestPasswordReset(email);
    setStatus(`Password reset link sent to ${email}.`, 'success');
  } catch (error) { setStatus(error?.message || 'The reset email could not be sent.'); }
});
$('saveDisplayNameBtn').addEventListener('click', async () => {
  try {
    const value = $('displayNameInput').value.trim();
    await updateUserProfile({ displayName: value || auth.currentUser.displayName || 'Animoro Fan' });
    setStatus('Display name saved.', 'success');
    renderUser(auth.currentUser);
  } catch (error) { setStatus(error?.message || 'Your profile could not be updated.'); }
});
$('logoutBtn').addEventListener('click', async () => {
  try { await logoutUser(); window.location.href = '/login.html'; }
  catch (error) { setStatus(error?.message || 'Log out failed. Try again.'); }
});
$('deleteAccountBtn').addEventListener('click', async () => {
  if (!window.confirm('This permanently deletes your Animoro account. Continue?')) return;
  try {
    const user = auth?.currentUser;
    if (!user) { window.location.href = '/login.html'; return; }
    await user.delete();
    setStatus('Your account was deleted.', 'success');
    setTimeout(() => { window.location.href = '/'; }, 1200);
  } catch (error) {
    setStatus(error?.code === 'auth/requires-recent-login'
      ? 'For security, log out and log back in before deleting your account.'
      : (error?.message || 'Your account could not be deleted.'));
  }
});

import { getCountdownParts, getNextBroadcastInstant } from './anime-release-calendar.js';

const COUNTDOWN_UNITS = [
  ['days', 'DAYS'],
  ['hours', 'HOURS'],
  ['minutes', 'MINUTES'],
  ['seconds', 'SECONDS'],
];
const DEFAULT_BROADCAST_TIMEZONE = 'Asia/Kolkata';

function createTextElement(tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function setCountdownParts(countdown, releaseInstant, now) {
  const parts = getCountdownParts(releaseInstant - now);
  for (const [unit, value] of Object.entries(parts)) {
    const number = countdown.querySelector(`[data-countdown-unit="${unit}"] .broadcast-countdown-value`);
    const nextValue = String(value).padStart(2, '0');
    if (!number || number.textContent === nextValue) continue;

    number.textContent = nextValue;
    if (unit === 'seconds') {
      number.classList.remove('is-ticking');
      void number.offsetWidth;
      number.classList.add('is-ticking');
    }
  }
}

function markUnavailable(countdown) {
  countdown.closest('.schedule-broadcast-countdown')
    ?.replaceChildren(createTextElement('p', 'broadcast-countdown-unavailable', 'Broadcast time unavailable'));
}

export function createBroadcastCountdown(broadcast, now = Date.now()) {
  const wrapper = createTextElement('div', 'schedule-broadcast-countdown');
  const timezone = typeof broadcast?.timezone === 'string' && broadcast.timezone.trim()
    ? broadcast.timezone.trim()
    : DEFAULT_BROADCAST_TIMEZONE;
  const releaseInstant = getNextBroadcastInstant(
    broadcast ? { ...broadcast, timezone } : null,
    now,
    DEFAULT_BROADCAST_TIMEZONE
  );
  if (releaseInstant === null) {
    wrapper.append(createTextElement('p', 'broadcast-countdown-unavailable', 'Broadcast time unavailable'));
    return wrapper;
  }

  const countdown = createTextElement('div', 'broadcast-countdown');
  countdown.dataset.broadcastCountdown = '';
  countdown.dataset.broadcastDay = broadcast.day;
  countdown.dataset.broadcastTime = broadcast.time;
  countdown.dataset.broadcastTimezone = timezone;
  countdown.dataset.nextBroadcastInstant = String(releaseInstant);
  countdown.append(createTextElement('p', 'broadcast-countdown-status', 'NEXT BROADCAST IN'));

  const units = createTextElement('div', 'broadcast-countdown-units');
  units.setAttribute('role', 'timer');
  units.setAttribute('aria-live', 'off');
  units.setAttribute('aria-label', 'Time until next weekly broadcast');
  for (const [unit, label] of COUNTDOWN_UNITS) {
    const box = createTextElement('div', 'broadcast-countdown-unit');
    box.dataset.countdownUnit = unit;
    box.append(
      createTextElement('span', 'broadcast-countdown-value', '00'),
      createTextElement('span', 'broadcast-countdown-label', label)
    );
    units.append(box);
  }
  countdown.append(units);
  wrapper.append(countdown);
  setCountdownParts(countdown, releaseInstant, now);
  return wrapper;
}

export function updateBroadcastCountdowns(root = document, now = Date.now()) {
  if (root.hidden) return;

  root.querySelectorAll('[data-broadcast-countdown]').forEach(countdown => {
    let releaseInstant = Number(countdown.dataset.nextBroadcastInstant);
    if (!Number.isFinite(releaseInstant)) {
      markUnavailable(countdown);
      return;
    }

    if (releaseInstant <= now) {
      releaseInstant = getNextBroadcastInstant({
        day: countdown.dataset.broadcastDay,
        time: countdown.dataset.broadcastTime,
        timezone: countdown.dataset.broadcastTimezone,
      }, now);
      if (releaseInstant === null) {
        markUnavailable(countdown);
        return;
      }
      countdown.dataset.nextBroadcastInstant = String(releaseInstant);
    }
    setCountdownParts(countdown, releaseInstant, now);
  });
}

import {
  getCountdownParts,
  getEpisodeCountdownState,
  getReleaseInstant,
  isValidReleaseSchedule,
  formatCalendarDate,
} from './anime-release-calendar.js';

const COUNTDOWN_UNITS = [
  ['days', 'DAYS'],
  ['hours', 'HOURS'],
  ['minutes', 'MINUTES'],
  ['seconds', 'SECONDS'],
];

function normalizedTitle(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en') : '';
}

export function findEpisodeScheduleForAnime(anime, records) {
  if (!anime || !Array.isArray(records)) return null;

  const malId = Number(anime.malId);
  const hasMalId = Number.isInteger(malId) && malId > 0;
  if (hasMalId) {
    const idMatches = records.filter(record => Number(record?.malId) === malId);
    if (idMatches.length === 1) return idMatches[0];
    if (idMatches.length > 1) return null;
  }

  const title = normalizedTitle(anime.title);
  if (!title) return null;
  const titleMatches = records.filter(record => normalizedTitle(record?.title) === title);
  if (titleMatches.length !== 1) return null;
  const recordMalId = Number(titleMatches[0]?.malId);
  const recordHasMalId = Number.isInteger(recordMalId) && recordMalId > 0;
  return hasMalId && recordHasMalId ? null : titleMatches[0];
}

function createTextElement(tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function getEpisodeNumber(schedule) {
  for (const candidate of [schedule.episodeNumber, schedule.nextEpisode]) {
    const value = Number(candidate);
    if (Number.isInteger(value) && value > 0) return value;
  }
  return null;
}

function getStatusText(state) {
  return {
    upcoming: 'NEXT EPISODE IN',
    releasing: 'Airing Now',
    released: 'Episode Aired',
    cancelled: 'Episode Cancelled',
    unknown: 'Episode schedule unavailable',
  }[state] || 'Episode schedule unavailable';
}

function setCountdownState(countdown, now = Date.now()) {
  const releaseInstant = Number(countdown.dataset.releaseInstant);
  const state = getEpisodeCountdownState(
    releaseInstant,
    countdown.dataset.releaseStatus,
    now,
    Number(countdown.dataset.durationMinutes) || 0
  );
  countdown.dataset.state = state;
  countdown.querySelector('.schedule-countdown-status').textContent = getStatusText(state);
  const units = countdown.querySelector('.episode-countdown-units');
  units.hidden = state !== 'upcoming';
  if (state !== 'upcoming') return;

  const parts = getCountdownParts(releaseInstant - now);
  for (const [unit, value] of Object.entries(parts)) {
    const number = countdown.querySelector(`[data-countdown-unit="${unit}"] .episode-countdown-value`);
    const nextValue = String(value).padStart(2, '0');
    if (number && number.textContent !== nextValue) {
      number.textContent = nextValue;
      if (unit === 'seconds') {
        number.classList.remove('is-ticking');
        void number.offsetWidth;
        number.classList.add('is-ticking');
      }
    }
  }
}

export function createEpisodeCountdown(anime, schedule, now = Date.now()) {
  const wrapper = createTextElement('div', 'schedule-episode-countdown');
  if (!schedule || !isValidReleaseSchedule(schedule)) {
    wrapper.append(createTextElement('p', 'schedule-countdown-unavailable', 'Episode schedule unavailable'));
    return wrapper;
  }

  const releaseInstant = getReleaseInstant(schedule);
  if (releaseInstant === null) {
    wrapper.append(createTextElement('p', 'schedule-countdown-unavailable', 'Episode schedule unavailable'));
    return wrapper;
  }

  const countdown = createTextElement('div', 'episode-countdown');
  countdown.dataset.episodeCountdown = '';
  countdown.dataset.releaseInstant = String(releaseInstant);
  countdown.dataset.releaseStatus = schedule.episodeReleaseStatus;
  const durationMinutes = Number(schedule.episodeDurationMinutes);
  if (Number.isFinite(durationMinutes) && durationMinutes > 0) {
    countdown.dataset.durationMinutes = String(durationMinutes);
  }
  countdown.append(createTextElement('p', 'schedule-countdown-status', ''));

  const episodeNumber = getEpisodeNumber(schedule);
  if (episodeNumber) {
    countdown.append(createTextElement('p', 'schedule-countdown-episode', `Episode ${episodeNumber}`));
  }
  const dateLabel = formatCalendarDate(new Date(releaseInstant), 'Asia/Kolkata', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
  countdown.append(createTextElement('p', 'schedule-countdown-time', dateLabel));

  const units = createTextElement('div', 'episode-countdown-units');
  units.setAttribute('role', 'timer');
  units.setAttribute('aria-live', 'off');
  units.setAttribute('aria-label', `Time until ${anime?.title || 'anime'} episode ${episodeNumber || ''}`.trim());
  for (const [unit, label] of COUNTDOWN_UNITS) {
    const box = createTextElement('div', 'episode-countdown-unit');
    box.dataset.countdownUnit = unit;
    box.append(
      createTextElement('span', 'episode-countdown-value', '00'),
      createTextElement('span', 'episode-countdown-label', label)
    );
    units.append(box);
  }
  countdown.append(units);
  wrapper.append(countdown);
  setCountdownState(countdown, now);
  return wrapper;
}

export function updateEpisodeCountdowns(root = document, now = Date.now()) {
  if (root.hidden) return;
  root.querySelectorAll('[data-episode-countdown][data-release-instant]').forEach(countdown => {
    setCountdownState(countdown, now);
  });
}

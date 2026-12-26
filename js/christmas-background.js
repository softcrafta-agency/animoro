const TIME_ZONE = 'Asia/Kolkata';
const CHRISTMAS_START = '2026-12-24';
const CHRISTMAS_END = '2026-12-31';

const SLEIGHS = `
  <div class="christmas-sleighs" aria-hidden="true">
    <div class="christmas-sleigh"><span class="christmas-sleigh-trail"></span><img src="/assets/images/christmas-sleigh.svg" alt="" width="700" height="180" fetchpriority="low" /></div>
    <div class="christmas-sleigh"><span class="christmas-sleigh-trail"></span><img src="/assets/images/christmas-sleigh.svg" alt="" width="700" height="180" fetchpriority="low" /></div>
    <div class="christmas-sleigh"><span class="christmas-sleigh-trail"></span><img src="/assets/images/christmas-sleigh.svg" alt="" width="700" height="180" fetchpriority="low" /></div>
    <div class="christmas-sleigh"><span class="christmas-sleigh-trail"></span><img src="/assets/images/christmas-sleigh.svg" alt="" width="700" height="180" fetchpriority="low" /></div>
  </div>
`;

export function getIndiaDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function isChristmasAnimationDate(date) {
  return date >= CHRISTMAS_START && date <= CHRISTMAS_END;
}

function millisecondsUntilIndiaMidnight(date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, Number(part.value)]));
  const secondsToday = values.hour * 3600 + values.minute * 60 + values.second;
  return (86400 - secondsToday) * 1000 - date.getMilliseconds();
}

export function initializeChristmasBackground(
  documentRef = document,
  windowRef = window,
  nowProvider = () => new Date(),
) {
  let background = null;

  function update() {
    const now = nowProvider();
    const indiaDate = getIndiaDate(now);

    if (isChristmasAnimationDate(indiaDate)) {
      if (!background) {
        background = documentRef.createElement('div');
        background.className = 'christmas-background';
        background.setAttribute('aria-hidden', 'true');
        background.innerHTML = SLEIGHS;
        documentRef.body.prepend(background);
      }
    } else if (background) {
      background.remove();
      background = null;
    }

    if (indiaDate.startsWith('2026-12')) {
      windowRef.setTimeout(update, millisecondsUntilIndiaMidnight(now));
    }
  }

  update();
}

if (typeof document !== 'undefined') {
  initializeChristmasBackground();
}

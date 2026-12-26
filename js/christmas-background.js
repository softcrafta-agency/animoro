import {
  getIndiaDate,
  isChristmasAnimationDate,
  millisecondsUntilIndiaMidnight,
} from './christmas-season.js';

export { getIndiaDate, isChristmasAnimationDate } from './christmas-season.js';

const SLEIGHS = `
  <div class="christmas-sleigh"><span class="christmas-sleigh-trail"></span><img src="/assets/images/christmas-sleigh.webp" alt="" width="995" height="307" fetchpriority="low" /></div>
  <div class="christmas-sleigh"><span class="christmas-sleigh-trail"></span><img src="/assets/images/christmas-sleigh.webp" alt="" width="995" height="307" fetchpriority="low" /></div>
  <div class="christmas-sleigh"><span class="christmas-sleigh-trail"></span><img src="/assets/images/christmas-sleigh.webp" alt="" width="995" height="307" fetchpriority="low" /></div>
  <div class="christmas-sleigh"><span class="christmas-sleigh-trail"></span><img src="/assets/images/christmas-sleigh.webp" alt="" width="995" height="307" fetchpriority="low" /></div>
`;

export function initializeChristmasBackground(
  documentRef = document,
  windowRef = window,
  nowProvider = () => new Date(),
) {
  let background = null;
  let sleighs = null;
  let visibilityHandler = null;

  function update() {
    const now = nowProvider();
    const indiaDate = getIndiaDate(now);

    if (isChristmasAnimationDate(indiaDate)) {
      if (!background) {
        background = documentRef.createElement('div');
        background.className = 'christmas-background';
        background.setAttribute('aria-hidden', 'true');
        documentRef.body.prepend(background);
      }
      if (!sleighs) {
        const hero = documentRef.querySelector('.hero');
        if (hero) {
          sleighs = documentRef.createElement('div');
          sleighs.className = 'christmas-sleighs';
          sleighs.setAttribute('aria-hidden', 'true');
          sleighs.innerHTML = SLEIGHS;
          hero.append(sleighs);
        }
      }
      if (background && sleighs && !visibilityHandler) {
        visibilityHandler = () => {
          const paused = documentRef.hidden;
          background.classList.toggle('is-paused', paused);
          sleighs.classList.toggle('is-paused', paused);
        };
        documentRef.addEventListener('visibilitychange', visibilityHandler);
        visibilityHandler();
      }
    } else {
      background?.remove();
      sleighs?.remove();
      if (visibilityHandler) {
        documentRef.removeEventListener('visibilitychange', visibilityHandler);
      }
      background = null;
      sleighs = null;
      visibilityHandler = null;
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

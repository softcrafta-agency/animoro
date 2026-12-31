import {
  getIndiaDate,
  isChristmasAnimationDate,
  millisecondsUntilIndiaMidnight,
} from './christmas-season.js';

export { getIndiaDate, isChristmasAnimationDate } from './christmas-season.js';

export function initializeChristmasBackground(
  documentRef = globalThis.document,
  windowRef = globalThis.window,
  nowProvider = () => new Date(),
) {
  documentRef.querySelectorAll('.christmas-background, .christmas-sleighs')
    .forEach(element => element.remove());
}

if (typeof document !== 'undefined') {
  initializeChristmasBackground();
}

const STORAGE_KEY = 'animoro-intro-seen';
const MAX_INTRO_MS = 11_000;
const EXIT_TRANSITION_MS = 550;

const root = document.documentElement;
const loader = document.querySelector('[data-intro-loader]');
if (loader && root.classList.contains('intro-pending')) {
  window.clearTimeout(window.__animoroIntroFallbackTimer);
  delete window.__animoroIntroFallbackTimer;
  const skipButton = loader.querySelector('[data-intro-skip]');
  const returnFocus = document.activeElement;
  const bodyOverflow = document.body.style.overflow;
  const inertSiblings = [...document.body.children]
    .filter(element => element !== loader)
    .map(element => ({ element, wasInert: element.inert }));
  const timers = [];
  let pageReady = document.readyState === 'complete';
  let sequenceComplete = false;
  let finished = false;

  const restorePage = () => {
    document.body.style.overflow = bodyOverflow;
    inertSiblings.forEach(({ element, wasInert }) => { element.inert = wasInert; });
    returnFocus?.focus?.();
  };

  const removeListeners = () => {
    skipButton.removeEventListener('click', skipIntro);
    document.removeEventListener('keydown', onKeydown);
    document.removeEventListener('focusin', onFocusIn);
    window.removeEventListener('load', onPageLoad);
  };

  const finishIntro = (immediate = false) => {
    if (finished) return;
    finished = true;
    timers.forEach(window.clearTimeout);
    removeListeners();
    root.classList.remove('intro-pending');
    loader.classList.remove('is-playing', 'is-red', 'is-purple', 'is-welcome', 'is-blinking');

    if (immediate) {
      loader.hidden = true;
      loader.classList.remove('is-exiting');
      restorePage();
      return;
    }

    loader.classList.add('is-exiting');
    timers.push(window.setTimeout(() => {
      loader.hidden = true;
      loader.classList.remove('is-exiting');
      restorePage();
    }, EXIT_TRANSITION_MS));
  };

  function skipIntro() {
    finishIntro(true);
  }

  function onKeydown(event) {
    if (event.key === 'Escape') skipIntro();
    else if (event.key === 'Tab') {
      event.preventDefault();
      skipButton.focus();
    }
  }

  function onFocusIn(event) {
    if (!loader.contains(event.target)) skipButton.focus();
  }

  function onPageLoad() {
    pageReady = true;
    if (sequenceComplete) finishIntro();
  }

  const at = (delay, callback) => timers.push(window.setTimeout(callback, delay));

  try {
    window.sessionStorage.setItem(STORAGE_KEY, '1');
  } catch (error) {
    console.warn('Cinematic intro could not save its session state.', error);
  }

  loader.hidden = false;
  loader.classList.add('is-playing');
  document.body.style.overflow = 'hidden';
  inertSiblings.forEach(({ element }) => { element.inert = true; });
  skipButton.focus();
  skipButton.addEventListener('click', skipIntro);
  document.addEventListener('keydown', onKeydown);
  document.addEventListener('focusin', onFocusIn);

  if (!pageReady) window.addEventListener('load', onPageLoad);
  at(1450, () => loader.classList.add('is-red'));
  at(3550, () => loader.classList.add('is-purple'));
  at(5350, () => {
    loader.classList.add('is-blinking');
    at(260, () => loader.classList.remove('is-blinking'));
  });
  at(6400, () => loader.classList.add('is-welcome'));
  at(8650, () => {
    sequenceComplete = true;
    if (pageReady) finishIntro();
  });
  at(MAX_INTRO_MS, () => finishIntro());
}
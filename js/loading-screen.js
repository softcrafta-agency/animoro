const loader = document.getElementById('pageLoader');

if (loader) {
  const root = document.documentElement;
  let finished = false;
  let fallbackTimer;
  let removalTimer;

  const removeLoader = () => {
    loader.removeEventListener('transitionend', onTransitionEnd);
    window.clearTimeout(removalTimer);
    loader.remove();
  };

  const onTransitionEnd = event => {
    if (event.target === loader && event.propertyName === 'opacity') removeLoader();
  };

  const finishLoading = () => {
    if (finished) return;
    finished = true;
    window.clearTimeout(fallbackTimer);
    document.removeEventListener('DOMContentLoaded', finishLoading);
    root.classList.remove('is-loading');
    loader.inert = true;
    loader.addEventListener('transitionend', onTransitionEnd);
    removalTimer = window.setTimeout(removeLoader, 450);
  };

  root.classList.add('is-loading');
  fallbackTimer = window.setTimeout(finishLoading, 5000);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', finishLoading, { once: true });
  } else {
    finishLoading();
  }
}

const loader = document.getElementById('pageLoader');

if (loader) {
  const root = document.documentElement;
  const isHomePage = window.location.pathname === '/' || window.location.pathname === '/index.html';
  const minimumVisibleTime = isHomePage ? 0 : 900;
  const loadingStartedAt = Date.now();
  let finished = false;
  let fallbackTimer;
  let finishTimer;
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
    if (finished || finishTimer !== undefined) return;
    const remainingTime = Math.max(0, minimumVisibleTime - (Date.now() - loadingStartedAt));
    finishTimer = window.setTimeout(() => {
      finished = true;
      window.clearTimeout(fallbackTimer);
      document.removeEventListener('DOMContentLoaded', finishLoading);
      root.classList.remove('is-loading');
      loader.inert = true;
      loader.addEventListener('transitionend', onTransitionEnd);
      removalTimer = window.setTimeout(removeLoader, 450);
    }, remainingTime);
  };

  root.classList.add('is-loading');
  fallbackTimer = window.setTimeout(finishLoading, 5000);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', finishLoading, { once: true });
  } else {
    finishLoading();
  }
}

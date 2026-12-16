const loader = document.getElementById('pageLoader');

if (loader) {
  const LOADER_HANDOFF_KEY = 'animoro:detail-loader';
  const DETAIL_PATH_PATTERN = /^\/(?:anime(?:\.html)?|blog(?:\.html)?|upcoming-anime(?:\.html)?)\/[^/]+\/?$/;
  const root = document.documentElement;
  const minimumVisibleTime = 400;
  let loadingStartedAt = 0;
  let contentReady = false;
  let documentReady = document.readyState !== 'loading';
  let finished = false;
  let finishTimer;
  let removalTimer;

  const showLoader = () => {
    if (root.classList.contains('is-loading')) return;
    loadingStartedAt = Date.now();
    contentReady = false;
    finished = false;
    loader.inert = false;
    loader.setAttribute('aria-hidden', 'false');
    root.classList.add('is-loading');
  };

  const removeLoader = () => {
    loader.removeEventListener('transitionend', onTransitionEnd);
    window.clearTimeout(removalTimer);
    loader.remove();
  };

  const onTransitionEnd = event => {
    if (event.target === loader && event.propertyName === 'opacity') removeLoader();
  };

  const finishLoading = () => {
    if (finished || finishTimer !== undefined || !contentReady || !documentReady) return;
    const remainingTime = Math.max(0, minimumVisibleTime - (Date.now() - loadingStartedAt));
    finishTimer = window.setTimeout(() => {
      finished = true;
      document.removeEventListener('DOMContentLoaded', onDocumentReady);
      window.removeEventListener('animoro:page-ready', onPageReady);
      root.classList.remove('is-loading');
      loader.inert = true;
      loader.setAttribute('aria-hidden', 'true');
      loader.addEventListener('transitionend', onTransitionEnd);
      removalTimer = window.setTimeout(removeLoader, 450);
    }, remainingTime);
  };

  const onDocumentReady = () => {
    documentReady = true;
    finishLoading();
  };

  const onPageReady = () => {
    contentReady = true;
    finishLoading();
  };

  const isDetailCardLink = link => {
    if (!link.closest('.poster-card, .anime-card, .wide-card, .article-card, .side-story')) return false;
    const destination = new URL(link.href, window.location.href);
    return destination.origin === window.location.origin && DETAIL_PATH_PATTERN.test(destination.pathname);
  };

  try {
    const handoffPath = window.sessionStorage.getItem(LOADER_HANDOFF_KEY);
    window.sessionStorage.removeItem(LOADER_HANDOFF_KEY);
    if (handoffPath === window.location.pathname && DETAIL_PATH_PATTERN.test(handoffPath)) showLoader();
  } catch (error) {
    console.error('Could not read the detail loading state from session storage.', error);
  }

  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest?.('a[href]');
    if (!link || link.target && link.target !== '_self' || link.hasAttribute('download')) return;

    try {
      if (!isDetailCardLink(link)) return;
      const destination = new URL(link.href, window.location.href);
      window.sessionStorage.setItem(LOADER_HANDOFF_KEY, destination.pathname);
      showLoader();
    } catch (error) {
      console.error('Could not prepare the detail loading state.', error);
    }
  });

  window.addEventListener('animoro:page-ready', onPageReady, { once: true });
  window.addEventListener('pageshow', event => {
    if (!event.persisted || !root.classList.contains('is-loading')) return;
    root.classList.remove('is-loading');
    loader.inert = true;
    loader.setAttribute('aria-hidden', 'true');
    try {
      window.sessionStorage.removeItem(LOADER_HANDOFF_KEY);
    } catch (error) {
      console.error('Could not clear the detail loading state from session storage.', error);
    }
  });
  if (documentReady) finishLoading();
  else document.addEventListener('DOMContentLoaded', onDocumentReady, { once: true });
}

const loader = document.getElementById('pageLoader');

if (loader) {
  const pathname = window.location.pathname;
  const isDiscoverPage = ['/discover', '/discover/', '/discover.html'].includes(pathname);
  const articleMatch = pathname.match(/^\/blog(?:\.html)?\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/);
  const isArticlePage = Boolean(articleMatch && articleMatch[1].length <= 200);

  if (isDiscoverPage || isArticlePage) {
    const root = document.documentElement;
    const minimumVisibleTime = 800;
    const loadingStartedAt = Date.now();
    let contentReady = false;
    let documentReady = document.readyState !== 'loading';
    let finished = false;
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
      if (finished || finishTimer !== undefined || !contentReady || !documentReady) return;
      const remainingTime = Math.max(0, minimumVisibleTime - (Date.now() - loadingStartedAt));
      finishTimer = window.setTimeout(() => {
        finished = true;
        document.removeEventListener('DOMContentLoaded', onDocumentReady);
        window.removeEventListener('animoro:page-ready', onPageReady);
        root.classList.remove('is-loading');
        loader.inert = true;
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

    root.classList.add('is-loading');
    window.addEventListener('animoro:page-ready', onPageReady, { once: true });

    if (documentReady) finishLoading();
    else document.addEventListener('DOMContentLoaded', onDocumentReady, { once: true });
  }
}

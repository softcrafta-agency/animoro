const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function linearize(channel) {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance([red, green, blue]) {
  return 0.2126 * linearize(red) + 0.7152 * linearize(green) + 0.0722 * linearize(blue);
}

export function contrastRatio(foreground, background) {
  const first = Array.isArray(foreground) ? foreground : parseColor(foreground);
  const second = Array.isArray(background) ? background : parseColor(background);
  if (!first || !second) return null;
  const luminances = [relativeLuminance(first), relativeLuminance(second)].sort((a, b) => b - a);
  return (luminances[0] + 0.05) / (luminances[1] + 0.05);
}

function rgbToHsl([red, green, blue]) {
  const r = red / 255;
  const g = green / 255;
  const b = blue / 255;
  const maximum = Math.max(r, g, b);
  const minimum = Math.min(r, g, b);
  const delta = maximum - minimum;
  let hue = 0;

  if (delta) {
    if (maximum === r) hue = ((g - b) / delta) % 6;
    else if (maximum === g) hue = (b - r) / delta + 2;
    else hue = (r - g) / delta + 4;
    hue = (hue * 60 + 360) % 360;
  }

  const lightness = (maximum + minimum) / 2;
  const saturation = delta ? delta / (1 - Math.abs(2 * lightness - 1)) : 0;
  return [hue, saturation, lightness];
}

function hslColor(hue, saturation, lightness) {
  const h = ((hue % 360) + 360) % 360;
  const s = clamp(saturation, 0, 1);
  const l = clamp(lightness, 0, 1);
  const chroma = (1 - Math.abs(2 * l - 1)) * s;
  const x = chroma * (1 - Math.abs((h / 60) % 2 - 1));
  const match = l - chroma / 2;
  let channels;

  if (h < 60) channels = [chroma, x, 0];
  else if (h < 120) channels = [x, chroma, 0];
  else if (h < 180) channels = [0, chroma, x];
  else if (h < 240) channels = [0, x, chroma];
  else if (h < 300) channels = [x, 0, chroma];
  else channels = [chroma, 0, x];

  return `rgb(${channels.map(channel => Math.round((channel + match) * 255)).join(', ')})`;
}

export function analyzeColors(colors) {
  const pixels = colors.filter(color =>
    Array.isArray(color) && color.length >= 3 &&
    color.slice(0, 3).every(channel => Number.isFinite(channel)) &&
    (color.length < 4 || color[3] > 200),
  );
  if (!pixels.length) return null;

  const histogram = new Map();
  let luminanceTotal = 0;
  let saturationTotal = 0;
  let darkest = 1;
  let brightest = 0;

  for (const color of pixels) {
    const rgb = color.slice(0, 3).map(channel => clamp(channel, 0, 255));
    const luminance = relativeLuminance(rgb);
    const saturation = rgbToHsl(rgb)[1];
    const bucket = rgb.map(channel => Math.min(15, Math.floor(channel / 16))).join(',');
    const current = histogram.get(bucket) || { count: 0, red: 0, green: 0, blue: 0 };
    current.count += 1;
    current.red += rgb[0];
    current.green += rgb[1];
    current.blue += rgb[2];
    histogram.set(bucket, current);
    luminanceTotal += luminance;
    saturationTotal += saturation;
    darkest = Math.min(darkest, luminance);
    brightest = Math.max(brightest, luminance);
  }

  const dominantBucket = [...histogram.values()].reduce((largest, current) =>
    current.count > largest.count ? current : largest,
  );
  const dominant = [
    dominantBucket.red / dominantBucket.count,
    dominantBucket.green / dominantBucket.count,
    dominantBucket.blue / dominantBucket.count,
  ];
  const luminance = luminanceTotal / pixels.length;
  const saturation = saturationTotal / pixels.length;

  return {
    dominant,
    hue: rgbToHsl(dominant)[0],
    luminance,
    saturation,
    range: brightest - darkest,
    mode: luminance > 0.52 ? 'light' : 'dark',
    colorful: saturation > 0.38,
    mixed: brightest - darkest > 0.38,
  };
}

export function createAdaptivePalette(analysis) {
  const hue = analysis.saturation > 0.08 ? analysis.hue : 350;
  const lightMode = analysis.mode === 'light';
  const foreground = hslColor(hue, 0.24, lightMode ? 0.12 : 0.97);
  const muted = hslColor(hue, 0.16, lightMode ? 0.24 : 0.87);
  const accent = hslColor((hue + (lightMode ? 12 : 24)) % 360, 0.68, lightMode ? 0.34 : 0.72);
  const base = lightMode ? '250, 248, 252' : '8, 10, 16';
  const strength = analysis.colorful ? 0.96 : analysis.mixed ? 0.93 : 0.88;
  const hueTint = `${Math.round(hue)} ${analysis.saturation > 0.25 ? 48 : 24}% ${lightMode ? 78 : 28}%`;

  return {
    mode: analysis.mode,
    foreground,
    muted,
    accent,
    panel: lightMode ? 'rgba(250, 248, 252, 0.92)' : 'rgba(12, 14, 22, 0.88)',
    border: lightMode ? 'rgba(35, 28, 48, 0.22)' : 'rgba(248, 244, 255, 0.24)',
    navSurface: lightMode ? 'rgba(250, 248, 252, 0.94)' : 'rgba(8, 10, 16, 0.9)',
    overlay: `linear-gradient(90deg, rgba(${base}, ${strength}) 0%, rgba(${base}, ${strength - 0.04}) 36%, rgba(${base}, 0.68) 56%, rgba(${base}, 0.12) 100%), linear-gradient(0deg, var(--void) 0%, rgba(${base}, 0) 36%), radial-gradient(60% 60% at 20% 40%, hsla(${hueTint} / 0.13), transparent 70%)`,
    mobileOverlay: `linear-gradient(180deg, rgba(${base}, 0.68) 0%, rgba(${base}, 0.82) 62%, rgba(${base}, 0.94) 100%), linear-gradient(90deg, rgba(${base}, 0.18), transparent 100%)`,
  };
}

export function parseColor(value) {
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(value.trim());
  if (hex) {
    const source = hex[1].length === 3 ? [...hex[1]].map(channel => channel + channel).join('') : hex[1];
    return [0, 2, 4].map(index => Number.parseInt(source.slice(index, index + 2), 16));
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(value.trim());
  if (!rgb) return null;
  const alphaAfterSlash = /\/\s*([\d.]+%?)\s*$/.exec(rgb[1]);
  const alphaToken = alphaAfterSlash?.[1] ||
    (/^rgba/i.test(value.trim()) ? rgb[1].split(/[,\s]+/).filter(Boolean)[3] : null);
  if (alphaToken) {
    const alphaValue = Number.parseFloat(alphaToken) / (alphaToken.endsWith('%') ? 100 : 1);
    if (alphaValue <= 0.05) return null;
  }
  const channels = rgb[1].replace(/\s*\/\s*[\d.]+%?\s*$/, '').split(/[,\s]+/).filter(Boolean).slice(0, 3);
  if (channels.length !== 3) return null;
  return channels.map(channel => channel.endsWith('%')
    ? clamp(Number.parseFloat(channel) * 2.55, 0, 255)
    : clamp(Number.parseFloat(channel), 0, 255));
}

function getImageUrls(backgroundImage, baseURI) {
  const urls = [];
  const expression = /url\((?:"([^"]+)"|'([^']+)'|([^)]*))\)/gi;
  for (const match of backgroundImage.matchAll(expression)) {
    const value = (match[1] || match[2] || match[3] || '').trim();
    if (!value || value.startsWith('data:')) continue;
    try {
      urls.push(new URL(value, baseURI).href);
    } catch {
      continue;
    }
  }
  return urls;
}

function readImageColors(image, documentRef = document) {
  const canvas = documentRef.createElement('canvas');
  canvas.width = 28;
  canvas.height = 28;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;

  try {
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const colors = [];
    for (let index = 0; index < data.length; index += 4) {
      if (data[index + 3] > 200) colors.push([data[index], data[index + 1], data[index + 2]]);
    }
    return colors;
  } catch (error) {
    if (!warnedAboutCanvas) {
      console.warn('Adaptive theme could not sample a background image (canvas access may be blocked by CORS); using available colors instead.', error);
      warnedAboutCanvas = true;
    }
    return null;
  }
}

let warnedAboutCanvas = false;

export function initializeAdaptiveTheme(documentRef = document, windowRef = window) {
  const page = documentRef.body;
  const hero = documentRef.querySelector('.hero');
  const wall = documentRef.querySelector('.hero-wall');
  if (!page || !hero || !wall) return;

  const imageCache = new Map();
  let frame = 0;
  let analysisRun = 0;
  let hasAppliedPalette = false;

  function cacheImageColors(key, colors) {
    imageCache.delete(key);
    imageCache.set(key, colors);
    if (imageCache.size > 32) imageCache.delete(imageCache.keys().next().value);
    return colors;
  }

  function sampleElement(image) {
    const key = image.currentSrc || image.src;
    if (!key || !image.complete || !image.naturalWidth) return [];
    if (!imageCache.has(key)) cacheImageColors(key, readImageColors(image, documentRef));
    return imageCache.get(key) || [];
  }

  function sampleBackground(url) {
    if (imageCache.has(url)) return Promise.resolve(imageCache.get(url) || []);
    return new Promise(resolve => {
      const image = new windowRef.Image();
      image.crossOrigin = 'anonymous';
      image.decoding = 'async';
      image.onload = () => resolve(cacheImageColors(url, readImageColors(image, documentRef)) || []);
      image.onerror = () => resolve(cacheImageColors(url, null) || []);
      image.src = url;
    });
  }

  function collectFallbackColors() {
    const colors = [];
    for (const element of [documentRef.documentElement, page, hero, wall]) {
      const color = parseColor(windowRef.getComputedStyle(element).backgroundColor);
      if (color) colors.push(color);
    }
    return colors;
  }

  function getBackgroundSignature() {
    const elements = [
      [documentRef.documentElement, ''],
      [page, ''],
      [hero, ''],
      [wall, ''],
      [hero, '::before'],
      [documentRef.querySelector('.christmas-background'), ''],
      [documentRef.querySelector('.christmas-background'), '::before'],
    ];
    const styles = elements.map(([element, pseudo]) => {
      if (!element) return '';
      const style = pseudo
        ? windowRef.getComputedStyle(element, pseudo)
        : windowRef.getComputedStyle(element);
      return `${style.backgroundColor}|${style.backgroundImage}`;
    });
    return `${documentRef.documentElement.dataset.theme || ''}|${page.dataset.theme || ''}|${styles.join('|')}`;
  }

  function applyPalette(analysis) {
    const palette = createAdaptivePalette(analysis);
    const style = page.style;
    const properties = {
      '--adaptive-foreground': palette.foreground,
      '--adaptive-muted': palette.muted,
      '--adaptive-accent': palette.accent,
      '--adaptive-panel': palette.panel,
      '--adaptive-border': palette.border,
      '--adaptive-nav-surface': palette.navSurface,
      '--adaptive-overlay': palette.overlay,
      '--adaptive-mobile-overlay': palette.mobileOverlay,
    };
    for (const [name, value] of Object.entries(properties)) {
      if (style.getPropertyValue(name) !== value) style.setProperty(name, value);
    }
    if (page.dataset.adaptiveMode !== palette.mode) page.dataset.adaptiveMode = palette.mode;
    if (!page.classList.contains('has-adaptive-theme')) page.classList.add('has-adaptive-theme');
    if (hasAppliedPalette && !('adaptiveTransition' in page.dataset)) page.dataset.adaptiveTransition = '';
    hasAppliedPalette = true;
  }

  async function analyzeBackground() {
    const run = ++analysisRun;
    const colors = [];
    for (const image of wall.querySelectorAll('img')) colors.push(...sampleElement(image));

    const backgroundElements = [
      [documentRef.documentElement, ''],
      [page, ''],
      [hero, ''],
      [wall, ''],
      [hero, '::before'],
      [documentRef.querySelector('.christmas-background'), ''],
      [documentRef.querySelector('.christmas-background'), '::before'],
    ];
    const backgroundUrls = new Set();
    for (const [element, pseudo] of backgroundElements) {
      if (!element) continue;
      const style = pseudo
        ? windowRef.getComputedStyle(element, pseudo)
        : windowRef.getComputedStyle(element);
      const backgroundImage = style.backgroundImage;
      for (const url of getImageUrls(backgroundImage, documentRef.baseURI)) backgroundUrls.add(url);
    }
    const backgroundColors = await Promise.all([...backgroundUrls].slice(0, 3).map(sampleBackground));
    if (run !== analysisRun) return;

    for (const sampled of backgroundColors) colors.push(...sampled);
    if (!colors.length) colors.push(...collectFallbackColors());
    const analysis = analyzeColors(colors);
    if (analysis) applyPalette(analysis);
  }

  function scheduleAnalysis() {
    if (frame || typeof windowRef.requestAnimationFrame !== 'function') {
      if (!frame) analyzeBackground();
      return;
    }
    frame = windowRef.requestAnimationFrame(() => {
      frame = 0;
      analyzeBackground();
    });
  }

  wall.addEventListener('load', scheduleAnalysis, true);
  wall.addEventListener('error', scheduleAnalysis, true);
  windowRef.addEventListener('resize', scheduleAnalysis, { passive: true });

  if (typeof windowRef.MutationObserver === 'function') {
    let backgroundSignature = getBackgroundSignature();
    const heroObserver = new windowRef.MutationObserver(scheduleAnalysis);
    heroObserver.observe(hero, { attributes: true, attributeFilter: ['class', 'style'], childList: true, subtree: true });
    const seasonalObserver = new windowRef.MutationObserver(() => {
      const nextSignature = getBackgroundSignature();
      if (nextSignature === backgroundSignature) return;
      backgroundSignature = nextSignature;
      scheduleAnalysis();
    });
    const observeSeasonalBackground = () => {
      seasonalObserver.disconnect();
      const seasonalBackground = documentRef.querySelector('.christmas-background');
      if (seasonalBackground) {
        seasonalObserver.observe(seasonalBackground, { attributes: true, attributeFilter: ['class', 'style'] });
      }
    };
    const bodyObserver = new windowRef.MutationObserver(records => {
      const seasonalBackgroundChanged = records.some(record => [...record.addedNodes, ...record.removedNodes].some(node =>
        node.nodeType === 1 && (node.matches('.christmas-background') || node.querySelector?.('.christmas-background')),
      ));
      if (seasonalBackgroundChanged) observeSeasonalBackground();
      const nextSignature = getBackgroundSignature();
      if (seasonalBackgroundChanged || nextSignature !== backgroundSignature) {
        backgroundSignature = nextSignature;
        scheduleAnalysis();
      }
    });
    observeSeasonalBackground();
    bodyObserver.observe(page, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'], childList: true });
    const themeObserver = new windowRef.MutationObserver(() => {
      const nextSignature = getBackgroundSignature();
      if (nextSignature === backgroundSignature) return;
      backgroundSignature = nextSignature;
      scheduleAnalysis();
    });
    themeObserver.observe(documentRef.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
  }

  if (typeof windowRef.ResizeObserver === 'function') {
    new windowRef.ResizeObserver(scheduleAnalysis).observe(hero);
  }

  scheduleAnalysis();
}

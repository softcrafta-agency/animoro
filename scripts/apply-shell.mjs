#!/usr/bin/env node
/**
 * ANIMORO 2.0 shell applier.
 *
 * Writes the shared header, mobile drawer, bottom navigation and footer into
 * every public HTML page, and swaps the legacy stylesheets for css/animoro.css.
 * The shell is static HTML so crawlers see every navigation link without JS.
 *
 *   node scripts/apply-shell.mjs          # rewrite pages in place
 *   node scripts/apply-shell.mjs --check  # exit 1 if any page is out of date
 *
 * Admin pages and 404.html (self-contained art page) are intentionally skipped.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { SHELL_PAGES, SOCIAL_LINKS, renderShell } from './shell-template.mjs';

const root = new URL('../', import.meta.url);
const check = process.argv.includes('--check');

const FONT_LINKS = `<link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wdth,wght@12..96,75..100,500..800&family=Figtree:wght@400;500;600;700&display=swap" />
  <link rel="stylesheet" href="/css/animoro.css" />
  <script id="animoro-intro-guard">
    try {
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        || localStorage.getItem('animoro_pref_reduced_motion') === '1';
      if (reducedMotion) {
        sessionStorage.setItem('animoro-intro-seen', '1');
      } else if (sessionStorage.getItem('animoro-intro-seen') !== '1') {
        const root = document.documentElement;
        root.classList.add('intro-pending');
        window.__animoroIntroFallbackTimer = window.setTimeout(() => {
          root.classList.remove('intro-pending');
          delete window.__animoroIntroFallbackTimer;
        }, 12500);
      }
    } catch (error) {
      console.warn('Cinematic intro could not check browser storage.', error);
    }
  </script>`;

function replaceBlock(html, startPattern, endPattern, replacement, file, label) {
  const start = html.search(startPattern);
  if (start < 0) return null;
  const rest = html.slice(start);
  const endMatch = rest.match(endPattern);
  if (!endMatch) throw new Error(`${file}: could not find the end of the ${label}.`);
  const end = start + endMatch.index + endMatch[0].length;
  return html.slice(0, start) + replacement + html.slice(end);
}

function applyHead(html) {
  // Remove previous font + stylesheet links (legacy and ANIMORO 2.0) then insert one block.
  let next = html
    .replace(/\s*<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com"[^>]*>/g, '')
    .replace(/\s*<link rel="preconnect" href="https:\/\/fonts\.gstatic\.com"[^>]*>/g, '')
    .replace(/\s*<link[^>]*href="https:\/\/fonts\.googleapis\.com\/css2[^"]*"[^>]*>/g, '')
    .replace(/\s*<link rel="stylesheet" href="\/css\/(?:style|responsive|animoro)\.css"\s*\/?>/g, '')
    .replace(/\s*<script id="animoro-intro-guard">[\s\S]*?<\/script>/g, '');
  next = next.replace(/\s*<\/head>/i, `\n  ${FONT_LINKS}\n</head>`);
  return next.replace(/<meta name="theme-color" content="[^"]*"\s*\/?>/i, '<meta name="theme-color" content="#07070a" />');
}

function applyBody(html, page, file) {
  const { header, footer } = renderShell(page);
  let next = html.replace(/<div class="intro-loader"[\s\S]*?<\/div>(?=\s*(?:<header class="site-header"|<div class="drawer-backdrop"))/g, '');

  // Header + drawer + backdrop: from the first shell element to the end of the drawer.
  const headerStart = /<header class="site-header"/;
  const drawerEnd = /<\/aside>\s*(?:<!--[^>]*-->\s*)?(?:<nav class="bottom-nav"[\s\S]*?<\/nav>)?\s*/;
  if (headerStart.test(next)) {
    // Remove stray legacy backdrop elements first; the shell renders its own.
    next = next.replace(/\s*<!-- Mobile Drawer -->/g, '');
    next = next.replace(/\s*<div class="(?:mobile-drawer-backdrop|drawer-backdrop)" id="mobileBackdrop"><\/div>/g, '');
    const start = next.search(headerStart);
    const hasDrawer = drawerEnd.test(next.slice(start));
    next = replaceBlock(next, headerStart, hasDrawer ? drawerEnd : /<\/header>\s*/, `${header}\n  `, file, 'header/drawer');
  } else {
    next = next.replace(/(<body[^>]*>)/i, `$1\n  ${header}`);
  }
  // The main landmark must be reachable from the skip link. Server renderers target some
  // existing <main> ids (e.g. blogArticleContainer), so reuse an id rather than renaming it.
  if (!/<main[^>]*\bid=/.test(next)) next = next.replace(/<main(?![^>]*\bid=)/i, '<main id="main-content"');
  const mainId = next.match(/<main[^>]*\bid="([^"]+)"/)?.[1] || 'main-content';
  next = next.replace(/\s*<a class="skip-link" href="#[^"]*">Skip to main content<\/a>/, '');
  next = next.replace(/(<body[^>]*>)/i, `$1\n  <a class="skip-link" href="#${mainId}">Skip to main content</a>`);

  const replacedFooter = replaceBlock(next, /<footer class="site-footer"/, /<\/footer>/, footer, file, 'footer');
  if (replacedFooter) {
    next = replacedFooter;
  } else {
    next = next.replace(/(\s*<script type="module"[^>]*><\/script>\s*<\/body>)/i, `\n  ${footer}$1`);
    if (!next.includes('class="site-footer"')) next = next.replace(/<\/body>/i, `  ${footer}\n</body>`);
  }

  next = next.replace(/\r?\n[ \t]+\r?\n(?=[ \t]*<header class="site-header")/g, '\n');
  return next;
}

let stale = 0;
for (const [file, page] of Object.entries(SHELL_PAGES)) {
  const url = new URL(file, root);
  const current = await readFile(url, 'utf8');
  const next = applyBody(applyHead(current), page, file);
  if (next !== current) {
    stale += 1;
    if (!check) await writeFile(url, next);
    console.log(`${check ? 'stale' : 'updated'}: ${file}`);
  }
}
if (check && stale) process.exit(1);
if (!SOCIAL_LINKS.length) console.log('note: no social profile URLs configured in scripts/shell-template.mjs');
export const shellFile = fileURLToPath(import.meta.url);

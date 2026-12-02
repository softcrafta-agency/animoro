/** /news — Animoro editorial hub built on the existing Firestore `posts` collection. */
import { setupMobileNav, createArticleCard, createSideStory } from './ui.js';
import { el, showLoading, showState, showError } from './components.js';
import { loadPublishedPosts, postsInCategory } from './editorial-data.js';
import { getArticleCategories } from './article-editor-fields.js';
import { escapeHtml } from './html-utils.js';

const $ = id => document.getElementById(id);
const NEWS = 'Anime News';
const categoryHref = name => `/category.html?category=${encodeURIComponent(name)}`;

function renderCategories(posts) {
  const counts = new Map();
  posts.forEach(post => getArticleCategories(post).forEach(name => counts.set(name, (counts.get(name) || 0) + 1)));
  const names = [...counts].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  $('newsCategories').innerHTML = [`<a class="chip" href="/blogs.html">All articles</a>`,
    ...names.map(name => `<a class="chip" href="${escapeHtml(categoryHref(name))}">${escapeHtml(name)} <small>${counts.get(name)}</small></a>`)].join('');
  return names;
}

async function load() {
  const latest = $('newsLatest');
  showLoading(latest, 6, 'article');
  try {
    const posts = await loadPublishedPosts(120);
    if (!posts.length) {
      $('newsLead').closest('section').hidden = true;
      showState(latest, { title: 'No articles published yet', message: 'News, reviews and guides will appear here as soon as the editorial team publishes them.' });
      return;
    }
    const names = renderCategories(posts);
    const news = postsInCategory(posts, NEWS);
    const leadPool = news.length >= 3 ? news : posts;
    const lead = createArticleCard(leadPool[0].id, leadPool[0]);
    lead.classList.add('is-lead');
    const side = el('div', { className: 'side-list' });
    side.append(...leadPool.slice(1, 5).map(createSideStory));
    $('newsLead').replaceChildren(lead, side);
    const used = new Set(leadPool.slice(0, 5).map(post => post.id));

    const rest = (news.length ? news : posts).filter(post => !used.has(post.id)).slice(0, 9);
    if (rest.length) latest.replaceChildren(...rest.map(post => createArticleCard(post.id, post)));
    else latest.closest('section').hidden = true;
    rest.forEach(post => used.add(post.id));

    const sections = names.filter(name => name !== NEWS).map(name => {
      const items = postsInCategory(posts, name).filter(post => !used.has(post.id)).slice(0, 3);
      if (!items.length) return null;
      items.forEach(post => used.add(post.id));
      const id = `news-cat-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      const section = el('section', { className: 'section', 'aria-labelledby': id });
      section.innerHTML = `<div class="section-head"><div><h2 id="${id}">${escapeHtml(name)}</h2></div><a class="section-link" href="${escapeHtml(categoryHref(name))}">All ${escapeHtml(name.toLowerCase())}</a></div>`;
      const grid = el('div', { className: 'articles-grid' });
      grid.append(...items.map(post => createArticleCard(post.id, post)));
      section.append(grid);
      return section;
    }).filter(Boolean).slice(0, 6);
    $('newsCategorySections').replaceChildren(...sections);
  } catch (error) {
    console.error('News failed to load.', error);
    showError(latest, 'Articles could not be loaded. Check your connection and try again.', load);
  }
}

setupMobileNav();
load();

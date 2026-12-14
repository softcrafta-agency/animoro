/** /recommendations — metadata-based discovery by mood, story and main character. */
import { setupMobileNav } from './ui.js';
import { getAnimeDirectory, getAnimeRecommendations } from './anime-api.js';
import { el, fillPosters, showError, showLoading, showState, safeList, setPageMeta } from './components.js';
import { attachSuggestions } from './shell.js';
import {
  PROFILE_GROUPS, getProfile, getProfilesByGroup, getProfileRecommendations, getSimilarAnime, explainMatch,
} from './discovery-profiles.js';
import { escapeHtml } from './html-utils.js';
import { pickSurpriseAnime } from './surprise-anime.js';

const $ = id => document.getElementById(id);
let requestId = 0;

function renderPanel(activeId) {
  const panel = $('recPanel');
  panel.innerHTML = PROFILE_GROUPS.map(group => `
    <div class="rec-group"><h2 id="rec-group-${group.id}">${escapeHtml(group.question)}</h2>
      <div class="chip-row" role="group" aria-labelledby="rec-group-${group.id}">
        ${getProfilesByGroup(group.id).map(profile => profile.href
          ? `<a class="chip" href="${escapeHtml(profile.href)}">${escapeHtml(profile.label)}</a>`
          : `<button class="chip" type="button" data-profile="${profile.id}" aria-pressed="${profile.id === activeId}">${escapeHtml(profile.label)}</button>`).join('')}
      </div></div>`).join('');
}

async function showProfile(id, { push = true } = {}) {
  const profile = getProfile(id);
  if (!profile || profile.href) return;
  const current = ++requestId;
  renderPanel(id);
  if (push) window.history.pushState(null, '', `/recommendations?profile=${encodeURIComponent(id)}`);
  const group = PROFILE_GROUPS.find(item => item.id === profile.group);
  $('recTitle').textContent = profile.group === 'more' ? profile.label : `${group.label}: ${profile.label}`;
  $('recBlurb').textContent = profile.blurb;
  setPageMeta({ title: `${profile.label} anime recommendations | Animoro`, canonical: 'https://www.animoro.in/recommendations' });
  const results = $('recResults');
  showLoading(results, 12);
  try {
    const items = await getProfileRecommendations(profile, { limit: 24 });
    if (current !== requestId) return;
    fillPosters(results, items, {
      note: anime => explainMatch(anime, profile),
      empty: { title: 'No matches right now', message: 'The catalogue did not return titles for this option. Try another mood or story.' },
    });
  } catch (error) {
    if (current === requestId) showError(results, null, () => showProfile(id, { push: false }));
  }
}

async function showSimilar(query) {
  const results = $('recSimilarResults');
  const because = $('recSimilarBecause');
  if (!query) return;
  showLoading(results, 8);
  try {
    const { items } = await getAnimeDirectory({ query, limit: 5, orderBy: 'popularity' });
    const seed = safeList(items)[0];
    if (!seed) {
      because.textContent = '';
      showState(results, { title: `No anime called “${query}”`, message: 'Check the spelling or try the English title.' });
      return;
    }
    because.innerHTML = `Because you loved <strong>${escapeHtml(seed.title)}</strong>`;
    let picks = [];
    try {
      const { items: recs } = await getAnimeRecommendations(seed.malId);
      picks = recs.slice(0, 12).map(entry => ({
        malId: entry.entry?.mal_id, title: entry.entry?.title, source: 'tenrai', genres: [],
        coverImage: entry.entry?.images?.webp?.large_image_url || entry.entry?.images?.jpg?.image_url,
      })).filter(item => item.malId && item.title);
    } catch {
      // fall through to metadata similarity
    }
    const metadata = await getSimilarAnime(seed, { limit: 12 });
    fillPosters(results, [...picks, ...metadata], {
      limit: 18,
      note: anime => picks.includes(anime) ? 'Recommended by fans of this title' : 'Shares genres and themes',
      empty: { title: 'No close matches', message: 'This title has unusual tags. Try another anime.' },
    });
  } catch (error) {
    showError(results, null, () => showSimilar(query));
  }
}

async function surpriseMe() {
  const result = $('surpriseResult');
  const button = $('surpriseButton');
  const filters = {
    genre: $('surpriseGenre').value,
    year: $('surpriseYear').value,
    rating: $('surpriseRating').value,
    type: $('surpriseType').value,
    status: $('surpriseStatus').value,
  };
  button.disabled = true;
  button.textContent = 'Shuffling...';
  showLoading(result, 1);
  try {
    const { items } = await getAnimeDirectory({
      limit: 100,
      genre: filters.genre,
      year: filters.year,
      type: filters.type,
      status: filters.status,
      orderBy: 'popularity',
      sort: 'desc',
    });
    const pick = pickSurpriseAnime(items, filters);
    if (!pick) {
      showState(result, {
        title: 'No matching anime found',
        message: 'Try broadening one or more filters.',
      });
      return;
    }
    const card = document.createElement('div');
    card.className = 'surprise-card';
    result.replaceChildren(card);
    fillPosters(card, [pick], { limit: 1, eager: true });
  } catch (error) {
    showError(result, null, surpriseMe);
  } finally {
    button.disabled = false;
    button.textContent = 'Shuffle';
  }
}

function init() {
  setupMobileNav();
  const params = new URLSearchParams(window.location.search);
  const initial = params.get('profile') || params.get('mood');
  renderPanel(initial);
  $('recPanel').addEventListener('click', event => {
    const chip = event.target.closest('[data-profile]');
    if (chip) showProfile(chip.dataset.profile);
  });
  if (getProfile(initial)) showProfile(initial, { push: false });
  else showState($('recResults'), { title: 'Pick a mood, story or character type', message: 'Results appear here. Not sure? Try Hidden gems.' });
  window.addEventListener('popstate', () => {
    const id = new URLSearchParams(window.location.search).get('profile');
    if (getProfile(id)) showProfile(id, { push: false });
  });

  const input = $('recSimilarInput');
  $('recSimilarForm').addEventListener('submit', event => { event.preventDefault(); showSimilar(input.value.trim()); });
  attachSuggestions(input, { onSubmit: showSimilar });
  input.closest('.similar-picker').addEventListener('click', event => {
    const option = event.target.closest('.suggest-item');
    if (!option) return;
    event.preventDefault();
    input.value = option.querySelector('strong')?.textContent || '';
    showSimilar(input.value);
  });
  if (params.get('similar')) { input.value = params.get('similar'); showSimilar(input.value); }
  $('surpriseButton')?.addEventListener('click', surpriseMe);
}

init();

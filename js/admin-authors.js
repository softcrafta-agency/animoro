import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  setDoc,
} from 'firebase/firestore';
import { db, isConfigured, handleFirestoreError } from './firebase-init.js';
import { escapeHtml, getSafeImageUrl } from './html-utils.js';
import { isValidAuthorSlug, normalizeAuthorSlug } from './author-data.js';

const AUTHORS_COLLECTION = 'authors';
const DEFAULT_AUTHOR_SETTING = 'defaultAuthor';

export async function getAuthors() {
  if (!db || !isConfigured) {
    throw new Error('Firebase is not configured. Author records are unavailable.');
  }
  const snapshot = await getDocs(collection(db, AUTHORS_COLLECTION));
  return snapshot.docs.map(authorDoc => {
    const data = authorDoc.data();
    if (typeof data.name !== 'string' || !data.name.trim() ||
        typeof data.slug !== 'string' || !isValidAuthorSlug(data.slug)) {
      throw new Error(`Author ${authorDoc.id} is missing a valid name or slug.`);
    }
    return {
      id: authorDoc.id,
      name: data.name.trim(),
      slug: data.slug,
      profileImage: typeof data.profileImage === 'string' ? data.profileImage : '',
      bio: typeof data.bio === 'string' ? data.bio : '',
      role: typeof data.role === 'string' ? data.role : '',
      socialUrl: typeof data.socialUrl === 'string' ? data.socialUrl : '',
    };
  }).sort((left, right) => left.name.localeCompare(right.name));
}

export async function getDefaultAuthorId() {
  if (!db || !isConfigured) {
    throw new Error('Firebase is not configured. The default author setting is unavailable.');
  }
  const snapshot = await getDoc(doc(db, 'siteSettings', DEFAULT_AUTHOR_SETTING));
  const authorId = snapshot.exists() ? snapshot.data().authorId : '';
  return typeof authorId === 'string' ? authorId : '';
}

function validateUrl(value, label) {
  if (!value) return '';
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${label} must be a complete HTTPS URL.`);
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error(`${label} must be a secure HTTPS URL without credentials.`);
  }
  return url.href;
}

async function syncArticleAuthorSnapshots(authorId, author, previousAuthor) {
  const queries = [
    getDocs(query(collection(db, 'posts'), where('authorId', '==', authorId))),
    ...(previousAuthor.slug
      ? [getDocs(query(collection(db, 'posts'), where('authorSlug', '==', previousAuthor.slug)))]
      : []),
    ...(previousAuthor.name
      ? [getDocs(query(collection(db, 'posts'), where('authorName', '==', previousAuthor.name)))]
      : []),
  ];
  const snapshots = await Promise.all(queries);
  const posts = new Map();
  snapshots.flatMap(snapshot => snapshot.docs).forEach(post => {
    const data = post.data();
    if ((data.authorId && data.authorId !== authorId) ||
        (data.authorSlug && data.authorSlug !== previousAuthor.slug && data.authorSlug !== author.slug)) return;
    posts.set(post.id, post);
  });
  const documents = [...posts.values()];
  for (let index = 0; index < documents.length; index += 400) {
    const batch = writeBatch(db);
    documents.slice(index, index + 400).forEach(post => {
      batch.update(post.ref, {
        authorName: author.name,
        authorSlug: author.slug,
      });
    });
    await batch.commit();
  }
}

export async function saveAuthor(values) {
  if (!db || !isConfigured) {
    throw new Error('Firebase is not configured. Author records cannot be saved.');
  }
  const name = values.name.trim();
  const slug = normalizeAuthorSlug(values.slug || name);
  if (!name || name.length > 100) throw new Error('Author name must be between 1 and 100 characters.');
  if (!isValidAuthorSlug(slug)) throw new Error('Enter a valid author slug using letters, numbers, and hyphens.');
  if (values.bio.length > 1000) throw new Error('Author biography must be 1,000 characters or fewer.');
  if (values.role.length > 100) throw new Error('Author role must be 100 characters or fewer.');

  const profileImage = validateUrl(values.profileImage, 'Profile image URL');
  const socialUrl = validateUrl(values.socialUrl, 'Social profile URL');
  const matchingSlugs = await getDocs(query(
    collection(db, AUTHORS_COLLECTION),
    where('slug', '==', slug)
  ));
  if (matchingSlugs.docs.some(authorDoc => authorDoc.id !== values.id)) {
    throw new Error(`An author with the slug "${slug}" already exists.`);
  }

  const record = {
    name,
    slug,
    profileImage,
    bio: values.bio.trim(),
    role: values.role.trim(),
    socialUrl,
    updatedAt: serverTimestamp(),
  };
  if (values.id) {
    const previousSnapshot = await getDoc(doc(db, AUTHORS_COLLECTION, values.id));
    if (!previousSnapshot.exists()) {
      throw new Error('This author no longer exists. Refresh the author list and try again.');
    }
    const previousAuthor = previousSnapshot.data();
    await updateDoc(doc(db, AUTHORS_COLLECTION, values.id), record);
    try {
      await syncArticleAuthorSnapshots(values.id, record, previousAuthor);
    } catch (error) {
      console.error('Author updated, but article author snapshots could not be synchronized.', error);
      throw new Error('Author saved, but article attributions could not be synchronized. Retry saving this author.');
    }
    return values.id;
  }

  const created = await addDoc(collection(db, AUTHORS_COLLECTION), {
    ...record,
    createdAt: serverTimestamp(),
  });
  return created.id;
}

function setAuthorFeedback(element, message, isError = false) {
  if (!element) return;
  element.textContent = message;
  element.className = `form-feedback ${isError ? 'error' : 'success'}`;
  element.hidden = false;
}

export function setupAuthorManager() {
  const form = document.getElementById('authorManagerForm');
  const table = document.getElementById('authorsTableBody');
  const feedback = document.getElementById('authorsManagerFeedback');
  if (!form || !table) return;

  const formFields = {
    id: document.getElementById('authorRecordId'),
    name: document.getElementById('authorNameInput'),
    slug: document.getElementById('authorSlugInput'),
    profileImage: document.getElementById('authorProfileImageInput'),
    role: document.getElementById('authorRoleInput'),
    bio: document.getElementById('authorBioInput'),
    socialUrl: document.getElementById('authorSocialUrlInput'),
  };
  const slugInput = formFields.slug;
  let manuallyEditedSlug = false;
  let authors = [];
  let relatedPosts = [];
  let relatedPostsLoaded = false;
  let relatedPostsError = false;
  const defaultAuthorSelect = document.getElementById('defaultAuthorSelect');
  const defaultAuthorFeedback = document.getElementById('defaultAuthorFeedback');

  function getAuthorPosts(author) {
    return relatedPosts.filter(post => {
      if (typeof post.authorId === 'string' && post.authorId) return post.authorId === author.id;
      if (typeof post.authorSlug === 'string' && post.authorSlug) return post.authorSlug === author.slug;
      const authorName = typeof post.authorName === 'string'
        ? post.authorName
        : typeof post.author === 'string' ? post.author : post.author?.name;
      return typeof authorName === 'string' && authorName.trim().toLocaleLowerCase() === author.name.toLocaleLowerCase();
    });
  }

  function renderAuthors() {
    table.innerHTML = authors.map(author => {
      const posts = getAuthorPosts(author);
      const published = posts.filter(post => post.status === 'published').length;
      const drafts = posts.filter(post => post.status === 'draft').length;
      const hasCompleteViewData = posts.length === 0 ||
        posts.every(post => typeof post.views === 'number' && Number.isFinite(post.views));
      const views = posts.length
        ? hasCompleteViewData ? posts.reduce((total, post) => total + post.views, 0).toLocaleString() : '—'
        : '0';
      return `
        <tr>
          <td>
            <div class="author-profile-cell">
              <img src="${escapeHtml(getSafeImageUrl(author.profileImage, '/favicon-small.png'))}" alt="" width="44" height="44" loading="lazy" />
              <div>
                <strong>${escapeHtml(author.name)}</strong>
                <code>${escapeHtml(author.slug)}</code>
                <span>${escapeHtml(author.role || 'Contributor')}</span>
                <p>${escapeHtml(author.bio || 'No biography added.')}</p>
              </div>
            </div>
          </td>
          <td>${relatedPostsLoaded && !relatedPostsError ? posts.length : '—'}</td>
          <td>${relatedPostsLoaded && !relatedPostsError ? published : '—'}</td>
          <td>${relatedPostsLoaded && !relatedPostsError ? drafts : '—'}</td>
          <td>${relatedPostsLoaded && !relatedPostsError ? views : '—'}</td>
          <td>
            <div class="table-actions">
              <button class="action-btn-sm" type="button" data-view-author="${escapeHtml(author.id)}" ${relatedPostsLoaded && !relatedPostsError && posts.length ? '' : 'disabled'}>View articles</button>
              <button class="action-btn-sm" type="button" data-edit-author="${escapeHtml(author.id)}">Edit</button>
            </div>
          </td>
        </tr>
      `;
    }).join('') || '<tr><td colspan="6">No authors have been added.</td></tr>';
  }

  async function refresh() {
    try {
      authors = await getAuthors();
      const currentDefault = defaultAuthorSelect ? await getDefaultAuthorId() : '';
      if (defaultAuthorSelect) {
        defaultAuthorSelect.replaceChildren(new Option('No default author', ''));
        authors.forEach(author => defaultAuthorSelect.add(new Option(author.name, author.id)));
        defaultAuthorSelect.value = currentDefault;
      }
      renderAuthors();
    } catch (error) {
      handleFirestoreError(error, 'list', AUTHORS_COLLECTION);
      table.innerHTML = '<tr><td colspan="6">Author records could not be loaded.</td></tr>';
      setAuthorFeedback(feedback, error.message || 'Could not load authors.', true);
    }
  }

  formFields.name.addEventListener('input', () => {
    if (!formFields.id.value && !manuallyEditedSlug) {
      slugInput.value = normalizeAuthorSlug(formFields.name.value);
    }
  });
  slugInput.addEventListener('input', () => { manuallyEditedSlug = true; });

  table.addEventListener('click', event => {
    const viewButton = event.target.closest('[data-view-author]');
    if (viewButton) {
      const author = authors.find(item => item.id === viewButton.dataset.viewAuthor);
      if (!author) return;
      document.querySelector('.admin-nav-item[data-tab="posts"]')?.click();
      window.dispatchEvent(new CustomEvent('animoro:filter-author-articles', { detail: author }));
      return;
    }

    const button = event.target.closest('[data-edit-author]');
    if (!button) return;
    const author = authors.find(item => item.id === button.dataset.editAuthor);
    if (!author) return;
    formFields.id.value = author.id;
    formFields.name.value = author.name;
    formFields.slug.value = author.slug;
    formFields.profileImage.value = author.profileImage;
    formFields.role.value = author.role;
    formFields.bio.value = author.bio;
    formFields.socialUrl.value = author.socialUrl;
    manuallyEditedSlug = true;
    document.getElementById('authorManagerTitle').textContent = 'Edit Author';
    formFields.name.focus();
  });

  form.addEventListener('reset', () => {
    window.setTimeout(() => {
      manuallyEditedSlug = false;
      document.getElementById('authorManagerTitle').textContent = 'Add Author';
    });
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const id = await saveAuthor({
        id: formFields.id.value,
        name: formFields.name.value,
        slug: formFields.slug.value,
        profileImage: formFields.profileImage.value,
        role: formFields.role.value,
        bio: formFields.bio.value,
        socialUrl: formFields.socialUrl.value,
      });
      form.reset();
      formFields.id.value = '';
      setAuthorFeedback(feedback, 'Author saved successfully.');
      await refresh();
      window.dispatchEvent(new CustomEvent('animoro:authors-updated', { detail: { id } }));
    } catch (error) {
      handleFirestoreError(error, 'save', AUTHORS_COLLECTION);
      setAuthorFeedback(feedback, error.message || 'Could not save this author.', true);
    } finally {
      button.disabled = false;
    }
  });

  document.getElementById('refreshAuthorsButton')?.addEventListener('click', refresh);
  window.addEventListener('animoro:admin-posts-loaded', event => {
    relatedPosts = Array.isArray(event.detail?.posts) ? event.detail.posts : [];
    relatedPostsLoaded = true;
    relatedPostsError = Boolean(event.detail?.error);
    renderAuthors();
  });
  document.getElementById('saveDefaultAuthorButton')?.addEventListener('click', async () => {
    const author = authors.find(item => item.id === defaultAuthorSelect?.value);
    if (author && !window.confirm(`Set ${author.name} as the default and assign them to existing articles without an author?`)) {
      return;
    }
    const button = document.getElementById('saveDefaultAuthorButton');
    button.disabled = true;
    let defaultWasSaved = false;
    try {
      const authorId = author?.id || '';
      await setDoc(doc(db, 'siteSettings', DEFAULT_AUTHOR_SETTING), {
        authorId,
        updatedAt: serverTimestamp(),
      });
      defaultWasSaved = true;
      let updatedCount = 0;
      if (author) {
        const postsSnapshot = await getDocs(collection(db, 'posts'));
        const missingAuthorPosts = postsSnapshot.docs.filter(post => {
          const data = post.data();
          return !(typeof data.authorName === 'string' && data.authorName.trim()) &&
            !(typeof data.authorId === 'string' && data.authorId.trim()) &&
            !(typeof data.authorSlug === 'string' && data.authorSlug.trim()) &&
            !(typeof data.authorUid === 'string' && data.authorUid.trim());
        });
        for (let index = 0; index < missingAuthorPosts.length; index += 400) {
          const batch = writeBatch(db);
          missingAuthorPosts.slice(index, index + 400).forEach(post => {
            batch.update(post.ref, {
              authorId: author.id,
              authorName: author.name,
              authorSlug: author.slug,
            });
          });
          await batch.commit();
        }
        updatedCount = missingAuthorPosts.length;
      }
      setAuthorFeedback(
        defaultAuthorFeedback,
        author
          ? `${author.name} is the default author. Assigned them to ${updatedCount} previously unattributed article${updatedCount === 1 ? '' : 's'}.`
          : 'The default author has been cleared.'
      );
      window.dispatchEvent(new CustomEvent('animoro:authors-updated'));
    } catch (error) {
      handleFirestoreError(error, 'update-default-author', 'siteSettings/defaultAuthor');
      setAuthorFeedback(defaultAuthorFeedback, defaultWasSaved
        ? 'The default author was saved, but some existing articles could not be assigned. Check permissions and retry.'
        : error.message || 'Could not update the default author.', true);
    } finally {
      button.disabled = false;
    }
  });
  void refresh();
}

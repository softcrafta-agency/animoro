import { readFile } from 'node:fs/promises';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  serverTimestamp,
  updateDoc,
  where,
  deleteDoc,
  getCountFromServer,
} from 'firebase/firestore';

const projectId = 'demo-animoro-live';
const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
const testEnv = await initializeTestEnvironment({
  projectId,
  firestore: { rules },
});

try {
  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, 'admins', 'admin-user'), { role: 'admin' });
  });

  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, 'posts', 'published-post'), {
      title: 'Published Article',
      slug: 'published-article',
      content: '<p>Published</p>',
      category: 'Guides',
      status: 'published',
      authorUid: 'author-user',
      authorId: 'author-user',
      authorSlug: 'author',
      authorName: 'Author',
    });
    await setDoc(doc(db, 'posts', 'draft-post'), {
      title: 'Draft Article',
      slug: 'draft-article',
      content: '<p>Draft</p>',
      category: 'Guides',
      status: 'draft',
      authorUid: 'author-user',
      authorId: 'author-user',
      authorSlug: 'author',
      authorName: 'Author',
    });
  });

  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, 'live_public_events', 'published'), {
      title: 'Published', publicationStatus: 'published', visibility: 'public', verificationStatus: 'verified',
    });
    await setDoc(doc(db, 'live_public_events', 'legacy-published'), {
      title: 'Legacy published', publicationStatus: 'published', visibility: 'public',
    });
    await setDoc(doc(db, 'live_public_events', 'draft'), {
      title: 'Draft', publicationStatus: 'draft', visibility: 'public',
    });
    await setDoc(doc(db, 'live_public_events', 'pending'), {
      title: 'Pending', publicationStatus: 'pending_approval', visibility: 'public',
    });
    await setDoc(doc(db, 'live_public_events', 'private'), {
      title: 'Private', publicationStatus: 'published', visibility: 'private',
    });
    await setDoc(doc(db, 'live_public_events', 'unverified'), {
      title: 'Unverified', publicationStatus: 'published', visibility: 'public', verificationStatus: 'unverified',
    });
    for (const collectionName of [
      'live_public_event_days',
      'live_public_event_stages',
      'live_public_event_programmes',
      'live_public_announcements',
      'live_public_event_streams',
    ]) {
      await setDoc(doc(db, collectionName, 'published'), {
        title: 'Published',
        publicationStatus: 'published',
        visibility: 'public',
        verificationStatus: 'verified',
      });
    }
    await setDoc(doc(db, 'live_events', 'canonical'), {
      title: 'Canonical', publicationStatus: 'published', visibility: 'public',
    });
    await setDoc(doc(db, 'liveEvents', 'legacy'), { title: 'Legacy' });
    await setDoc(doc(db, 'news_articles', 'news'), { title: 'News' });
  });

  const publicDb = testEnv.unauthenticatedContext().firestore();
  await assertSucceeds(getDoc(doc(publicDb, 'live_public_events', 'published')));
  await assertSucceeds(getDoc(doc(publicDb, 'live_public_events', 'legacy-published')));
  await assertFails(getDoc(doc(publicDb, 'live_public_events', 'draft')));
  await assertFails(getDoc(doc(publicDb, 'live_public_events', 'pending')));
  await assertFails(getDoc(doc(publicDb, 'live_public_events', 'private')));
  await assertFails(getDoc(doc(publicDb, 'live_public_events', 'unverified')));
  for (const collectionName of [
    'live_public_event_days',
    'live_public_event_stages',
    'live_public_event_programmes',
    'live_public_announcements',
    'live_public_event_streams',
  ]) {
    await assertSucceeds(getDoc(doc(publicDb, collectionName, 'published')));
    await assertFails(setDoc(doc(publicDb, collectionName, 'client-write'), {
      publicationStatus: 'published',
      visibility: 'public',
      verificationStatus: 'verified',
    }));
  }
  await assertFails(getDoc(doc(publicDb, 'live_events', 'canonical')));
  await assertFails(getDoc(doc(publicDb, 'liveEvents', 'legacy')));
  await assertFails(getDoc(doc(publicDb, 'news_articles', 'news')));
  await assertFails(getDocs(collection(publicDb, 'live_discovery_state')));
  await assertFails(getDocs(collection(publicDb, 'live_source_state')));
  await assertFails(getDocs(collection(publicDb, 'live_discovery_runs')));

  await assertSucceeds(getDoc(doc(publicDb, 'posts', 'published-post')));
  await assertFails(getDoc(doc(publicDb, 'posts', 'draft-post')));
  await assertFails(getDocs(collection(publicDb, 'posts')));
  const publicPostsQuery = query(collection(publicDb, 'posts'), where('status', '==', 'published'));
  const publicPosts = await assertSucceeds(getDocs(publicPostsQuery));
  if (publicPosts.docs.length !== 1) {
    throw new Error(`Expected 1 public published article, received ${publicPosts.docs.length}`);
  }

  const publicQuery = query(
    collection(publicDb, 'live_public_events'),
    where('publicationStatus', '==', 'published'),
    where('visibility', '==', 'public'),
    where('verificationStatus', 'in', ['verified', 'admin_verified']),
  );
  const publicSnapshot = await assertSucceeds(getDocs(publicQuery));
  if (publicSnapshot.docs.length !== 1) {
    throw new Error(`Expected 1 public projection document, received ${publicSnapshot.docs.length}`);
  }

  const adminDb = testEnv.authenticatedContext('admin-user').firestore();
  const unauthorizedDb = testEnv.authenticatedContext('unauthorized-user').firestore();
  const ownerUid = 'library-owner';
  const ownerDb = testEnv.authenticatedContext(ownerUid).firestore();
  const animeRecord = {
    kind: 'anime',
    slug: 'akira--47',
    malId: 47,
    title: 'Akira',
    coverImage: 'https://example.test/akira.jpg',
    genres: ['Sci-Fi'],
    releaseYear: '1988',
    rating: 8,
    type: 'Movie',
    addedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const articleRecord = {
    kind: 'article',
    slug: 'reading-guide',
    title: 'Reading Guide',
    path: '/blog/reading-guide',
    coverImage: 'https://example.test/guide.jpg',
    excerpt: 'A short summary',
    categories: ['Guides'],
    readingTime: 5,
    publishedAt: '2026-05-01T00:00:00.000Z',
    addedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const ownerAnimeRef = doc(ownerDb, 'users', ownerUid, 'myList', 'anime:akira--47');
  const ownerFavoriteRef = doc(ownerDb, 'users', ownerUid, 'favorites', 'anime:akira--47');
  const ownerSavedArticleRef = doc(ownerDb, 'users', ownerUid, 'savedArticles', 'reading-guide');
  const ownerReadLaterRef = doc(ownerDb, 'users', ownerUid, 'readLater', 'reading-guide');
  const ownerHistoryRef = doc(ownerDb, 'users', ownerUid, 'readingHistory', 'reading-guide');
  await assertSucceeds(setDoc(ownerAnimeRef, { ...animeRecord, animeId: 'akira--47' }));
  await assertSucceeds(setDoc(ownerFavoriteRef, animeRecord));
  await assertSucceeds(setDoc(ownerSavedArticleRef, articleRecord));
  await assertSucceeds(setDoc(ownerReadLaterRef, articleRecord));
  await assertSucceeds(setDoc(ownerHistoryRef, {
    ...articleRecord,
    lastOpenedAt: serverTimestamp(),
  }));
  await assertSucceeds(updateDoc(ownerHistoryRef, {
    lastOpenedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(getDocs(collection(ownerDb, 'users', ownerUid, 'savedArticles')));
  const sameAccountOnSecondDevice = testEnv.authenticatedContext(ownerUid).firestore();
  const persistedArticle = await assertSucceeds(getDoc(doc(sameAccountOnSecondDevice, 'users', ownerUid, 'savedArticles', 'reading-guide')));
  if (!persistedArticle.exists()) throw new Error('The saved article did not persist for the same user on a second client.');
  const readingCount = await assertSucceeds(getCountFromServer(collection(sameAccountOnSecondDevice, 'users', ownerUid, 'readingHistory')));
  if (readingCount.data().count !== 1) throw new Error('Reading history count does not match the saved user data.');
  await assertFails(setDoc(doc(ownerDb, 'users', ownerUid, 'savedArticles', 'unbounded'), {
    ...articleRecord,
    slug: 'unbounded',
    path: '/blog/unbounded',
    content: 'Article body must not be stored in the personal library.',
  }));
  for (const otherDb of [unauthorizedDb, adminDb, publicDb]) {
    await assertFails(getDoc(doc(otherDb, 'users', ownerUid, 'myList', 'anime:akira--47')));
    await assertFails(getDocs(collection(otherDb, 'users', ownerUid, 'favorites')));
    await assertFails(getDoc(doc(otherDb, 'users', ownerUid, 'savedArticles', 'reading-guide')));
    await assertFails(setDoc(doc(otherDb, 'users', ownerUid, 'readLater', 'other'), articleRecord));
  }
  await assertSucceeds(deleteDoc(ownerAnimeRef));
  await assertSucceeds(deleteDoc(ownerFavoriteRef));
  await assertSucceeds(deleteDoc(ownerReadLaterRef));
  await assertSucceeds(deleteDoc(ownerSavedArticleRef));

  const adminPosts = await assertSucceeds(getDocs(collection(adminDb, 'posts')));
  if (adminPosts.docs.length !== 2) {
    throw new Error(`Document-based admin should list published and draft posts; received ${adminPosts.docs.length}`);
  }
  await assertSucceeds(getDoc(doc(adminDb, 'posts', 'draft-post')));
  const editorPostRef = doc(adminDb, 'posts', 'editor-created-draft');
  const editorPost = {
    title: 'Editor-created article',
    slug: 'editor-created-article',
    content: '<p>Draft content</p>',
    category: 'Guides',
    status: 'draft',
    authorName: 'Author',
    authorId: 'author-user',
    authorSlug: 'author',
    coverImage: 'https://example.test/cover.jpg',
  };
  await assertSucceeds(setDoc(editorPostRef, editorPost));
  await assertSucceeds(updateDoc(editorPostRef, {
    title: 'Edited article',
    content: '<p>Edited draft content</p>',
  }));
  await assertSucceeds(setDoc(doc(adminDb, 'posts', 'editor-created-draft', 'revisions', 'admin-revision'), {
    action: 'edit',
  }));
  await assertSucceeds(updateDoc(editorPostRef, { status: 'published' }));
  await assertSucceeds(updateDoc(editorPostRef, { status: 'draft' }));
  await assertFails(updateDoc(editorPostRef, { coverImage: null }));
  await assertSucceeds(updateDoc(editorPostRef, { coverImage: deleteField() }));
  await assertFails(setDoc(doc(adminDb, 'posts', 'invalid-inline-image'), {
    ...editorPost,
    slug: 'invalid-inline-image',
    content: '<p>data:image/png;base64,AAAA</p>',
  }));
  await assertFails(setDoc(doc(adminDb, 'posts', 'invalid-status'), {
    ...editorPost,
    slug: 'invalid-status',
    status: 'scheduled',
  }));
  await assertFails(setDoc(doc(unauthorizedDb, 'posts', 'unauthorized-draft'), {
    ...editorPost,
    slug: 'unauthorized-draft',
  }));
  await assertFails(updateDoc(doc(unauthorizedDb, 'posts', 'published-post'), { title: 'Changed' }));
  await assertFails(deleteDoc(doc(unauthorizedDb, 'posts', 'published-post')));

  const authorDb = testEnv.authenticatedContext('author-user').firestore();
  await assertSucceeds(getDoc(doc(authorDb, 'posts', 'draft-post')));
  await assertSucceeds(getDoc(doc(authorDb, 'posts', 'published-post')));
  await assertFails(setDoc(doc(authorDb, 'posts', 'draft-post', 'revisions', 'author-revision'), {
    action: 'edit',
  }));
  await assertSucceeds(updateDoc(doc(authorDb, 'posts', 'draft-post'), {
    title: 'Updated by author',
  }));
  const authorPostsQuery = query(collection(authorDb, 'posts'), where('authorUid', '==', 'author-user'));
  const authorPosts = await assertSucceeds(getDocs(authorPostsQuery));
  if (authorPosts.docs.length !== 2) {
    throw new Error(`Article author should list permitted posts; received ${authorPosts.docs.length}`);
  }
  await assertFails(getDoc(doc(authorDb, 'posts', 'draft-post-other')));

  await assertSucceeds(setDoc(doc(adminDb, 'live_events', 'admin-created'), {
    title: 'Admin', publicationStatus: 'published', visibility: 'public',
  }));
  await assertSucceeds(updateDoc(doc(adminDb, 'live_events', 'admin-created'), { title: 'Updated' }));
  await assertSucceeds(deleteDoc(doc(adminDb, 'live_events', 'admin-created')));
  for (const [collectionName, id, record] of [
    ['live_event_days', 'admin-day', { title: 'Day' }],
    ['live_event_stages', 'admin-stage', { name: 'Stage' }],
    ['live_event_programmes', 'admin-programme', { title: 'Programme' }],
    ['live_announcements', 'admin-announcement', { headline: 'Announcement' }],
    ['live_event_streams', 'admin-stream', { title: 'Official replay', url: 'https://example.test/replay' }],
  ]) {
    const ref = doc(adminDb, collectionName, id);
    await assertSucceeds(setDoc(ref, record));
    const saved = await assertSucceeds(getDoc(ref));
    if (!saved.exists()) throw new Error(`Admin could not read ${collectionName}.`);
    await assertFails(setDoc(doc(unauthorizedDb, collectionName, `unauthorized-${id}`), record));
  }
  await assertFails(setDoc(doc(adminDb, 'live_public_events', 'admin-projection'), {
    title: 'Projection', publicationStatus: 'published', visibility: 'public',
  }));

  const verifiedEmailAdminDb = testEnv.authenticatedContext('verified-email-admin', {
    email: 'softcrafta@gmail.com',
    email_verified: true,
  }).firestore();
  await assertSucceeds(setDoc(doc(verifiedEmailAdminDb, 'live_events', 'verified-email-admin'), {
    title: 'Verified email admin',
  }));
  const superAdminPosts = await assertSucceeds(getDocs(collection(
    testEnv.authenticatedContext('X5WFM4C88cecVqry3wr4luIIVAv1').firestore(),
    'posts',
  )));
  if (superAdminPosts.docs.length !== 3) {
    throw new Error(`Super admin should list published, draft, and editor-created posts; received ${superAdminPosts.docs.length}`);
  }
  const unverifiedEmailDb = testEnv.authenticatedContext('unverified-email-admin', {
    email: 'softcrafta@gmail.com',
    email_verified: false,
  }).firestore();
  await assertFails(setDoc(doc(unverifiedEmailDb, 'live_events', 'unverified-email-admin'), {
    title: 'Unverified email is not an admin',
  }));

  await assertFails(setDoc(doc(unauthorizedDb, 'live_events', 'unauthorized'), {
    title: 'Unauthorized', publicationStatus: 'published', visibility: 'public',
  }));
  await assertFails(setDoc(doc(unauthorizedDb, 'live_public_events', 'unauthorized'), {
    title: 'Unauthorized', publicationStatus: 'published', visibility: 'public',
  }));

  console.log('Firestore Live rules emulator tests passed.');
} finally {
  await testEnv.cleanup();
}

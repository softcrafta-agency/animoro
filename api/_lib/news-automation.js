import { FieldValue } from 'firebase-admin/firestore';
import { callGroq } from './seo-copilot.js';
import {
  canonicalNewsUrl,
  deduplicateNewsStories,
  enrichStoriesWithAniList,
  fetchJikanNews,
  fetchRssSources,
  newsFingerprint,
  normalizeNewsTitle,
} from './news-discovery.js';
import { buildPublishedPost, findAvailableNewsSlug } from './news-approval.js';

const DEFAULT_SETTINGS = {
  enabled: true,
  aiGenerationEnabled: true,
  jikanEnabled: true,
  anilistEnabled: true,
  jikanLimit: 5,
  requireIndependentCorroboration: false,
};

const DEFAULT_RSS_SOURCES = [
  {
    id: 'anime-news-network',
    type: 'rss',
    name: 'Anime News Network',
    publisher: 'Anime News Network',
    url: 'https://www.animenewsnetwork.com/all/rss.xml?ann-edition=w',
    enabled: true,
    reliability: 'established',
  },
];

export function verifyNewsStory(story, settings = {}) {
  const policy = { ...DEFAULT_SETTINGS, ...settings };
  const reliability = String(story.sourceReliability || story.source?.reliability || 'secondary').toLowerCase();
  const official = reliability === 'official';
  const trusted = reliability === 'trusted';
  const established = reliability === 'established';
  const corroboratingSources = Array.isArray(story.supportingSources) ? story.supportingSources : [];

  if (official || trusted || (established && (!policy.requireIndependentCorroboration || corroboratingSources.length > 0))) {
    return {
      status: 'verified',
      reliability,
      canGenerate: true,
      claims: [],
      originalSources: [canonicalNewsUrl(story.url)].filter(Boolean),
    };
  }
  if (corroboratingSources.length > 0) {
    return { status: 'corroborated', reliability, canGenerate: true, claims: [], originalSources: [canonicalNewsUrl(story.url), ...corroboratingSources.map(item => canonicalNewsUrl(item.url || item)).filter(Boolean)] };
  }
  return {
    status: 'manual_review',
    reliability,
    canGenerate: false,
    claims: [],
    originalSources: [canonicalNewsUrl(story.url)].filter(Boolean),
  };
}

export function normalizeNewsDraft(output) {
  if (!output || typeof output !== 'object' || Array.isArray(output)) {
    throw new Error('Groq returned an invalid news draft structure.');
  }
  const text = value => typeof value === 'string' ? value.trim().slice(0, 100_000) : '';
  const draft = {
    title: text(output.title).slice(0, 200),
    excerpt: text(output.excerpt).slice(0, 1000),
    content: text(output.content),
    seoTitle: text(output.seoTitle).slice(0, 200),
    metaDescription: text(output.metaDescription).slice(0, 1000),
    focusKeywords: Array.isArray(output.focusKeywords) ? output.focusKeywords.slice(0, 12).map(text).filter(Boolean).slice(0, 12) : [],
    relatedKeywords: Array.isArray(output.relatedKeywords) ? output.relatedKeywords.slice(0, 20).map(text).filter(Boolean).slice(0, 20) : [],
    imageAltText: text(output.imageAltText).slice(0, 500),
    newsArticleSchema: output.newsArticleSchema && typeof output.newsArticleSchema === 'object' && !Array.isArray(output.newsArticleSchema)
      ? output.newsArticleSchema
      : null,
  };
  if (!draft.title || !draft.content || !draft.seoTitle || !draft.metaDescription) {
    throw new Error('Groq returned an incomplete news article draft.');
  }
  return draft;
}

function newsDraftPrompt(story, verification) {
  const system = [
    'You are the Animoro Editorial news desk. Write an original anime-news article; never copy or closely paraphrase a source.',
    'Use only supplied facts and source URLs. Do not invent dates, episode counts, cast, studios, quotations, or official confirmations.',
    'Clearly distinguish confirmed information from speculation or uncertainty. Preserve source attribution.',
    'Return only one valid JSON object. The content must be original HTML using h2/h3/p elements and may include lists.',
  ].join(' ');
  const user = JSON.stringify({
    task: 'generate-news-draft',
    story: {
      title: story.title,
      summary: story.summary || '',
      publisher: story.publisher || '',
      url: story.url,
      publishedAt: story.publishedAt || '',
      anime: story.anilist || null,
    },
    verification,
    requiredSchema: {
      title: 'SEO-friendly original headline',
      excerpt: 'Plain-text article excerpt',
      content: 'Original HTML article with H2/H3 and source attribution',
      seoTitle: 'SEO title',
      metaDescription: 'Meta description',
      focusKeywords: ['focus keyword'],
      relatedKeywords: ['related keyword'],
      imageAltText: 'Descriptive alt text',
      newsArticleSchema: 'NewsArticle JSON-LD object',
    },
  });
  return { system, user };
}

export async function generateNewsDraft(story, verification, fetchImpl) {
  const prompt = newsDraftPrompt(story, verification);
  const result = await callGroq({
    fetchImpl,
    system: prompt.system,
    user: prompt.user,
    normalize: normalizeNewsDraft,
  });
  return { draft: result.analysis, usage: result.usage, model: result.model };
}

async function loadEnabledSources(firestore) {
  const snapshot = await firestore.collection('news_sources').get();
  const sources = snapshot.docs
    .map(doc => ({ id: doc.id, ...doc.data() }))
    .filter(source => source.enabled !== false && source.type === 'rss');
  if (sources.length) return sources;
  for (const source of DEFAULT_RSS_SOURCES) {
    await firestore.collection('news_sources').doc(source.id).set(source, { merge: true });
  }
  return DEFAULT_RSS_SOURCES;
}

async function loadSettings(firestore) {
  const snapshot = await firestore.collection('news_settings').doc('main').get();
  return snapshot.exists ? { ...DEFAULT_SETTINGS, ...snapshot.data() } : DEFAULT_SETTINGS;
}

async function findExistingStory(firestore, story) {
  const url = canonicalNewsUrl(story.url);
  const fingerprint = newsFingerprint(story);
  if (url) {
    const urlSnapshot = await firestore.collection('news_discovered').where('canonicalUrl', '==', url).limit(1).get();
    if (!urlSnapshot.empty) return urlSnapshot.docs[0];
  }
  const fingerprintSnapshot = await firestore.collection('news_discovered').where('fingerprint', '==', fingerprint).limit(1).get();
  return fingerprintSnapshot.empty ? null : fingerprintSnapshot.docs[0];
}

async function writeLog(firestore, level, jobId, event, details = {}) {
  await firestore.collection('news_logs').add({
    level,
    jobId,
    event,
    details,
    createdAt: FieldValue.serverTimestamp(),
  });
}

export async function runNewsAutomation({
  firestore,
  fetchImpl = fetch,
  logger = console,
  jobId = `news-${Date.now()}`,
} = {}) {
  if (!firestore) throw new Error('Firestore is required.');
  const settings = await loadSettings(firestore);
  if (settings.enabled === false) {
    await writeLog(firestore, 'info', jobId, 'discovery_disabled');
    return { jobId, discovered: 0, drafts: 0, skipped: 0, errors: [] };
  }

  const rssSources = await loadEnabledSources(firestore);
  const sourceConfig = new Map(rssSources.map(source => [source.id, source]));
  const [rssResult, jikanResult] = await Promise.all([
    fetchRssSources(rssSources, { fetchImpl }),
    settings.jikanEnabled === false ? { stories: [], errors: [] } : fetchJikanNews({ fetchImpl, limit: settings.jikanLimit }),
  ]);
  const rssErrorBySource = new Map((rssResult.errors || []).map(error => [String(error.sourceId || ''), error]));
  for (const source of rssSources) {
    const sourceError = rssErrorBySource.get(source.id);
    await firestore.collection('news_sources').doc(source.id).set({
      lastAttemptAt: FieldValue.serverTimestamp(),
      ...(sourceError
        ? { lastErrorAt: FieldValue.serverTimestamp(), lastError: sourceError.error || 'RSS source request failed.' }
        : { lastSuccessAt: FieldValue.serverTimestamp(), lastError: FieldValue.delete() }),
    }, { merge: true });
  }
  let stories = deduplicateNewsStories([
    ...rssResult.stories.map(story => {
      const source = sourceConfig.get(story.sourceId) || {};
      return { ...story, sourceReliability: source.reliability || 'secondary' };
    }),
    ...jikanResult.stories.map(story => ({ ...story, sourceReliability: 'established', publisher: story.publisher || 'MyAnimeList' })),
  ]);
  if (settings.anilistEnabled !== false) stories = await enrichStoriesWithAniList(stories, { fetchImpl });

  let discovered = 0;
  let drafts = 0;
  let skipped = 0;
  const errors = [...rssResult.errors, ...jikanResult.errors];
  for (const story of stories) {
    try {
      const existing = await findExistingStory(firestore, story);
      if (existing) {
        const existingData = existing.data();
        const existingArticles = await firestore.collection('news_articles').where('discoveredId', '==', existing.id).limit(1).get();
        if (existingArticles.empty && settings.aiGenerationEnabled !== false && existingData.verification?.canGenerate) {
          const retryStory = {
            title: existingData.title,
            url: existingData.canonicalUrl,
            publisher: existingData.publisher,
            summary: existingData.summary,
            anilist: existingData.anilist,
            animeId: existingData.animeId,
          };
          const generated = await generateNewsDraft(retryStory, existingData.verification, fetchImpl);
          await firestore.collection('news_articles').add({
            discoveredId: existing.id,
            title: generated.draft.title,
            slug: '',
            excerpt: generated.draft.excerpt,
            content: generated.draft.content,
            category: 'Anime News',
            animeId: retryStory.animeId ? String(retryStory.animeId) : '',
            coverImage: existingData.coverImage || '',
            sources: existingData.sources || [],
            verification: existingData.verification,
            seo: {
              title: generated.draft.seoTitle,
              metaDescription: generated.draft.metaDescription,
              focusKeywords: generated.draft.focusKeywords,
              relatedKeywords: generated.draft.relatedKeywords,
              imageAltText: generated.draft.imageAltText,
              newsArticleSchema: generated.draft.newsArticleSchema || {
                '@context': 'https://schema.org',
                '@type': 'NewsArticle',
                headline: generated.draft.title,
                description: generated.draft.metaDescription,
              },
            },
            author: 'Animoro Editorial',
            status: 'pending_review',
            aiModel: generated.model,
            aiUsage: generated.usage,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
          drafts += 1;
          await writeLog(firestore, 'info', jobId, 'draft_generation_retried', { discoveredId: existing.id });
        }
        skipped += 1;
        continue;
      }
      const verification = verifyNewsStory(story, settings);
      const document = {
        title: story.title,
        normalizedTitle: normalizeNewsTitle(story.title),
        canonicalUrl: canonicalNewsUrl(story.url),
        fingerprint: newsFingerprint(story),
        publisher: story.publisher || '',
        sourceType: story.sourceType || '',
        sourceId: story.sourceId || '',
        publishedAt: story.publishedAt || '',
        summary: story.summary || '',
        animeId: story.animeId ? String(story.animeId) : '',
        coverImage: canonicalNewsUrl(story.coverImage),
        anilist: story.anilist || null,
        sources: [{ name: story.publisher || story.sourceId || 'Unknown', url: canonicalNewsUrl(story.url), reliability: verification.reliability }],
        verification,
        status: verification.canGenerate ? 'verified' : 'manual_review',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };
      const discoveredRef = await firestore.collection('news_discovered').add(document);
      discovered += 1;
      await writeLog(firestore, 'info', jobId, 'story_discovered', { canonicalUrl: document.canonicalUrl, verification: verification.status });

      if (settings.aiGenerationEnabled !== false && verification.canGenerate) {
        const generated = await generateNewsDraft(story, verification, fetchImpl);
        const schema = generated.draft.newsArticleSchema || {
          '@context': 'https://schema.org',
          '@type': 'NewsArticle',
          headline: generated.draft.title,
          description: generated.draft.metaDescription,
          datePublished: story.publishedAt || null,
        };
        await firestore.collection('news_articles').add({
          discoveredId: discoveredRef.id,
          title: generated.draft.title,
          slug: '',
          excerpt: generated.draft.excerpt,
          content: generated.draft.content,
          category: 'Anime News',
          animeId: story.animeId ? String(story.animeId) : '',
          coverImage: document.coverImage || '',
          sources: document.sources,
          verification,
          seo: {
            title: generated.draft.seoTitle,
            metaDescription: generated.draft.metaDescription,
            focusKeywords: generated.draft.focusKeywords,
            relatedKeywords: generated.draft.relatedKeywords,
            imageAltText: generated.draft.imageAltText,
            newsArticleSchema: schema,
          },
          author: 'Animoro Editorial',
          status: 'pending_review',
          aiModel: generated.model,
          aiUsage: generated.usage,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        drafts += 1;
        await writeLog(firestore, 'info', jobId, 'draft_generated', { canonicalUrl: document.canonicalUrl, model: generated.model });
      }
    } catch (error) {
      const message = error?.message || String(error);
      errors.push({ canonicalUrl: canonicalNewsUrl(story.url), error: message });
      logger.error?.('News automation story failed.', message);
      await writeLog(firestore, 'error', jobId, 'story_failed', { canonicalUrl: canonicalNewsUrl(story.url), error: message });
    }
  }
  await writeLog(firestore, 'info', jobId, 'discovery_complete', { discovered, drafts, skipped, errors: errors.length });
  await firestore.collection('news_settings').doc('main').set({
    lastRunAt: FieldValue.serverTimestamp(),
    lastRun: { jobId, discovered, drafts, skipped, errorCount: errors.length },
  }, { merge: true });
  return { jobId, discovered, drafts, skipped, errors };
}

function scheduledTimeReached(value, now) {
  if (typeof value !== 'string' || !value.trim()) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.getTime() <= now.getTime();
}

export async function publishScheduledNews({ firestore, now = new Date(), jobId = `news-scheduler-${Date.now()}` } = {}) {
  if (!firestore) throw new Error('Firestore is required.');
  if (typeof firestore.collection !== 'function') {
    return { jobId, manualPublished: 0, queuedPublished: 0, errors: [] };
  }
  const errors = [];
  let manualPublished = 0;
  let queuedPublished = 0;

  const postSnapshot = await firestore.collection('posts')
    .where('status', '==', 'draft')
    .get();
  for (const document of postSnapshot.docs) {
    const post = document.data();
    if (!scheduledTimeReached(post.scheduledAt, now)) continue;
    try {
      await firestore.runTransaction(async transaction => {
        const latest = await transaction.get(document.ref);
        const latestData = latest.exists ? latest.data() : null;
        if (!latestData || latestData.status !== 'draft' || !scheduledTimeReached(latestData.scheduledAt, now)) return;
        transaction.set(document.ref, {
          status: 'published',
          publishedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
          scheduledAt: FieldValue.delete(),
          scheduledPublishClaim: FieldValue.serverTimestamp(),
        }, { merge: true });
      });
      manualPublished += 1;
      await writeLog(firestore, 'info', jobId, 'scheduled_post_published', { postId: document.id });
    } catch (error) {
      errors.push({ postId: document.id, error: error?.message || String(error) });
      await writeLog(firestore, 'error', jobId, 'scheduled_post_failed', { postId: document.id, error: error?.message || String(error) });
    }
  }

  const queueSnapshot = await firestore.collection('news_articles')
    .where('status', '==', 'scheduled')
    .get();
  for (const document of queueSnapshot.docs) {
    const article = { id: document.id, ...document.data() };
    if (!scheduledTimeReached(article.scheduledAt, now)) continue;
    try {
      const edit = {
        title: article.title || '',
        excerpt: article.excerpt || '',
        content: article.content || '',
        category: article.category || 'Anime News',
        coverImage: article.coverImage || '',
        sources: Array.isArray(article.sources) ? article.sources : [],
        seo: article.seo || {},
      };
      if (!edit.title || !edit.content || !edit.seo.title || !edit.seo.metaDescription) {
        throw new Error('Scheduled article is missing required title, content or SEO metadata.');
      }
      const slug = await findAvailableNewsSlug(firestore, edit.title);
      const post = buildPublishedPost(article, edit, slug, {
        uid: 'vercel-cron',
        email: '',
      });
      post.publishedAt = FieldValue.serverTimestamp();
      const postRef = firestore.collection('posts').doc();
      await firestore.runTransaction(async transaction => {
        const latest = await transaction.get(document.ref);
        const latestData = latest.exists ? latest.data() : null;
        if (!latestData || latestData.status !== 'scheduled' ||
            latestData.publishedPostId ||
            !scheduledTimeReached(latestData.scheduledAt, now)) return;
        transaction.set(postRef, post);
        transaction.set(document.ref, {
          status: 'published',
          publishedPostId: postRef.id,
          publishedAt: FieldValue.serverTimestamp(),
          scheduledAt: FieldValue.delete(),
          approvedAt: FieldValue.serverTimestamp(),
          approvedBy: 'vercel-cron',
          updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
      });
      queuedPublished += 1;
      await writeLog(firestore, 'info', jobId, 'scheduled_news_published', { articleId: document.id, postId: postRef.id });
    } catch (error) {
      errors.push({ articleId: document.id, error: error?.message || String(error) });
      await writeLog(firestore, 'error', jobId, 'scheduled_news_failed', { articleId: document.id, error: error?.message || String(error) });
    }
  }

  await firestore.collection('news_settings').doc('main').set({
    lastScheduledRunAt: FieldValue.serverTimestamp(),
    lastScheduledRun: { jobId, manualPublished, queuedPublished, errorCount: errors.length },
  }, { merge: true });
  return { jobId, manualPublished, queuedPublished, errors };
}

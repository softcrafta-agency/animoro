export const SEO_OPPORTUNITY_STATUSES = Object.freeze([
  'pending',
  'accepted',
  'rejected',
]);

function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function normalizedText(value) {
  return typeof value === 'string'
    ? value.normalize('NFKC').toLocaleLowerCase('en')
      .replace(/^https?:\/\/[^/]+\//, '')
      .replace(/^[/?#]+|[/?#]+$/g, '')
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    : '';
}

export function buildSeoOpportunityRows({
  searchConsoleRows = [],
  existingTargets = [],
  existingArticles = [],
  minimumImpressions = 100,
  maximumCtr = 0.05,
} = {}) {
  const targetKeys = (Array.isArray(existingTargets) ? existingTargets : [])
    .map(target => ({ target, key: normalizedText(target) }))
    .filter(item => item.key);
  const articleKeys = new Set((Array.isArray(existingArticles) ? existingArticles : [])
    .flatMap(article => [
      article?.primaryKeyword,
      article?.focusKeyword,
      ...(Array.isArray(article?.keywords) ? article.keywords : []),
      ...(Array.isArray(article?.secondaryKeywords) ? article.secondaryKeywords : []),
    ])
    .map(normalizedText)
    .filter(Boolean));

  return (Array.isArray(searchConsoleRows) ? searchConsoleRows : [])
    .map(row => {
      const keyword = typeof row?.query === 'string' ? row.query.trim().slice(0, 200) : '';
      const impressions = finiteNumber(row?.impressions);
      const clicks = finiteNumber(row?.clicks);
      const ctr = finiteNumber(row?.ctr);
      const position = finiteNumber(row?.position ?? row?.averagePosition);
      if (!keyword || impressions === null) return null;

      const key = normalizedText(keyword);
      const coveredByArticle = articleKeys.has(key);
      const existingTarget = targetKeys.find(item =>
        item.key.includes(key) || key.includes(item.key)
      )?.target || null;
      const weakCtr = ctr !== null && ctr < maximumCtr;
      if (impressions < minimumImpressions && !(coveredByArticle && weakCtr)) return null;

      let category = 'content-gap';
      let priority = 'medium';
      if (!existingTarget && !coveredByArticle) {
        category = 'missing-dedicated-page';
        priority = impressions >= minimumImpressions * 3 ? 'high' : 'medium';
      } else if (weakCtr) {
        category = 'weak-ctr';
        priority = impressions >= minimumImpressions * 3 ? 'high' : 'medium';
      } else if (!coveredByArticle) {
        category = 'missing-article';
        priority = 'medium';
      }

      return {
        keyword,
        searchIntent: 'unavailable',
        searchVolume: null,
        impressions,
        clicks: clicks ?? null,
        ctr,
        averagePosition: position,
        existingTargetUrl: existingTarget || null,
        suggestedContentType: category === 'missing-dedicated-page'
          ? 'dedicated discovery page'
          : 'article update or dedicated page',
        priority,
        competition: 'unavailable',
        category,
        status: 'pending',
      };
    })
    .filter(Boolean)
    .sort((left, right) =>
      ({ high: 3, medium: 2, low: 1 }[right.priority] - { high: 3, medium: 2, low: 1 }[left.priority]) ||
      (right.impressions - left.impressions) ||
      left.keyword.localeCompare(right.keyword, 'en', { sensitivity: 'base' })
    )
    .slice(0, 250);
}

export function decideSeoOpportunity(row, status) {
  if (!row || typeof row !== 'object') throw new RangeError('A valid opportunity is required.');
  if (!SEO_OPPORTUNITY_STATUSES.includes(status)) throw new RangeError('Invalid opportunity status.');
  if (status === 'accepted') {
    return { ...row, status, published: false };
  }
  return { ...row, status };
}

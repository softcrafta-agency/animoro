export function isPublicPublishedArticle(article) {
  return article?.status === 'published' &&
    article.deleted !== true &&
    article.isDeleted !== true &&
    article.isPrivate !== true &&
    article.private !== true &&
    article.isPublic !== false &&
    article.public !== false &&
    article.deletedAt == null &&
    article.visibility !== 'draft' &&
    article.visibility !== 'private' &&
    article.visibility !== 'deleted';
}

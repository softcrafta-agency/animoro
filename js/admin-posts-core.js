export function calculateAdminPostStats(posts) {
  const records = Array.isArray(posts) ? posts : [];
  return {
    total: records.length,
    published: records.filter(post => post.status === 'published').length,
    draft: records.filter(post => post.status === 'draft').length,
    featured: records.filter(post => post.featured === true).length,
    totalViews: records.reduce((sum, post) => sum + (Number(post.views) || 0), 0),
  };
}

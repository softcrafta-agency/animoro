import seoPageHandler from './_lib/seo-page.js';
import animeDiscoveryHandler from './_lib/anime-discovery.js';

export default function seoRouteHandler(request, response) {
  if (request.query?.kind) {
    return animeDiscoveryHandler(request, response);
  }
  return seoPageHandler(request, response);
}

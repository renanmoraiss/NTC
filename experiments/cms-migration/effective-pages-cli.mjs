import { reviewEffectivePages } from './effective-pages.mjs';
import { loadEffectivePageSources } from './effective-pages-sources.mjs';

console.log(JSON.stringify(reviewEffectivePages(loadEffectivePageSources()), null, 2));

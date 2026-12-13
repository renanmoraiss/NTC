import { reviewSpecializedPages } from './specialized-pages.mjs';
import { loadSpecializedPageSources } from './specialized-pages-sources.mjs';

console.log(JSON.stringify(reviewSpecializedPages(await loadSpecializedPageSources()), null, 2));

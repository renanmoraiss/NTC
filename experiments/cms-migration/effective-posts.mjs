import { extractPostArticle, postExcerpt } from '../../web/src/lib/post-article.ts';
import { reviewEffectivePostsCore } from './effective-posts-core.mts';

export function reviewEffectivePosts(catalog, manifest) {
  return reviewEffectivePostsCore(catalog, manifest, extractPostArticle, postExcerpt);
}

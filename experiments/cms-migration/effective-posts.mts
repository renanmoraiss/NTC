import type { LocalContentPage } from '../../web/src/data/content-contract.ts';
import { extractPostArticle, postExcerpt } from '../../web/src/lib/post-article.ts';
import { reviewEffectivePostsCore } from './effective-posts-core.mts';

export function reviewEffectivePosts(
  catalog: { pages: readonly LocalContentPage[] },
  manifest: readonly { filename: string }[],
) {
  return reviewEffectivePostsCore(catalog, manifest, extractPostArticle, postExcerpt);
}

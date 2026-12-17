import { createContentCollections, type ContentCollection } from './content-model-core.mts';

export { createContentCollections } from './content-model-core.mts';
export {
  validContentSlug,
  validEditorialSlug,
  editorialPath,
  validContentLink,
} from './editorial-routes.mts';

type IdentityBoundary = { collections: [{ slug: 'users' }] };

// Only the trusted closed identity factory supplies the identity boundary.
export function composeContentBoundary<B extends IdentityBoundary>(
  boundary: B,
): Omit<B, 'collections'> & { collections: [B['collections'][0], ...ContentCollection[]] } {
  const { collections, ...rest } = boundary;
  return { ...rest, collections: [collections[0], ...createContentCollections()] };
}

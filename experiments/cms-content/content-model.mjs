import { createNativeMfaBoundary } from './native-mfa-boundary.mts';
import { createContentCollections } from './content-model-core.mts';

export { createContentCollections };
export {
  validContentSlug,
  validEditorialSlug,
  editorialPath,
  validContentLink,
} from './editorial-routes.mts';

// Modelo fechado até a integração de operações reais com MFA/RBAC.
export function createContentBoundary() {
  const boundary = createNativeMfaBoundary();
  boundary.collections.push(...createContentCollections());
  return boundary;
}

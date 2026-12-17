import { createNativeMfaBoundary } from './native-mfa-boundary.mts';
import { composeContentBoundary } from './content-model.mts';

export {
  createContentCollections,
  validContentSlug,
  validEditorialSlug,
  editorialPath,
  validContentLink,
} from './content-model.mts';

// Modelo fechado até a integração de operações reais com MFA/RBAC.
export function createContentBoundary() {
  return composeContentBoundary(createNativeMfaBoundary());
}

import { pt } from '@payloadcms/translations/languages/pt';
import { createContentBoundary } from './content-model.mjs';
import { composeAdminContentBoundary } from './admin-content-boundary-core.mts';

// Composição candidata: a apresentação não altera a autoridade do modelo.
export function createAdminContentBoundary() {
  return composeAdminContentBoundary(createContentBoundary(), pt);
}

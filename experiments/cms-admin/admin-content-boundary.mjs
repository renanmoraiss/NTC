import { pt } from '@payloadcms/translations/languages/pt';
import { createContentBoundary } from './content-model.mjs';
import { createAdminContentAdapter } from './admin-content-boundary.mts';

// Composição candidata: a apresentação não altera a autoridade do modelo.
export const createAdminContentBoundary = createAdminContentAdapter(createContentBoundary, pt);

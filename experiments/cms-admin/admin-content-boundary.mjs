import { pt } from '@payloadcms/translations/languages/pt';
import { createContentBoundary } from './content-model.mts';
import { withAdminCollectionPresentation } from './collection-presentation.mts';

// Composição candidata: a apresentação não altera a autoridade do modelo.
export function createAdminContentBoundary() {
  const boundary = createContentBoundary();
  return {
    ...boundary,
    i18n: { fallbackLanguage: 'pt', supportedLanguages: { pt } },
    admin: {
      ...boundary.admin,
      meta: { titleSuffix: ' | NTC / UNIFEI' },
      importMap: { autoGenerate: false },
    },
    collections: boundary.collections.map(withAdminCollectionPresentation),
  };
}

import { withAdminCollectionPresentation } from './collection-presentation.mts';

type Collection = { slug: string; admin?: object };

// Presentation composition only. Translation data comes from the trusted adapter.
export function composeAdminContentBoundary<C extends Collection, A extends object, T, B extends object>(
  boundary: B & { admin: A; collections: C[] },
  pt: T,
) {
  const { admin, collections, ...rest } = boundary;
  return {
    ...rest,
    i18n: { fallbackLanguage: 'pt' as const, supportedLanguages: { pt } },
    admin: {
      ...admin,
      meta: { titleSuffix: ' | NTC / UNIFEI' },
      importMap: { autoGenerate: false as const },
    },
    collections: collections.map(withAdminCollectionPresentation),
  };
}

// Medição somente leitura. IDs simulados não são relações resolvidas nem dados importáveis.
import { readFileSync } from 'node:fs';
import { reviewEffectivePages } from './effective-pages.mjs';
import { loadEffectivePageSources } from './effective-pages-sources.mjs';
import { reviewEffectivePosts } from './effective-posts.mjs';
import { loadDraftStructureContract } from './payload-contract-schema.mjs';

import { measureDraftCompatibility } from './draft-compatibility-core.mts';

export { measureDraftCompatibility };

export async function loadDraftCompatibilityReport() {
  const input = loadEffectivePageSources();
  const manifest = JSON.parse(readFileSync(new URL('../../web/tests/fixtures/asset-manifest.json', import.meta.url), 'utf8'));
  return measureDraftCompatibility(
    input.catalog,
    reviewEffectivePages(input),
    reviewEffectivePosts(input.catalog, manifest),
    manifest,
    await loadDraftStructureContract(),
  );
}

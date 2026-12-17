// Medição somente leitura. IDs simulados não são relações resolvidas nem dados importáveis.
import { reviewEffectivePages } from './effective-pages.mts';
import { loadEffectivePageSources } from './effective-pages-sources.mts';
import { reviewEffectivePosts } from './effective-posts.mts';
import { loadDraftStructureContract } from './payload-contract-schema.mts';
import { readMigrationManifest } from './migration-source-files.mts';
import { measureDraftCompatibility } from './draft-compatibility-core.mts';

export { measureDraftCompatibility };

export async function loadDraftCompatibilityReport() {
  const input = loadEffectivePageSources();
  const manifest = readMigrationManifest(new URL('../../', import.meta.url));
  return measureDraftCompatibility(
    input.catalog,
    reviewEffectivePages(input),
    reviewEffectivePosts(input.catalog, manifest),
    manifest,
    await loadDraftStructureContract(),
  );
}

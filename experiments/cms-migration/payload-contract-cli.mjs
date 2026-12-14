import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildIdentityPlan } from './identity-plan.mjs';
import { buildPayloadContract } from './payload-contract.mjs';
import { resolveSourceFields } from './source-resolution.mjs';
import { proposePersistentIdentities } from './persistent-identities.mjs';
import { compileInstitutionalBatch } from './institutional-import.mjs';
import { buildImportPreflight } from './import-preflight.mjs';
import { buildOwnerAssignmentTemplate } from './owner-assignment-review.mjs';
import { loadContentCollections } from './payload-contract-schema.mjs';
import { auditMedia, readAsset } from './media-integrity.mjs';
import { reviewEffectivePosts } from './effective-posts.mjs';
import { reviewEffectivePages } from './effective-pages.mjs';
import { loadEffectivePageSources } from './effective-pages-sources.mjs';
import { reviewSpecializedPages } from './specialized-pages.mjs';
import { loadSpecializedPageSources } from './specialized-pages-sources.mjs';

const root = resolve(import.meta.dirname, '../..');
const input = await loadSpecializedPageSources();
const archive = readFileSync(new URL('../../web/src/lib/archive.ts', import.meta.url), 'utf8');
const match = /export const archiveCategories = \{([\s\S]*?)\} as const;/.exec(archive);
if (!match) throw new Error('Taxonomia editorial não reconhecida.');
const categoryTitles = Object.fromEntries(
  [...match[1].matchAll(/^  (?:'([^']+)'|([a-z]+)): '([^']+)',/gm)].map((item) => [
    item[1] || item[2],
    item[3],
  ]),
);
if (Object.keys(categoryTitles).sort().join(',') !== 'compositos,cursos,eventos,ultimas-noticias') {
  throw new Error('Taxonomia editorial alterada; revisar contrato.');
}
const posts = reviewEffectivePosts(input.catalog, input.manifest);
const specialized = reviewSpecializedPages(input);
const mediaAudit = auditMedia(input.manifest, [], (path) => readAsset(root, path));
const plan = buildIdentityPlan({
  ...input,
  categoryTitles,
  posts,
  specialized,
  mediaAudit,
});
const resolution = resolveSourceFields(plan, input, posts, specialized);
const collections = await loadContentCollections();
const report = buildPayloadContract(
  resolution.plan,
  collections,
  reviewEffectivePages(loadEffectivePageSources()),
  posts,
  input.manifest,
);
const identities = proposePersistentIdentities(resolution.plan, report, collections, mediaAudit);
const batch = compileInstitutionalBatch(report, identities, collections);
const preflight = buildImportPreflight(batch, identities);
const ownerAssignmentTemplate = buildOwnerAssignmentTemplate(batch, identities);
console.log(
  JSON.stringify(
    {
      ...report,
      sourceResolution: resolution.review,
      persistentIdentities: identities,
      institutionalBatch: batch,
      importPreflight: preflight,
      ownerAssignmentTemplate,
    },
    null,
    2,
  ),
);
console.error('Pre-importacao: ' + JSON.stringify(preflight.summary));
console.error('Lote institucional: ' + JSON.stringify(batch.summary));
console.error('Identidades persistentes: ' + JSON.stringify(identities.summary));
console.error('Resolução: ' + JSON.stringify(resolution.review.summary));
console.error('Contrato: ' + JSON.stringify(report.summary));
if (
  ownerAssignmentTemplate.readyForImport !== false ||
  ownerAssignmentTemplate.authorized !== 0 ||
  ownerAssignmentTemplate.targetFingerprint !== null ||
  ownerAssignmentTemplate.assignments.length !==
    preflight.records.filter((row) => row.directReasons.includes('pending:owner')).length ||
  ownerAssignmentTemplate.assignments.some((row) => row.ownerAccountId !== null) ||
  preflight.readyForImport !== false ||
  preflight.summary.authorized !== 0 ||
  preflight.summary.records !== batch.summary.records ||
  preflight.summary.blocked !== batch.summary.blocked ||
  preflight.summary.incompatibleMedia !== identities.summary.incompatibleMedia ||
  preflight.summary.recordsWithPendingFields !== report.summary.recordsWithPendingFields ||
  report.summary.records !== plan.records.length ||
  report.summary.blocked !== report.summary.records ||
  report.summary.recordsWithPendingFields !== report.summary.records ||
  report.summary.fieldIssues !== 0 ||
  resolution.review.summary.authorized !== 0 ||
  identities.summary.authorized !== 0 ||
  identities.summary.records !== report.summary.records ||
  batch.summary.records !== report.summary.records ||
  batch.summary.blocked !== report.summary.records ||
  batch.summary.authorized !== 0 ||
  batch.summary.topLevelRelations !== report.summary.symbolicRelations
)
  process.exitCode = 1;

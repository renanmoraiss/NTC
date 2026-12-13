import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildIdentityPlan } from './identity-plan.mjs';
import { buildPayloadContract } from './payload-contract.mjs';
import { resolveSourceFields } from './source-resolution.mjs';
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
const plan = buildIdentityPlan({
  ...input,
  categoryTitles,
  posts,
  specialized,
  mediaAudit: auditMedia(input.manifest, [], (path) => readAsset(root, path)),
});
const resolution = resolveSourceFields(plan, input, posts, specialized);
const report = buildPayloadContract(
  resolution.plan,
  await loadContentCollections(),
  reviewEffectivePages(loadEffectivePageSources()),
  posts,
  input.manifest,
);
console.log(JSON.stringify({ ...report, sourceResolution: resolution.review }, null, 2));
console.error('Resolução: ' + JSON.stringify(resolution.review.summary));
console.error('Contrato: ' + JSON.stringify(report.summary));
if (
  report.summary.records !== plan.records.length ||
  report.summary.blocked !== report.summary.records ||
  report.summary.recordsWithPendingFields !== report.summary.records ||
  report.summary.fieldIssues !== 0 ||
  resolution.review.summary.authorized !== 0
)
  process.exitCode = 1;

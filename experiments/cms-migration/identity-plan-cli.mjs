import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildIdentityPlan } from './identity-plan.mjs';
import { auditMedia, readAsset } from './media-integrity.mjs';
import { reviewEffectivePosts } from './effective-posts.mjs';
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
const report = buildIdentityPlan({
  ...input,
  categoryTitles,
  posts: reviewEffectivePosts(input.catalog, input.manifest),
  specialized: reviewSpecializedPages(input),
  mediaAudit: auditMedia(input.manifest, [], (path) => readAsset(root, path)),
});
console.log(JSON.stringify(report, null, 2));
console.error('Identidades: ' + JSON.stringify(report.summary));
if (report.summary.errors || report.summary.blocked !== report.summary.records)
  process.exitCode = 1;

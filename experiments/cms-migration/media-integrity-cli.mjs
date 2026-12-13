import { resolve } from 'node:path';
import { auditMedia, readAsset } from './media-integrity.mjs';
import { collectMediaReferences } from './media-references.mjs';
import { reviewEffectivePosts } from './effective-posts.mjs';
import { reviewEffectivePages } from './effective-pages.mjs';
import { loadEffectivePageSources } from './effective-pages-sources.mjs';
import { reviewSpecializedPages } from './specialized-pages.mjs';
import { loadSpecializedPageSources } from './specialized-pages-sources.mjs';

const root = resolve(import.meta.dirname, '../..');
const specialized = await loadSpecializedPageSources();
const pages = loadEffectivePageSources();
const input = { ...specialized, visuals: pages.visuals };
const references = collectMediaReferences(
  input,
  reviewEffectivePosts(input.catalog, input.manifest),
  reviewEffectivePages(pages),
  reviewSpecializedPages(specialized),
);
const report = auditMedia(input.manifest, references, (path) => readAsset(root, path));
console.log(JSON.stringify(report, null, 2));
console.error('Mídias: ' + JSON.stringify(report.summary));
if (!report.integrityPassed) process.exitCode = 1;

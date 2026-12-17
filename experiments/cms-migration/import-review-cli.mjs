import { readFileSync } from 'node:fs';
import { readArchiveCategoryTitles } from './archive-taxonomy.mts';
import { createHash } from 'node:crypto';
import { buildImportReview, reviewDependencies, classifySnapshot } from './import-review.mjs';

const root = new URL('../../', import.meta.url);
const sources = {};
function read(path) {
  const bytes = readFileSync(new URL(path, root));
  sources[path] = createHash('sha256').update(bytes).digest('hex');
  return bytes.toString('utf8');
}

const catalog = JSON.parse(read('web/src/data/site-content.json'));
const infrastructure = JSON.parse(read('web/src/data/report-infrastructure.json'));
// Projeção explícita da taxonomia atualmente usada pelo arquivo público.
// Conferir com a fonte original; não executar módulos da aplicação.
const archiveSource = read('web/src/lib/archive.ts');
const titles = readArchiveCategoryTitles(archiveSource);
const plan = buildImportReview(catalog, infrastructure, titles);
console.log(
  JSON.stringify(
    {
      ...plan,
      sources,
      graph: reviewDependencies(plan.records),
      emptySnapshot: classifySnapshot(plan.records),
    },
    null,
    2,
  ),
);

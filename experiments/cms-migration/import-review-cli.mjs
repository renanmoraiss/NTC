import { readFileSync } from 'node:fs';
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
const match = /export const archiveCategories = \{([\s\S]*?)\} as const;/.exec(archiveSource);
if (!match) throw new Error('Taxonomia editorial não reconhecida.');
const titles = Object.fromEntries(
  [...match[1].matchAll(/^  (?:'([^']+)'|([a-z]+)): '([^']+)',/gm)].map((item) => [
    item[1] || item[2],
    item[3],
  ]),
);
if (Object.keys(titles).sort().join(',') !== 'compositos,cursos,eventos,ultimas-noticias') {
  throw new Error('Taxonomia editorial alterada; revisar contrato.');
}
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

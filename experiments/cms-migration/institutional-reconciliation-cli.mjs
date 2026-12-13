import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { reconcileInstitutional } from './institutional-reconciliation.mjs';

const root = new URL('../../', import.meta.url);
const lib = new URL('web/src/lib/', root);
const history = new URL('team-history.ts', lib);
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    // Apenas as duas importações locais sem extensão do módulo histórico.
    if (
      context.parentURL === history.href &&
      (specifier === './current-team' || specifier === './records')
    ) {
      return nextResolve(new URL(specifier + '.ts', history).href, context);
    }
    return nextResolve(specifier, context);
  },
});

let sources;
try {
  const load = (name) => import(new URL(name + '.ts', lib).href);
  const { currentTeam } = await load('current-team');
  const { formerTeam } = await load('team-history');
  const { teamRecords, partnerRecords } = await load('records');
  const { editorialPages } = await load('editorial-pages');
  const { laboratorySlugs } = await load('laboratory-pages');
  const { getPublicationRecords } = await load('publications');
  const read = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
  const catalog = read('web/src/data/site-content.json');
  const page = catalog.pages.find((item) => item.slug === 'publicacoes');
  if (!page) throw new Error('Página Publicações ausente.');
  sources = {
    currentTeam,
    formerTeam,
    teamRecords,
    partnerRecords,
    publications: getPublicationRecords(page.nodes),
    editorialSlugs: Object.keys(editorialPages),
    technicalSlugs: laboratorySlugs,
    catalog,
    infrastructure: read('web/src/data/report-infrastructure.json'),
    manifest: read('web/tests/fixtures/asset-manifest.json'),
  };
} finally {
  hooks.deregister();
}

console.log(JSON.stringify(reconcileInstitutional(sources), null, 2));

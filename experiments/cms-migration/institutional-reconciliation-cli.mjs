import { readFileSync } from 'node:fs';
import { reconcileInstitutional } from './institutional-reconciliation.mjs';
import { currentTeam } from '../../web/src/lib/current-team.ts';
import { formerTeam } from '../../web/src/lib/team-history.ts';
import { teamRecords, partnerRecords } from '../../web/src/lib/records.ts';
import { editorialPages } from '../../web/src/lib/editorial-pages.ts';
import { laboratorySlugs } from '../../web/src/lib/laboratory-pages.ts';
import { getPublicationRecords } from '../../web/src/lib/publications.ts';

const root = new URL('../../', import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
const catalog = read('web/src/data/site-content.json');
const page = catalog.pages.find((item) => item.slug === 'publicacoes');
if (!page) throw new Error('Página Publicações ausente.');
const sources = {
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

console.log(JSON.stringify(reconcileInstitutional(sources), null, 2));

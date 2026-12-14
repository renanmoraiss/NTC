import { readFileSync } from 'node:fs';
import { reconcile } from './reconciliation.mjs';
import { reconcileRoutes, reconcileReportPhotos } from './route-reconciliation.mjs';

const root = new URL('../../', import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
const catalog = read('web/src/data/site-content.json');
const infrastructure = read('web/src/data/report-infrastructure.json');
const manifest = read('web/tests/fixtures/asset-manifest.json');
const report = reconcile(catalog, infrastructure, manifest);
const routes = reconcileRoutes(
  catalog,
  infrastructure,
  read('web/tests/fixtures/route-paths.json'),
  read('web/src/data/legacy-taxonomies.json'),
);
console.log(
  JSON.stringify(
    { ...report, routes, reportPhotos: reconcileReportPhotos(infrastructure, manifest) },
    null,
    2,
  ),
);

import { readFileSync } from 'node:fs';
import { reconcile } from './reconciliation.mjs';

const root = new URL('../../', import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
const report = reconcile(
  read('web/src/data/site-content.json'),
  read('web/src/data/report-infrastructure.json'),
  read('web/tests/fixtures/asset-manifest.json'),
);
console.log(JSON.stringify(report, null, 2));

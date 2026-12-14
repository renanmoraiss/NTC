import { readFileSync } from 'node:fs';
import { transformEditorial } from './semantic-transformation.mjs';

const root = new URL('../../', import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
const catalog = read('web/src/data/site-content.json');
const manifest = read('web/tests/fixtures/asset-manifest.json');
const pages = catalog.pages.map((page) => transformEditorial(page, manifest));
console.log(JSON.stringify({ readyForImport: false, pages }, null, 2));

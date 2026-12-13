import { readFileSync } from 'node:fs';
import { reviewEffectivePosts } from './effective-posts.mjs';

const root = new URL('../../', import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
const report = reviewEffectivePosts(
  read('web/src/data/site-content.json'),
  read('web/tests/fixtures/asset-manifest.json'),
);
console.log(JSON.stringify(report, null, 2));

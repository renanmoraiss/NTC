// Verificação estática independente de Next.js e de conectividade.
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
const root = resolve(import.meta.dirname, '..');
const site = JSON.parse(readFileSync(resolve(root, 'docs/inventory/sitemaps.json'), 'utf8'));
const local = JSON.parse(readFileSync(resolve(root, 'web/src/data/local-content.json'), 'utf8'));
const legacy = JSON.parse(
  readFileSync(resolve(root, 'web/src/data/legacy-taxonomies.json'), 'utf8'),
);
const known = new Set(local.pages.map((p) => p.slug));
const custom = new Set(Object.keys(legacy));
const errors = [];
for (const sitemap of site.sitemaps)
  for (const path of sitemap.urls) {
    const u = new URL(path);
    const [kind, slug] = u.pathname.split('/').filter(Boolean);
    if (!kind) continue;
    if (
      custom.has(kind) &&
      legacy[kind].includes(slug) &&
      existsSync(resolve(root, `web/src/app/${kind}/[slug]/page.tsx`))
    )
      continue;
    if (kind === 'category' && existsSync(resolve(root, 'web/src/app/category/[slug]/page.tsx')))
      continue;
    if (kind === '880-2' && existsSync(resolve(root, 'web/src/app/880-2/page.tsx'))) continue;
    if (kind === 'contato' && existsSync(resolve(root, 'web/src/app/contato/page.tsx'))) continue;
    if (known.has(kind) && existsSync(resolve(root, 'web/src/app/[slug]/page.tsx'))) continue;
    errors.push(path);
  }
const routes = site.sitemaps.reduce((count, s) => count + s.urls.length, 0);
console.log(
  `Sitemap: ${routes} URLs; conteúdo capturado: ${local.pages.length}; tipos personalizados: ${Object.values(legacy).reduce((n, items) => n + items.length, 0)}; sem rota: ${errors.length}`,
);
for (const url of errors) console.error('Sem rota:', url);
if (errors.length) process.exitCode = 1;

// Verificação independente: conteúdo, mídia, rotas e referências desativadas.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const read = (file) => readFileSync(resolve(root, file), 'utf8');
const data = JSON.parse(read('docs/inventory/wordpress-snapshot.json'));
const taxonomies = JSON.parse(read('web/src/data/legacy-taxonomies.json'));
const sitemap = JSON.parse(read('docs/inventory/sitemaps.json'));
const assets = JSON.parse(read('docs/inventory/wordpress-asset-lookup.json'));
const allUrls = sitemap.sitemaps.flatMap((part) => part.urls);
const issues = [];
const counts = { images: 0, uniqueImages: new Set(), links: 0, sourceLinks: 0 };

function verifyAsset(path) {
  if (typeof path !== 'string' || !path.startsWith('/images/')) return;
  counts.images += 1;
  counts.uniqueImages.add(path);
  if (!existsSync(resolve(root, `web/public${path}`))) {
    issues.push(`Imagem ausente: ${path}`);
  }
}

function walkNodes(nodes) {
  for (const node of nodes) {
    if (node.type !== 'element') continue;
    if (node.tag === 'img') verifyAsset(node.attrs.src);
    if (node.tag === 'a' && node.attrs.href) {
      counts.links += 1;
      if (/https?:\/\/(?:www\.)?ntc\.eng\.br\//i.test(node.attrs.href)) {
        counts.sourceLinks += 1;
      }
    }
    walkNodes(node.children);
  }
}

if (allUrls.length !== 83) issues.push('Quantidade de URLs do sitemap mudou.');
if (data.pages.filter((p) => p.kind === 'page').length !== 14)
  issues.push('Falta página institucional.');
if (data.pages.filter((p) => p.kind === 'post').length !== 24)
  issues.push('Falta publicação histórica.');
for (const page of data.pages) walkNodes(page.nodes);

const visual = read('web/src/lib/technical-visuals.ts');
const records = read('web/src/lib/records.ts');
for (const match of [
  ...visual.matchAll(/src:\s*'([^']+)'/g),
  ...records.matchAll(/(?:src|image):\s*'([^']+)'/g),
]) {
  verifyAsset(match[1]);
}
for (const path of Object.values(assets)) verifyAsset(path);
for (const kind of Object.keys(taxonomies)) {
  if (!existsSync(resolve(root, `web/src/app/${kind}/[slug]/page.tsx`))) {
    issues.push(`Rota especial ausente: ${kind}`);
  }
}

const source = resolve(root, 'web/src');
const renderedFiles = [];
function collect(dir) {
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, item.name);
    if (item.isDirectory()) collect(file);
    else if (file.endsWith('.tsx')) renderedFiles.push(file);
  }
}
collect(source);
const forbidden =
  /Prévia local|Consultar.{0,24}site original|ver conte[uú]do hist[oó]rico do site original|O envio de formulários ocorre no site oficial|href=[{]?['"]https?:\/\/(?:www\.)?ntc\.eng\.br\//i;
for (const file of renderedFiles) {
  if (forbidden.test(readFileSync(file, 'utf8'))) {
    issues.push(`Referência da aplicação anterior em ${file.slice(root.length + 1)}`);
  }
}
if (read('web/src/app/layout.tsx').includes('preview-note')) {
  issues.push('Faixa antiga encontrada no layout.');
}

console.log(
  `Migração: ${data.pages.length} conteúdos locais, ${Object.values(taxonomies).reduce((n, x) => n + x.length, 0)} caminhos especiais, ` +
    `${allUrls.length} URLs do sitemap, ${counts.uniqueImages.size} imagens do conteúdo e ${counts.sourceLinks} links de origem para remapeamento, ` +
    `${issues.length} problemas estáticos.`,
);
for (const issue of issues) console.error(issue);
if (issues.length > 0) process.exitCode = 1;

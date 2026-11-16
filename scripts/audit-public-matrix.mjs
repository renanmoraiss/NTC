/** Initialize a preservation matrix from captured public sitemaps without overwriting review work. */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../docs/inventory');
const read = async (name) => JSON.parse(await readFile(path.join(directory, name), 'utf8'));
const { sitemaps } = await read('sitemaps.json');
const pages = await read('pages.json');
const posts = await read('posts.json');
const titles = new Map(
  [...pages.items, ...posts.items].map((item) => [item.link, item.title.rendered]),
);
const rows = [];
for (const sitemap of sitemaps) {
  const type = new URL(sitemap.url).pathname.replace('/wp-sitemap-', '').replace('-1.xml', '');
  for (const url of sitemap.urls) {
    rows.push({
      id: `NTC-${String(rows.length + 1).padStart(3, '0')}`,
      tipo: type,
      url_original: url,
      rota_planejada: new URL(url).pathname,
      conteudo_identificado: titles.get(url) ?? type,
      funcionalidade_existente: type.startsWith('taxonomies')
        ? 'Arquivo de taxonomia'
        : 'Página pública; detalhes a conciliar',
      conteudo_preservado: 'Não validado',
      funcionalidade_implementada: 'Não migrada',
      evidencia: sitemap.url,
      pendencia:
        'Comparar conteúdo integral, mídia, metadados, links e comportamento; validar migração',
      status_validacao: 'Inventariado; migração pendente',
    });
  }
}
const extraRoutes = [
  [
    '/ultimas-noticias/page/2/',
    'Paginação de notícias',
    'https://www.ntc.eng.br/ultimas-noticias/page/2/',
  ],
  ['/author/ntc-adm/', 'Arquivo de autor', 'https://www.ntc.eng.br/ultimas-noticias/'],
  ['/author/ntc-adm/page/2/', 'Paginação de autor', 'https://www.ntc.eng.br/author/ntc-adm/'],
  [
    '/2019/10/16/',
    'Arquivo por data',
    'https://www.ntc.eng.br/mencao-honrosa-8-congresso-brasileiro-de-carbono-2019/',
  ],
];
for (const [route, description, source] of extraRoutes) {
  rows.push({
    id: `NTC-${String(rows.length + 1).padStart(3, '0')}`,
    tipo: 'arquivo-complementar',
    url_original: `https://www.ntc.eng.br${route}`,
    rota_planejada: route,
    conteudo_identificado: description,
    funcionalidade_existente: description,
    conteudo_preservado: 'Não validado',
    funcionalidade_implementada: 'Não migrada',
    evidencia: source,
    pendencia: 'Validar HTTP, conteúdo completo e demais páginas da série',
    status_validacao: 'Link identificado; revisão pendente',
  });
}
const headers = Object.keys(rows[0]);
const escape = (value) => `"${String(value).replaceAll('"', '""')}"`;
const csv =
  [
    headers.map(escape).join(','),
    ...rows.map((row) => headers.map((header) => escape(row[header])).join(',')),
  ].join('\n') + '\n';
await writeFile(path.join(directory, 'matriz-preservacao.csv'), csv, {
  encoding: 'utf8',
  flag: 'wx',
});
console.log(
  `Initialized ${rows.length} preservation rows. Existing matrices are never overwritten.`,
);

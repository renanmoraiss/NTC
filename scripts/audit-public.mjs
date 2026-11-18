/** Public, read-only inventory. No authentication, admin endpoints or form submissions. */
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Ferramenta histórica de migração; nunca executada no site, build ou CI.
// Evita recapturas involuntárias do servidor legado.
if (process.env.NTC_ALLOW_LEGACY_CAPTURE !== 'yes') {
  throw new Error(
    'Captura histórica desativada. Somente execute mediante aprovação explícita e NTC_ALLOW_LEGACY_CAPTURE=yes.',
  );
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'docs', 'inventory');
const imageDirectory = path.join(root, 'web', 'public', 'images');
const origin = 'https://www.ntc.eng.br';
const hash = (value) => createHash('sha256').update(value).digest('hex');
const stamp = new Date().toISOString();
const decode = (value) =>
  value
    .replace(/&#(\d+);/g, (_, number) => String.fromCodePoint(Number(number)))
    .replace(/&#x([a-f\d]+);/gi, (_, number) => String.fromCodePoint(parseInt(number, 16)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#039;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
const plain = (html) =>
  decode(
    html
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
      .replace(/<(?:br|\/p|\/h[1-6]|\/li|\/div)\b[^>]*>/gi, '\n')
      .replace(/<[^>]*>/g, ''),
  )
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
const attrs = (tag) =>
  Object.fromEntries(
    [...tag.matchAll(/([\w:-]+)\s*=\s*["']([^"']*)["']/g)].map(([, key, value]) => [
      key,
      decode(value),
    ]),
  );

async function get(url) {
  const target = new URL(url, origin);
  if (target.origin !== origin || target.pathname.startsWith('/wp-admin'))
    throw new Error('Only public NTC URLs are permitted');
  const response = await fetch(target, { signal: AbortSignal.timeout(30_000), redirect: 'error' });
  if (!response.ok) throw new Error(`${target}: HTTP ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  return {
    body: buffer.toString('utf8'),
    buffer,
    status: response.status,
    headers: response.headers,
    sha256: hash(buffer),
  };
}

async function save(name, content) {
  await writeFile(path.join(output, name), JSON.stringify(content, null, 2) + '\n', 'utf8');
}

await mkdir(output, { recursive: true });
await mkdir(imageDirectory, { recursive: true });
const home = await get('/');
const robots = await get('/robots.txt');
const index = await get('/wp-sitemap.xml');
const sitemapUrls = [...index.body.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]);
const sitemaps = [];
for (const url of sitemapUrls) {
  const result = await get(url);
  const urls = [...result.body.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => decode(match[1]));
  sitemaps.push({ url, status: result.status, sha256: result.sha256, count: urls.length, urls });
}
await save('sitemaps.json', {
  capturedAt: stamp,
  source: `${origin}/wp-sitemap.xml`,
  indexSha256: index.sha256,
  sitemaps,
});

const collections = {};
for (const type of ['pages', 'posts', 'media']) {
  const fields =
    type === 'media'
      ? 'id,slug,link,title,alt_text,media_type,mime_type,source_url,media_details'
      : 'id,slug,link,title,date,modified,status';
  const items = [];
  const evidence = [];
  let pages = 1;
  for (let current = 1; current <= pages; current += 1) {
    const url = `${origin}/wp-json/wp/v2/${type}?per_page=100&page=${current}&_fields=${fields}`;
    const result = await get(url);
    pages = Number(result.headers.get('x-wp-totalpages') ?? 1);
    const parsed = JSON.parse(result.body);
    items.push(
      ...parsed.map((item) => {
        if (type !== 'media') return item;
        // Public image EXIF is unnecessary for inventory; retain dimensions and derivative locations only.
        const { width, height, file, sizes } = item.media_details ?? {};
        return { ...item, media_details: { width, height, file, sizes } };
      }),
    );
    evidence.push({ url, status: result.status, sha256: result.sha256 });
  }
  collections[type] = items;
  await save(`${type}.json`, { capturedAt: stamp, count: items.length, evidence, items });
}

const rest = await get('/wp-json/');
const api = JSON.parse(rest.body);
const types = await get('/wp-json/wp/v2/types');
await save('wordpress-evidence.json', {
  capturedAt: stamp,
  homeStatus: home.status,
  homeSha256: home.sha256,
  server: home.headers.get('server'),
  namespaces: api.namespaces,
  publicRestTypes: Object.keys(JSON.parse(types.body)),
  stylesheets: [...home.body.matchAll(/<link\b[^>]+(?:wp-content)[^>]+>/gi)]
    .map((match) => attrs(match[0]))
    .filter((item) => item.rel === 'stylesheet')
    .map((item) => ({ id: item.id, href: item.href })),
  robots: {
    url: `${origin}/robots.txt`,
    status: robots.status,
    text: robots.body,
    sha256: robots.sha256,
  },
  note: 'Version strings are public asset evidence, not a verified administrative package inventory. No administrative endpoints or form POSTs were accessed.',
});

const formPaths = [
  '/contato/',
  '/analise-termica/',
  '/ensaios-mecanicos/',
  '/caracterizacao-de-materiais/',
  '/processamento-e-fabricacao/',
  '/ensaios-nao-destrutivos/',
  '/projeto-de-p-e-d/',
];
const forms = [];
for (const route of formPaths) {
  const result = await get(route);
  for (const match of result.body.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/gi)) {
    const opening = attrs(match[0].match(/<form\b[^>]*>/i)[0]);
    if (opening.role === 'search' || /search/.test(opening.class ?? '')) continue;
    const fields = [...match[0].matchAll(/<(?:input|textarea|select|button)\b[^>]*>/gi)].map(
      (control) => {
        const values = attrs(control[0]);
        // Never retain runtime nonce/captcha/security-token values, even when publicly rendered.
        const { name, type, placeholder, size, cols, rows, class: className } = values;
        return {
          tag: control[0].match(/^<(\w+)/)[1],
          name,
          type,
          placeholder,
          size,
          cols,
          rows,
          className,
          ariaRequired: values['aria-required'],
        };
      },
    );
    forms.push({
      url: origin + route,
      status: result.status,
      method: opening.method,
      action: opening.action ?? '(current page; script behavior requires validation)',
      className: opening.class,
      fields,
    });
  }
}
await save('forms.json', {
  capturedAt: stamp,
  note: 'Field structures only; no submissions, values, nonce/captcha tokens, recipients or administrative configuration.',
  forms,
});

const homeRest = await get('/wp-json/wp/v2/pages/630?_fields=id,link,title,content');
const homePage = JSON.parse(homeRest.body);
const sourceText = plain(homePage.content.rendered);
await save('home-source.json', {
  capturedAt: stamp,
  sourceUrl: `${origin}/`,
  wordpressId: homePage.id,
  sourceEndpoint: `${origin}/wp-json/wp/v2/pages/630?_fields=id,link,title,content`,
  htmlSha256: home.sha256,
  restSha256: homeRest.sha256,
  note: 'Text extracted from public rendered REST content. HTML tags removed and whitespace normalized; this is evidence for manual comparison, not a claim of complete content preservation. Slider and theme widgets may require the rendered public page.',
  text: sourceText,
  images: [...home.body.matchAll(/<img\b[^>]*>/gi)]
    .map((match) => attrs(match[0]))
    .map(({ src, alt, width, height, srcset }) => ({ src, alt, width, height, srcset })),
  links: [...home.body.matchAll(/<a\b[^>]*>/gi)]
    .map((match) => attrs(match[0]))
    .map(({ href, title, class: className }) => ({ href, title, className })),
});

const assets = [
  ['ntc-logo.png', '/wp-content/uploads/2016/12/logo_ntc-60.png'],
  ['ntc-unifei-logo.png', '/wp-content/uploads/2016/12/logo_ntc-unifei.png'],
  ['ntc-logo-white.png', '/wp-content/uploads/2016/12/logo_ntc-120-bca.png'],
  ['ntc-laboratory-3133.jpg', '/wp-content/uploads/2017/03/IMG_3133.jpg'],
  ['ntc-laboratory-4269.jpg', '/wp-content/uploads/2017/03/IMG_4269.jpg'],
  ['ntc-equipment-9566.jpg', '/wp-content/uploads/2017/03/IMG_9566.jpg'],
];
const downloads = [];
for (const [filename, url] of assets) {
  const result = await get(url);
  await writeFile(path.join(imageDirectory, filename), result.buffer);
  const media = collections.media.find((item) => item.source_url === origin + url);
  downloads.push({
    filename: `web/public/images/${filename}`,
    sourceUrl: origin + url,
    status: result.status,
    bytes: result.buffer.length,
    sha256: result.sha256,
    width: media?.media_details?.width,
    height: media?.media_details?.height,
    note: 'Unmodified public original. Institutional authorization for publication remains to be confirmed; use here is the requested local redesign reference.',
  });
}
await save('downloaded-assets.json', { capturedAt: stamp, assets: downloads });
console.log(
  JSON.stringify({
    sitemapCount: sitemaps.length,
    sitemapUrls: sitemaps.reduce((sum, map) => sum + map.count, 0),
    pages: collections.pages.length,
    posts: collections.posts.length,
    media: collections.media.length,
    forms: forms.length,
    downloadedAssets: downloads.length,
  }),
);

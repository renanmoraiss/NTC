import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { load } from 'cheerio';

// Explicit GET-only capture. Source HTML stays in ignored .local, never in runtime or Git.
// Ferramenta histórica de migração; nunca executada no site, build ou CI.
// Evita recapturas involuntárias do servidor legado.
if (process.env.NTC_ALLOW_LEGACY_CAPTURE !== 'yes') {
  throw new Error(
    'Captura histórica desativada. Somente execute mediante aprovação explícita e NTC_ALLOW_LEGACY_CAPTURE=yes.',
  );
}

const root = resolve(import.meta.dirname, '..');
const origin = 'https://www.ntc.eng.br';
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const normalize = (value) => value.replace(/\s+/g, ' ').trim();
const json = async (path) => JSON.parse(await readFile(resolve(root, path), 'utf8'));
const capturedAt = new Date().toISOString();
const fromCache = process.argv.includes('--from-cache');
const inventoryPages = (await json('docs/inventory/pages.json')).items;
const inventoryPosts = (await json('docs/inventory/posts.json')).items;
const targets = [
  ...inventoryPages
    .filter((page) => !['home', 'contato', '880-2'].includes(page.slug))
    .map((page) => ({ ...page, kind: 'page' })),
  ...inventoryPosts.map((post) => ({ ...post, kind: 'post' })),
];
const localPaths = new Map(targets.map((page) => [`/${page.slug}/`, page.slug]));
localPaths.set('/', 'home');
localPaths.set('/contato/', 'contato');
for (const path of [
  '.local/capture',
  'docs/inventory/local-content',
  'web/src/data',
  'web/public/images/content',
]) {
  await mkdir(resolve(root, path), { recursive: true });
}

async function get(url, binary = false) {
  const parsed = new URL(url);
  if (parsed.origin !== origin || /\/wp-admin(?:\/|$)|wp-login\.php/.test(parsed.pathname))
    throw new Error(`Forbidden capture URL: ${url}`);
  let response;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      response = await fetch(url, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(45000),
        headers: { 'User-Agent': 'NTC-local-content-preservation/1.0' },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const maximumBytes = binary ? 15_000_000 : 5_000_000;
      if (Number(response.headers.get('content-length')) > maximumBytes)
        throw new Error('Response exceeds capture limit');
      const chunks = [];
      let length = 0;
      for await (const chunk of response.body) {
        length += chunk.length;
        if (length > maximumBytes) throw new Error('Response exceeds capture limit');
        chunks.push(chunk);
      }
      const bytes = Buffer.concat(chunks);
      return {
        bytes,
        text: binary ? null : bytes.toString('utf8'),
        contentType: response.headers.get('content-type') ?? '',
      };
    } catch (error) {
      if (attempt === 2) throw new Error(`${url}: ${error.message}`);
    }
  }
}

const assets = new Map();
let existingAssets = [];
try {
  existingAssets = (await json('docs/inventory/local-content/assets.json')).assets;
} catch {
  /* First capture. */
}
const existingByUrl = new Map(existingAssets.map((asset) => [asset.sourceUrl, asset]));

async function imageAsset(raw, base) {
  const url = new URL(raw, base);
  if (['www.ntc.eng.br', 'ntc.eng.br'].includes(url.hostname)) url.protocol = 'https:';
  if (url.hostname === 'ntc.eng.br') url.hostname = 'www.ntc.eng.br';
  if (
    url.origin !== origin ||
    !url.pathname.startsWith('/wp-content/uploads/') ||
    !/\.(?:png|jpe?g|webp|gif)$/i.test(url.pathname)
  )
    return null;
  url.hash = '';
  const sourceUrl = url.href;
  if (assets.has(sourceUrl)) return assets.get(sourceUrl);
  const task = (async () => {
    const old = existingByUrl.get(sourceUrl);
    if (old && fromCache) {
      try {
        if (sha256(await readFile(resolve(root, old.filename))) === old.sha256) return old;
      } catch {
        /* Re-download missing bytes. */
      }
    }
    const result = await get(sourceUrl, true);
    if (!/^image\/(png|jpeg|webp|gif)(?:;|$)/i.test(result.contentType))
      throw new Error(`Unexpected image type: ${sourceUrl}`);
    const basename = `${sha256(sourceUrl).slice(0, 20)}${extname(url.pathname).toLowerCase()}`;
    const filename = `web/public/images/content/${basename}`;
    await writeFile(resolve(root, filename), result.bytes);
    return {
      sourceUrl,
      filename,
      localPath: `/images/content/${basename}`,
      sha256: sha256(result.bytes),
      bytes: result.bytes.length,
      contentType: result.contentType,
    };
  })();
  assets.set(sourceUrl, task);
  return task;
}

const allowedTags = new Set(
  'div section article p h2 h3 h4 h5 h6 a img figure figcaption ul ol li dl dt dd strong b em i u s small span br hr blockquote table caption thead tbody tfoot tr th td sup sub time pre code abbr'.split(
    ' ',
  ),
);
const removedSelector =
  'script,style,svg,object,embed,template,link,meta,noscript,input,textarea,select,button';
const blockTags = new Set(
  'div section article p h1 h2 h3 h4 h5 h6 figure figcaption ul ol li dl dt dd br hr blockquote table caption thead tbody tfoot tr th td pre'.split(
    ' ',
  ),
);
const flattenText = (nodes) =>
  nodes
    .map((node) =>
      node.type === 'text'
        ? node.text
        : `${blockTags.has(node.tag) ? ' ' : ''}${flattenText(node.children)}${blockTags.has(node.tag) ? ' ' : ''}`,
    )
    .join('');
const evidencePages = [];
const pages = [];

for (const target of targets) {
  const sourceUrl = `${origin}/${target.slug}/`;
  const cachePath = resolve(root, '.local/capture', `${target.slug}.html`);
  let html;
  if (fromCache) {
    try {
      html = await readFile(cachePath, 'utf8');
    } catch {
      /* Capture uncached page. */
    }
  }
  if (!html) {
    html = (await get(sourceUrl)).text;
    await writeFile(cachePath, html);
  }
  const $ = load(html);
  const content = $('#content');
  if (content.length !== 1) throw new Error(`Content not found: ${sourceUrl}`);
  const issues = [];
  const forms = [];
  content.find('form').each((index, element) => {
    const form = $(element);
    const fields = [];
    form.find('input,textarea,select').each((_, field) => {
      const item = $(field);
      const type = item.attr('type') || field.tagName;
      if (['hidden', 'submit', 'button', 'reset'].includes(type)) return;
      const id = item.attr('id');
      const explicitLabel = id
        ? form
            .find('label')
            .filter((_, label) => $(label).attr('for') === id)
            .first()
            .text()
        : '';
      const label = normalize(
        explicitLabel ||
          item.closest('label').text() ||
          item.attr('placeholder') ||
          item.attr('name') ||
          '',
      );
      fields.push({
        name: item.attr('name') || '',
        type,
        label,
        required:
          item.is('[required]') ||
          item.attr('aria-required') === 'true' ||
          item.hasClass('validate[required]'),
        options: item
          .find('option')
          .map((_, option) => $(option).text())
          .get(),
      });
    });
    forms.push({
      id: form.attr('id') || `form-${index + 1}`,
      kind: form.hasClass('comment-form') ? 'comments' : 'contact',
      fields,
      sourceUrl,
    });
    issues.push(
      `Formulário ${forms.at(-1).id}: campos e requisitos inventariados; envio permanece no site oficial.`,
    );
  });
  const categorySlugs =
    target.kind === 'post'
      ? [
          ...new Set(
            (content.find('article').first().attr('class') || '')
              .split(/\s+/)
              .filter((value) => /^category-[a-z]/.test(value))
              .map((value) => value.slice(9)),
          ),
        ]
      : [];

  // Independently retained source text, after removing only executable UI and control contents.
  const textClone = content.clone();
  textClone.find(removedSelector).remove();
  const originalSourceText = normalize(textClone.text());
  content.find(removedSelector).remove();
  // Preserve targets that legacy accordion JavaScript used to create at runtime.
  content.find('.wpb_accordion_header a[href^="#"]').each((_, anchor) => {
    const hash = $(anchor).attr('href').slice(1);
    if (
      !content
        .find('[id]')
        .toArray()
        .some((element) => $(element).attr('id') === hash)
    )
      $(anchor).closest('.wpb_accordion_section').attr('id', hash);
  });
  const idMap = new Map();
  const usedIds = new Set();
  content.find('[id]').each((_, element) => {
    const original = $(element).attr('id');
    let local = `${target.slug}--${original}`;
    let suffix = 2;
    while (usedIds.has(local)) local = `${target.slug}--${original}-${suffix++}`;
    usedIds.add(local);
    if (!idMap.has(original)) idMap.set(original, local);
    $(element).attr('id', local);
  });
  const localLinks = new Set();
  const unmappedInternalLinks = new Set();
  const imageByElement = new Map();
  for (const image of content.find('img').toArray()) {
    const raw = $(image).attr('data-src') || $(image).attr('src');
    if (!raw) continue;
    const asset = await imageAsset(raw, sourceUrl);
    if (asset) imageByElement.set(image, asset);
    else issues.push(`Imagem não incorporada: ${raw}`);
  }
  function href(raw) {
    if (!raw || raw.trim() === '#') return undefined;
    let url;
    try {
      url = new URL(raw, sourceUrl);
    } catch {
      return undefined;
    }
    if (
      !['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol) ||
      url.username ||
      url.password
    )
      return undefined;
    if (['www.ntc.eng.br', 'ntc.eng.br'].includes(url.hostname)) {
      url.hostname = 'www.ntc.eng.br';
      url.protocol = 'https:';
      if (/\/wp-admin(?:\/|$)|wp-login\.php/.test(url.pathname)) return undefined;
      const localPath = url.pathname.endsWith('/') ? url.pathname : `${url.pathname}/`;
      if (localPaths.has(localPath)) {
        const slug = localPaths.get(localPath);
        const rawHash = url.hash.slice(1);
        const hash = rawHash
          ? `#${['home', 'contato'].includes(slug) ? rawHash : slug === target.slug ? idMap.get(rawHash) || `${slug}--${rawHash}` : `${slug}--${rawHash}`}`
          : '';
        const local = `${localPath}${url.search}${hash}`;
        localLinks.add(local);
        return local;
      }
      if (!url.pathname.startsWith('/wp-content/uploads/')) unmappedInternalLinks.add(url.href);
    }
    return url.href;
  }
  // Derive the expected text independently from the sanitized DOM, including the
  // explicit replacement for an embed. Never waive the entire preservation check.
  textClone.find('iframe').each((_, element) => {
    const embed = $(element);
    const link = href(embed.attr('src'));
    if (link) embed.replaceWith($('<span>').text(embed.attr('title') || link));
  });
  const sourceText = normalize(textClone.text());
  function convert(element) {
    if (element.type === 'text') return [{ type: 'text', text: element.data }];
    if (element.type !== 'tag') return [];
    const item = $(element);
    let tag = element.tagName.toLowerCase();
    const children = (element.children || []).flatMap(convert);
    if (tag === 'iframe') {
      const src = href(item.attr('src'));
      if (!src) return children;
      issues.push(`Conteúdo incorporado substituído por link explícito: ${src}`);
      return [
        {
          type: 'element',
          tag: 'a',
          attrs: { href: src },
          children: [{ type: 'text', text: item.attr('title') || src }],
        },
      ];
    }
    if (tag === 'form' || tag === 'nav') tag = 'section';
    if (tag === 'label') tag = 'span';
    if (tag === 'h1') tag = 'h2';
    if (!allowedTags.has(tag)) return children;
    const attrs = {};
    for (const attr of ['id', 'title']) if (item.attr(attr)) attrs[attr] = item.attr(attr);
    if (tag === 'a') {
      const link = href(item.attr('href'));
      if (link) attrs.href = link;
      else tag = 'span';
      if (!normalize(item.text()) && item.find('img').length && !attrs.title)
        attrs.title = 'Abrir imagem do acervo';
    }
    if (tag === 'img') {
      const asset = imageByElement.get(element);
      if (!asset) return [];
      attrs.src = asset.localPath;
      attrs.alt = item.attr('alt') ?? '';
      for (const dimension of ['width', 'height'])
        if (/^\d+$/.test(item.attr(dimension) || ''))
          attrs[dimension] = Number(item.attr(dimension));
    }
    for (const [original, prop] of [
      ['colspan', 'colSpan'],
      ['rowspan', 'rowSpan'],
    ])
      if (/^\d+$/.test(item.attr(original) || '')) attrs[prop] = Number(item.attr(original));
    if (['row', 'col', 'rowgroup', 'colgroup'].includes(item.attr('scope')))
      attrs.scope = item.attr('scope');
    if (tag === 'time' && item.attr('datetime')) attrs.dateTime = item.attr('datetime');
    const classes = (item.attr('class') || '').split(/\s+/);
    if (classes.includes('vc_row')) attrs['data-layout'] = 'row';
    if (classes.includes('wpb_column')) attrs['data-layout'] = 'column';
    if (classes.includes('logos-grid')) attrs['data-layout'] = 'logos';
    if (classes.includes('wpb_accordion_section')) attrs['data-layout'] = 'accordion';
    if (classes.includes('wpb_tab')) attrs['data-layout'] = 'tab-panel';
    if (classes.includes('wpb_tabs_nav')) attrs['data-layout'] = 'tabs';
    if (classes.includes('gallery') || classes.includes('items-grid'))
      attrs['data-layout'] = 'gallery';
    if (tag === 'article' && !classes.includes('single-postlike')) attrs['data-layout'] = 'card';
    if (
      tag === 'a' &&
      !normalize(flattenText(children)) &&
      !children.some((child) => child.type === 'element' && child.tag === 'img')
    )
      return children;
    if (
      !['img', 'br', 'hr'].includes(tag) &&
      !attrs.id &&
      children.every((child) => child.type === 'text' && !child.text.trim())
    )
      return children;
    return [{ type: 'element', tag, attrs, children }];
  }
  const nodes = content.contents().toArray().flatMap(convert);
  // Preserve whitespace-only text nodes, so no words are joined or silently rewritten.
  const text = normalize(flattenText(nodes));
  const plainTreeText = normalize(
    (function collect(items) {
      return items
        .map((node) => (node.type === 'text' ? node.text : collect(node.children)))
        .join('');
    })(nodes),
  );
  if (plainTreeText !== sourceText) throw new Error(`Source text mismatch: ${target.slug}`);
  const sourceSha256 = sha256(html);
  const textSha256 = sha256(text);
  const title = load(`<span>${target.title.rendered}</span>`).text();
  pages.push({
    slug: target.slug,
    title,
    sourceUrl,
    localPath: `/${target.slug}/`,
    kind: target.kind,
    date: target.date,
    modified: target.modified,
    sourceSha256,
    textSha256,
    nodes,
    forms,
    categorySlugs,
    localLinks: [...localLinks],
    unmappedInternalLinks: [...unmappedInternalLinks],
    issues,
  });
  evidencePages.push({
    slug: target.slug,
    sourceUrl,
    sourceSha256,
    sourceText,
    originalSourceText,
    text,
    textSha256,
    sourceTextSha256: sha256(sourceText),
    imageCount: imageByElement.size,
    issues,
  });
  console.log(
    `Captured ${pages.length}/${targets.length}: ${target.slug} (${imageByElement.size} images)`,
  );
}
const assetList = await Promise.all([...assets.values()]);
for (const [path, value] of [
  ['docs/inventory/wordpress-snapshot.json', { schemaVersion: 1, capturedAt, pages }],
  [
    'docs/inventory/local-content/pages.json',
    {
      capturedAt,
      source: origin,
      normalization:
        'text is AST block-aware whitespace-normalized; sourceText is independent sanitized DOM text with whitespace normalized. Both hashes use UTF-8 SHA256.',
      pages: evidencePages,
    },
  ],
  ['docs/inventory/local-content/assets.json', { capturedAt, assets: assetList }],
])
  await writeFile(resolve(root, path), `${JSON.stringify(value, null, 2)}\n`);
console.log(
  `Completed: ${pages.length} pages, ${assetList.length} local images (${assetList.reduce((total, asset) => total + asset.bytes, 0)} bytes).`,
);

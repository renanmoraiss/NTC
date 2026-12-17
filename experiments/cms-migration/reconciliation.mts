// Inventário somente leitura; não constitui autorização de importação.
type Row = Record<string, unknown>;
type Issue = { code: string; source: string; original: unknown };
type InventoryRecord = { collection: string; key: string; source: string; laboratory: string | null };

export function reconcile(
  catalog: { pages?: unknown } | null | undefined,
  infrastructure: { labs?: unknown; common?: unknown; software?: unknown } | null | undefined,
  manifest: unknown,
) {
  const issues: Issue[] = [];
  const records: InventoryRecord[] = [];
  const ids = new Set<string>();
  const categories = new Set<string>();
  const media = new Set<string>();
  const counts = { pages: 0, posts: 0, forms: 0, links: 0, images: 0 };
  const issue = (code: string, source: string, original: unknown) =>
    issues.push({ code, source, original: original ?? null });
  const array = (value: unknown, source: string): unknown[] => {
    if (Array.isArray(value)) return value;
    issue('invalid-array', source, value);
    return [];
  };
  const object = (value: unknown, source: string): value is Row => {
    if (value && typeof value === 'object' && !Array.isArray(value)) return true;
    issue('invalid-record', source, value);
    return false;
  };
  const validSlug = (value: unknown): value is string =>
    typeof value === 'string' && value.length <= 160 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
  const nonempty = (value: unknown): value is string =>
    typeof value === 'string' && value.trim().length > 0;
  const record = (
    collection: string,
    key: string,
    source: string,
    laboratory: string | null = null,
  ) => {
    const id = collection + ':' + key;
    if (ids.has(id)) {
      issue('duplicate-identity', source, id);
      return;
    }
    ids.add(id);
    records.push({ collection, key, source, laboratory });
  };
  for (const [index, item] of array(manifest, 'manifest').entries()) {
    const source = `manifest/${index}`;
    if (!object(item, source)) continue;
    const filename = item.filename;
    if (
      typeof filename !== 'string' ||
      !filename.startsWith('web/public/images/') ||
      filename.includes('..') ||
      /[\\\s]/u.test(filename)
    ) {
      issue('invalid-media-path', source, filename);
      continue;
    }
    if (media.has(filename)) issue('duplicate-media-path', source, filename);
    media.add(filename);
    if (
      !/^[a-f0-9]{64}$/.test(String(item.sha256 ?? '')) &&
      !/^[a-f0-9]{40}$/.test(String(item.gitSha ?? ''))
    ) {
      issue('invalid-media-digest', source, filename);
    }
  }
  const visit = (node: unknown, source: string): void => {
    if (!object(node, source)) return;
    if (node.type === 'text' || node.type === 'textarea') return;
    if (node.type !== 'element') {
      issue('unknown-node', source, node.type);
      return;
    }
    if (!object(node.attrs, source + '/attrs')) return;
    const attrs = node.attrs;
    if (Object.hasOwn(attrs, 'href')) {
      counts.links++;
      const href = attrs.href;
      // HTTPS requires the full URL parser in the later mapping step.
      if (typeof href === 'string' && href.startsWith('https://')) {
        issue('https-review', source + '/attrs/href', href);
      } else if (
        typeof href !== 'string' ||
        href.length > 2048 ||
        !/^\/(?:[a-zA-Z0-9_-]+\/)*(?:[a-zA-Z0-9_-]+\/?)?(?:#[a-zA-Z0-9_-]+)?$/.test(href)
      ) {
        issue('link-incompatible', source + '/attrs/href', href);
      }
    }
    if (node.tag === 'img') {
      counts.images++;
      const src = attrs.src;
      if (typeof src !== 'string' || !media.has('web/public' + src)) {
        issue('media-reference', source + '/attrs/src', src);
      }
      if (!nonempty(attrs.alt) || attrs.alt === 'null') {
        issue('media-alt-review', source + '/attrs/alt', attrs.alt);
      }
    }
    for (const [index, child] of array(node.children, source + '/children').entries()) {
      visit(child, `${source}/children/${index}`);
    }
  };
  const publicPaths = new Set<unknown>();
  for (const [index, page] of array(catalog?.pages, 'catalog/pages').entries()) {
    const source = `catalog/pages/${index}`;
    if (!object(page, source)) continue;
    if (!validSlug(page.slug)) issue('invalid-slug', source, page.slug);
    else record('entries', page.slug, source);
    if (!nonempty(page.title)) issue('missing-title', source, page.title);
    if (page.kind === 'page') counts.pages++;
    else if (page.kind === 'post') counts.posts++;
    else issue('invalid-kind', source, page.kind);
    if (page.localPath !== '/' + String(page.slug) + '/')
      issue('path-mismatch', source, page.localPath);
    if (publicPaths.has(page.localPath)) issue('duplicate-path', source, page.localPath);
    publicPaths.add(page.localPath);
    const forms = array(page.forms, source + '/forms');
    if (forms.length) {
      counts.forms++;
      issue('forms-review', source + '/forms', forms.length);
    }
    for (const category of array(page.categorySlugs, source + '/categorySlugs')) {
      if (!validSlug(category)) issue('invalid-category', source, category);
      else categories.add(category);
    }
    for (const [position, node] of array(page.nodes, source + '/nodes').entries()) {
      visit(node, `${source}/nodes/${position}`);
    }
  }
  for (const category of [...categories].sort()) record('categories', category, 'catalog');
  const equipment = (
    items: unknown,
    source: string,
    namespace: string,
    laboratory: string | null = null,
  ) => {
    for (const [index, item] of array(items, source).entries()) {
      const location = `${source}/${index}`;
      if (!object(item, location)) continue;
      if (
        typeof item.item !== 'number' ||
        !Number.isSafeInteger(item.item) ||
        item.item < 1 ||
        !nonempty(item.name)
      ) {
        issue('invalid-equipment', location, item.item);
      } else record('equipment', `${namespace}-${item.item}`, location, laboratory);
    }
  };
  for (const [index, lab] of array(infrastructure?.labs, 'infrastructure/labs').entries()) {
    const source = `infrastructure/labs/${index}`;
    if (!object(lab, source)) continue;
    if (!validSlug(lab.slug)) issue('invalid-lab-slug', source, lab.slug);
    else {
      record('laboratories', lab.slug, source);
      equipment(lab.equipment, source + '/equipment', 'lab-' + lab.slug, lab.slug);
    }
  }
  equipment(infrastructure?.common, 'infrastructure/common', 'common');
  for (const [index, item] of array(
    infrastructure?.software,
    'infrastructure/software',
  ).entries()) {
    const source = `infrastructure/software/${index}`;
    if (!object(item, source)) continue;
    if (!nonempty(item.name)) issue('invalid-software', source, item.name);
    else record('software-inventory', item.name, source);
  }
  return {
    schemaVersion: 1 as const,
    readyForImport: false as const,
    counts: { ...counts, categories: categories.size, manifest: media.size },
    records,
    issues,
  };
}

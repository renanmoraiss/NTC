// Reconciliação de referências; não é verificação HTTP nem autorização de publicação.
export function reconcileRoutes(catalog, infrastructure, legacyPaths, taxonomy) {
  const issues = [];
  const routes = new Map();
  const canonical = new Set();
  const historical = new Set();
  const removed = new Set([
    '1267',
    'em-breve',
    'em-breve-2',
    'em-breve-3',
    'em-breve-4',
    'em-breve-5',
  ]);
  const categories = new Set(['compositos', 'eventos', 'cursos', 'ultimas-noticias']);
  const valid = (path) => typeof path === 'string' && /^\/(?:[a-z0-9_-]+\/)*$/.test(path);
  const add = (path, kind, target = path) => {
    if (!valid(path) || !valid(target)) {
      issues.push({ code: 'invalid-route', path, target });
      return;
    }
    if (routes.has(path)) {
      issues.push({ code: 'route-collision', path, kind });
      return;
    }
    routes.set(path, { path, kind, target });
  };
  for (const page of catalog.pages) {
    if (page.localPath !== `/${page.slug}/` || removed.has(page.slug)) {
      issues.push({ code: 'invalid-editorial-path', path: page.localPath });
      continue;
    }
    add(page.localPath, 'editorial');
    canonical.add(page.localPath);
  }
  for (const path of legacyPaths) {
    if (!valid(path)) {
      issues.push({ code: 'invalid-historical-path', path });
      continue;
    }
    if (historical.has(path)) {
      issues.push({ code: 'duplicate-historical-path', path });
      continue;
    }
    historical.add(path);
    if (canonical.has(path)) continue;
    const [kind, slug, ...rest] = path.split('/').filter(Boolean);
    if (path === '/' || path === '/contato/') add(path, 'application');
    else if (path === '/880-2/') add(path, 'redirect', '/');
    else if (removed.has(kind) && !slug) add(path, 'redirect', '/cursos/');
    else if (
      rest.length === 0 &&
      slug &&
      Object.hasOwn(taxonomy, kind) &&
      taxonomy[kind].includes(slug)
    ) {
      if (kind === 'dt_logos' || kind === 'dt_logos_category') add(path, 'redirect', '/parceiros/');
      else add(path, 'legacy-directory');
    } else if (kind === 'category' && categories.has(slug) && rest.length === 0) {
      add(path, 'archive');
    } else issues.push({ code: 'unmapped-historical-path', path });
  }
  for (const path of canonical) {
    if (!historical.has(path)) issues.push({ code: 'editorial-outside-fixture', path });
  }
  for (const [kind, slugs] of Object.entries(taxonomy)) {
    for (const slug of slugs) {
      const path = `/${kind}/${slug}/`;
      if (!historical.has(path)) issues.push({ code: 'taxonomy-outside-fixture', path });
    }
  }
  for (const path of ['/busca/', '/como-solicitar-servicos/', '/gestao-da-qualidade/']) {
    add(path, 'application');
  }
  for (const lab of infrastructure.labs) add(`/laboratorios/${lab.slug}/`, 'physical-laboratory');
  for (const slug of ['ntc-adm', 'ntc-admin', 'ntc-engenharia']) add(`/author/${slug}/`, 'archive');
  const news = catalog.pages.filter(
    (page) => page.kind === 'post' && !page.categorySlugs.includes('eventos'),
  );
  const pages = Math.ceil(news.length / 10);
  for (let page = 2; page <= pages; page++) {
    if (/^[2-9][0-9]*$/.test(String(page))) add(`/ultimas-noticias/page/${page}/`, 'archive');
  }
  for (const route of routes.values()) {
    if (route.kind === 'redirect') {
      const target = routes.get(route.target);
      if (!target || target.kind === 'redirect') {
        issues.push({ code: 'invalid-redirect-target', path: route.path, target: route.target });
      }
    }
  }
  return {
    historicalCount: historical.size,
    historicalMapped: [...historical].filter((path) => routes.has(path)).length,
    routes: [...routes.values()],
    issues,
  };
}

export function reconcileReportPhotos(infrastructure, manifest) {
  const assets = new Set(manifest.map((item) => item.filename));
  const references = [];
  const issues = [];
  const add = (id, source) => {
    if (!Number.isSafeInteger(id) || id < 1) {
      issues.push({ code: 'invalid-photo-id', source, id: id ?? null });
      return;
    }
    const filename = `web/public/images/relatorio-ntc/foto-${String(id).padStart(3, '0')}.webp`;
    references.push({ id, source, filename, inManifest: assets.has(filename) });
  };
  for (const [index, photo] of infrastructure.hangarPhotos.entries()) {
    add(photo.id, `hangarPhotos/${index}`);
  }
  for (const [index, lab] of infrastructure.labs.entries()) {
    for (const [position, photo] of lab.photos.entries())
      add(photo.id, `labs/${index}/photos/${position}`);
    for (const [position, item] of lab.equipment.entries())
      add(item.photo, `labs/${index}/equipment/${position}`);
  }
  for (const [index, item] of infrastructure.common.entries()) add(item.photo, `common/${index}`);
  const unique = new Set(references.map((item) => item.id));
  const present = new Set(references.filter((item) => item.inManifest).map((item) => item.id));
  return {
    references,
    uniqueIds: unique.size,
    manifestIds: present.size,
    absentIds: [...unique].filter((id) => !present.has(id)),
    issues,
  };
}

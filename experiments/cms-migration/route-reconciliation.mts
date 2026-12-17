// Reconciliação de referências; não é verificação HTTP nem autorização de publicação.
import {
  editorialAliases,
  fixedApplicationPaths,
  validEditorialSlug,
} from '../cms-content/editorial-routes.mts';

type Route = { path: string; kind: string; target: string };
type RouteIssue = { code: string; path: unknown; target?: unknown; kind?: string };
type PhotoIssue = { code: string; source: string; id: unknown };
type PhotoReference = { id: number; source: string; filename: string; inManifest: boolean };
type Catalog = {
  pages: readonly {
    slug: string;
    localPath: string;
    kind: string;
    categorySlugs: readonly string[];
  }[];
};
type Infrastructure = {
  labs: readonly { slug: string }[];
};
type PhotoInfrastructure = {
  hangarPhotos: readonly { id: unknown }[];
  labs: readonly {
    photos: readonly { id: unknown }[];
    equipment: readonly { photo?: unknown }[];
  }[];
  common: readonly { photo?: unknown }[];
};

export function reconcileRoutes(
  catalog: Catalog,
  infrastructure: Infrastructure,
  legacyPaths: readonly unknown[],
  taxonomy: Readonly<Record<string, readonly string[]>>,
) {
  const issues: RouteIssue[] = [];
  const routes = new Map<string, Route>();
  const canonical = new Set<string>();
  const historical = new Set<string>();
  const categories = new Set(['compositos', 'eventos', 'cursos', 'ultimas-noticias']);
  const valid = (path: unknown): path is string =>
    typeof path === 'string' && /^\/(?:[a-z0-9_-]+\/)*$/.test(path);
  const add = (path: string, kind: string, target = path) => {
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
    if (page.localPath !== `/${page.slug}/` || !validEditorialSlug(page.slug)) {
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
    if (fixedApplicationPaths.includes(path)) add(path, 'application');
    else if (kind && !slug && Object.hasOwn(editorialAliases, kind))
      add(path, 'redirect', editorialAliases[kind as keyof typeof editorialAliases]);
    else if (
      rest.length === 0 &&
      slug &&
      kind &&
      Object.hasOwn(taxonomy, kind) &&
      taxonomy[kind]?.includes(slug)
    ) {
      if (kind === 'dt_logos' || kind === 'dt_logos_category') add(path, 'redirect', '/parceiros/');
      else add(path, 'legacy-directory');
    } else if (kind === 'category' && slug && categories.has(slug) && rest.length === 0) {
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
  for (const path of fixedApplicationPaths) {
    if (!routes.has(path)) add(path, 'application');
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

export function reconcileReportPhotos(
  infrastructure: PhotoInfrastructure,
  manifest: readonly { filename: string }[],
) {
  const assets = new Set(manifest.map((item) => item.filename));
  const references: PhotoReference[] = [];
  const issues: PhotoIssue[] = [];
  const add = (id: unknown, source: string) => {
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) {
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

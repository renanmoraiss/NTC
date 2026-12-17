// Contrato de revisão somente leitura. Nenhum acesso a PostgreSQL ou Payload.
import { validContentSlug, validEditorialSlug } from '../cms-content/editorial-routes.mts';

type Row = Record<string, unknown>;
type Identity = { collection: string; key: string };
type Relation = Identity & { field: string };
type GraphRecord = Identity & { relations: readonly Relation[]; blockers: readonly string[] };
type ReviewRecord = GraphRecord & { source: string; data: Row };
type Snapshot = Identity & { source: string; data: Row; relations: readonly Relation[]; managed?: boolean };
type Issue = { code: string; id: string; field?: string; target?: string };
type State = 'blocked' | 'conflict' | 'create-candidate' | 'same-candidate';
type Equipment = {
  item: number;
  name: unknown;
  brand?: unknown;
  model?: unknown;
  year?: unknown;
  notes?: unknown;
  photo?: unknown;
};
type Catalog = {
  pages: readonly {
    slug: string;
    title: unknown;
    kind: string;
    localPath: string;
    date: unknown;
    modified: unknown;
    categorySlugs: readonly string[];
    forms?: readonly unknown[];
  }[];
};
type Infrastructure = {
  labs: readonly {
    slug: string;
    name: unknown;
    code: unknown;
    area: unknown;
    description: unknown;
    installations: unknown;
    pnipe?: unknown;
    photos: readonly unknown[];
    techniques: readonly string[];
    equipment: readonly Equipment[];
  }[];
  common: readonly Equipment[];
  software: readonly unknown[];
};

export function buildImportReview(
  catalog: Catalog,
  infrastructure: Infrastructure,
  categoryTitles: Readonly<Row>,
) {
  const records: ReviewRecord[] = [];
  const issues: Issue[] = [];
  const deferred: { source: string; reason: string }[] = [];
  const text = (value: unknown, max: number) =>
    typeof value === 'string' && !!value.trim() && value.length <= max;
  const slug = validContentSlug;
  const categories = new Set(catalog.pages.flatMap((page) => page.categorySlugs));
  const technical = [
    'analise-termica',
    'processamento-e-fabricacao',
    'ensaios-mecanicos',
    'ensaios-nao-destrutivos',
  ];
  const add = (
    collection: string,
    key: string,
    source: string,
    data: Row,
    relations: readonly Relation[] = [],
    blockers: readonly string[] = [],
  ) => {
    const reasons = [...blockers];
    if (!slug(key)) reasons.push('invalid-slug');
    if (!text(data.title, 300)) reasons.push('invalid-title');
    records.push({ collection, key, source, data, relations, blockers: reasons });
  };
  const relation = (field: string, collection: string, key: string): Relation => ({
    field,
    collection,
    key,
  });
  for (const key of [...categories].sort()) {
    const title = Object.hasOwn(categoryTitles, key) ? categoryTitles[key] : null;
    add(
      'categories',
      key,
      'archiveCategories/' + key,
      { title },
      [],
      title ? [] : ['category-title-review'],
    );
  }
  for (const key of Object.keys(categoryTitles).sort()) {
    if (!categories.has(key))
      deferred.push({
        source: 'archiveCategories/' + key,
        reason: 'archive-without-catalog-members',
      });
  }
  for (const [index, page] of catalog.pages.entries()) {
    const source = `catalog/pages/${index}`;
    const blockers = ['editorial-equivalence-review'];
    if (!['page', 'post'].includes(page.kind)) blockers.push('invalid-kind');
    if (page.localPath !== `/${page.slug}/` || !validEditorialSlug(page.slug))
      blockers.push('invalid-editorial-path');
    if (!text(page.date, 40) || !text(page.modified, 40)) blockers.push('source-date-review');
    if (page.forms?.length) blockers.push('forms-review');
    add(
      'entries',
      page.slug,
      source,
      {
        title: page.title,
        kind: page.kind,
        sourceDate: page.date,
        sourceModified: page.modified,
      },
      page.categorySlugs.map((key) => relation('categories', 'categories', key)),
      blockers,
    );
  }
  for (const key of technical) {
    const page = catalog.pages.find((item) => item.slug === key);
    add(
      'services',
      key,
      'laboratoryPages/' + key,
      { title: page?.title ?? null },
      [relation('page', 'entries', key)],
      ['technical-content-review'],
    );
  }
  const equipment = (
    items: readonly Equipment[],
    source: string,
    namespace: string,
    laboratory: string | null = null,
  ) => {
    for (const [index, item] of items.entries()) {
      const position = `${source}/${index}`;
      const blockers: string[] = [];
      if (!Number.isSafeInteger(item.item) || item.item < 1) blockers.push('invalid-item-number');
      const data: Row = { title: item.name, kind: laboratory ? 'equipment' : 'resource' };
      for (const field of ['brand', 'model'] as const) {
        if (item[field] !== undefined) {
          data[field] = item[field];
          if (!text(item[field], 300)) blockers.push('invalid-' + field);
        }
      }
      if (item.year !== undefined) {
        data.year = item.year;
        if (
          typeof item.year !== 'number' ||
          !Number.isInteger(item.year) ||
          item.year < 1800 ||
          item.year > 2100
        )
          blockers.push('invalid-year');
      }
      if (item.notes !== undefined) {
        data.description = item.notes;
        if (!text(item.notes, 16000)) blockers.push('notes-review');
      }
      if (item.photo !== undefined) blockers.push('equipment-photo-review');
      add(
        'equipment',
        `${namespace}-${item.item}`,
        position,
        data,
        laboratory ? [relation('laboratory', 'laboratories', laboratory)] : [],
        blockers,
      );
    }
  };
  for (const [index, lab] of infrastructure.labs.entries()) {
    const source = `infrastructure/labs/${index}`;
    const blockers = ['laboratory-source-review'];
    const data = {
      title: lab.name,
      code: lab.code,
      area: lab.area,
      description: lab.description,
      installations: lab.installations,
    };
    if (!text(lab.code, 80) || !text(lab.area, 80)) blockers.push('laboratory-metadata-review');
    if (!text(lab.description, 16000) || !text(lab.installations, 16000))
      blockers.push('laboratory-text-review');
    if (lab.pnipe !== undefined) blockers.push('registry-link-review');
    if (lab.photos.length) blockers.push('laboratory-photo-review');
    add(
      'laboratories',
      lab.slug,
      source,
      data,
      lab.techniques.map((key) => relation('services', 'services', key)),
      blockers,
    );
    equipment(lab.equipment, source + '/equipment', 'lab-' + lab.slug, lab.slug);
  }
  equipment(infrastructure.common, 'infrastructure/common', 'common');
  for (const [index] of infrastructure.software.entries()) {
    deferred.push({
      source: `infrastructure/software/${index}`,
      reason: 'software-stable-identity-review',
    });
  }
  for (const collection of ['people', 'partners', 'publications', 'projects', 'media']) {
    deferred.push({ source: collection, reason: 'collection-mapping-not-finalized' });
  }
  return { schemaVersion: 1 as const, readyForImport: false as const, records, deferred, issues };
}

const idOf = (record: Identity) => `${record.collection}:${record.key}`;

export function reviewDependencies(records: readonly GraphRecord[]) {
  const issues: Issue[] = [];
  const byKey = new Map<string, GraphRecord>();
  const ordered: string[] = [];
  const blocked = new Set<string>();
  const validKey = (value: unknown) =>
    typeof value === 'string' && value.length <= 160 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
  const relationTypes: Record<string, Record<string, readonly [string, boolean]>> = {
    entries: { categories: ['categories', true] },
    services: { page: ['entries', false] },
    laboratories: { services: ['services', true] },
    equipment: { laboratory: ['laboratories', false] },
    categories: {},
  };
  for (const record of records) {
    const id = idOf(record);
    if (
      !Object.hasOwn(relationTypes, record.collection) ||
      !validKey(record.key) ||
      !Array.isArray(record.relations) ||
      !Array.isArray(record.blockers)
    ) {
      issues.push({ code: 'invalid-record-contract', id });
      blocked.add(id);
      continue;
    }
    if (byKey.has(id)) {
      issues.push({ code: 'duplicate-record-key', id });
      blocked.add(id);
      continue;
    }
    byKey.set(id, record);
    if (record.blockers.length) blocked.add(id);
  }
  const edges = new Map<string, string[]>();
  for (const [id, record] of byKey) {
    const dependencies: string[] = [];
    const fields = new Map<string, Set<string>>();
    const rules = relationTypes[record.collection];
    for (const ref of record.relations) {
      const rule = ref && rules && Object.hasOwn(rules, ref.field) && rules[ref.field];
      if (!rule) {
        issues.push({ code: 'invalid-relation-field', id });
        blocked.add(id);
        continue;
      }
      const [collection, many] = rule;
      const target = idOf(ref);
      const used = fields.get(ref.field) ?? new Set<string>();
      if (
        ref.collection !== collection ||
        !validKey(ref.key) ||
        used.has(target) ||
        (!many && used.size)
      ) {
        issues.push({ code: 'invalid-or-duplicate-relation', id, field: ref.field });
        blocked.add(id);
        continue;
      }
      used.add(target);
      fields.set(ref.field, used);
      if (!byKey.has(target)) {
        issues.push({ code: 'missing-relation-target', id, target });
        blocked.add(id);
      } else dependencies.push(target);
    }
    edges.set(id, dependencies);
  }
  const active = new Set<string>();
  const visited = new Set<string>();
  const visit = (id: string): void => {
    if (visited.has(id)) return;
    if (active.has(id)) {
      issues.push({ code: 'dependency-cycle', id });
      blocked.add(id);
      return;
    }
    active.add(id);
    const dependencies = edges.get(id);
    if (!dependencies) throw new Error('Missing review dependency');
    for (const target of dependencies) {
      visit(target);
      if (blocked.has(target)) blocked.add(id);
    }
    active.delete(id);
    visited.add(id);
    ordered.push(id);
  };
  for (const id of [...byKey.keys()].sort()) visit(id);
  return { order: ordered, blocked: ordered.filter((id) => blocked.has(id)), issues };
}

export function classifySnapshot(
  records: readonly ReviewRecord[],
  existing: readonly Snapshot[] = [],
) {
  // Classificação hipotética, não autorização nem operação no banco.
  const graph = reviewDependencies(records);
  const existingById = new Map<string, Snapshot>();
  const duplicates = new Set<string>();
  // Keep legacy snapshot equality separate from canonical-fingerprint.mts.
  const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((key) => [key, canonical(Reflect.get(value, key))]),
      );
    }
    return value;
  };
  const equal = (left: unknown, right: unknown) =>
    JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
  for (const row of existing) {
    const id = idOf(row);
    if (existingById.has(id)) duplicates.add(id);
    existingById.set(id, row);
  }
  const byId = new Map(records.map((record) => [idOf(record), record]));
  const states = new Map<string, State>();
  const operations = graph.order.map((id) => {
    const record = byId.get(id);
    if (!record) throw new Error('Missing review record');
    const old = existingById.get(id);
    let state: State;
    if (
      graph.blocked.includes(id) ||
      graph.issues.length ||
      record.relations.some((ref) => {
        const dependency = states.get(idOf(ref));
        return dependency === 'blocked' || dependency === 'conflict';
      })
    ) {
      state = 'blocked';
    } else if (duplicates.has(id)) state = 'conflict';
    else if (!old) state = 'create-candidate';
    else if (
      old.source !== record.source ||
      old.managed !== true ||
      !equal(old.data, record.data) ||
      !equal(old.relations, record.relations)
    )
      state = 'conflict';
    else state = 'same-candidate';
    states.set(id, state);
    return { id, state };
  });
  return {
    readyForImport: false as const,
    operations,
    untouched: [...existingById.keys()].filter((id) => !byId.has(id)).sort(),
    issues: graph.issues,
  };
}

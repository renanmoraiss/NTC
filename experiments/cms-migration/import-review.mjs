// Contrato de revisão somente leitura. Nenhum acesso a PostgreSQL ou Payload.
export function buildImportReview(catalog, infrastructure, categoryTitles) {
  const records = [];
  const issues = [];
  const deferred = [];
  const text = (value, max) => typeof value === 'string' && !!value.trim() && value.length <= max;
  const slug = (value) => text(value, 160) && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
  const categories = new Set(catalog.pages.flatMap((page) => page.categorySlugs));
  const technical = [
    'analise-termica',
    'processamento-e-fabricacao',
    'ensaios-mecanicos',
    'ensaios-nao-destrutivos',
  ];
  const reserved = new Set([
    '1267',
    '880-2',
    'admin',
    'api',
    'busca',
    'category',
    'contato',
    'como-solicitar-servicos',
    'em-breve',
    'em-breve-2',
    'em-breve-3',
    'em-breve-4',
    'em-breve-5',
    'equipe',
    'feed',
    'gestao-da-qualidade',
    'home',
    'laboratorios',
    'search',
    'sitemap',
    'tag',
  ]);
  const add = (collection, key, source, data, relations = [], blockers = []) => {
    const reasons = [...blockers];
    if (!slug(key)) reasons.push('invalid-slug');
    if (!text(data.title, 300)) reasons.push('invalid-title');
    records.push({ collection, key, source, data, relations, blockers: reasons });
  };
  const relation = (field, collection, key) => ({ field, collection, key });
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
    if (page.localPath !== `/${page.slug}/` || reserved.has(page.slug))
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
  const equipment = (items, source, namespace, laboratory = null) => {
    for (const [index, item] of items.entries()) {
      const position = `${source}/${index}`;
      const blockers = [];
      if (!Number.isSafeInteger(item.item) || item.item < 1) blockers.push('invalid-item-number');
      const data = { title: item.name, kind: laboratory ? 'equipment' : 'resource' };
      for (const field of ['brand', 'model']) {
        if (item[field] !== undefined) {
          data[field] = item[field];
          if (!text(item[field], 300)) blockers.push('invalid-' + field);
        }
      }
      if (item.year !== undefined) {
        data.year = item.year;
        if (!Number.isInteger(item.year) || item.year < 1800 || item.year > 2100)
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
  return { schemaVersion: 1, readyForImport: false, records, deferred, issues };
}

export function reviewDependencies(records) {
  const issues = [];
  const byKey = new Map();
  const ordered = [];
  const blocked = new Set();
  const validKey = (value) =>
    typeof value === 'string' && value.length <= 160 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
  const relationTypes = {
    entries: { categories: ['categories', true] },
    services: { page: ['entries', false] },
    laboratories: { services: ['services', true] },
    equipment: { laboratory: ['laboratories', false] },
    categories: {},
  };
  const idOf = (record) => `${record.collection}:${record.key}`;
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
  const edges = new Map();
  for (const [id, record] of byKey) {
    const dependencies = [];
    const fields = new Map();
    for (const ref of record.relations) {
      if (!ref || !Object.hasOwn(relationTypes[record.collection], ref.field)) {
        issues.push({ code: 'invalid-relation-field', id });
        blocked.add(id);
        continue;
      }
      const [collection, many] = relationTypes[record.collection][ref.field];
      const target = idOf(ref);
      const used = fields.get(ref.field) ?? new Set();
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
  const active = new Set();
  const visited = new Set();
  const visit = (id) => {
    if (visited.has(id)) return;
    if (active.has(id)) {
      issues.push({ code: 'dependency-cycle', id });
      blocked.add(id);
      return;
    }
    active.add(id);
    for (const target of edges.get(id)) {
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

export function classifySnapshot(records, existing = []) {
  // Classificação hipotética, não autorização nem operação no banco.
  const graph = reviewDependencies(records);
  const existingById = new Map();
  const duplicates = new Set();
  const idOf = (record) => `${record.collection}:${record.key}`;
  const canonical = (value) => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((key) => [key, canonical(value[key])]),
      );
    }
    return value;
  };
  const equal = (left, right) =>
    JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
  for (const row of existing) {
    const id = idOf(row);
    if (existingById.has(id)) duplicates.add(id);
    existingById.set(id, row);
  }
  const byId = new Map(records.map((record) => [idOf(record), record]));
  const states = new Map();
  const operations = graph.order.map((id) => {
    const record = byId.get(id);
    const old = existingById.get(id);
    let state;
    if (
      graph.blocked.includes(id) ||
      graph.issues.length ||
      record.relations.some((ref) => ['blocked', 'conflict'].includes(states.get(idOf(ref))))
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
    readyForImport: false,
    operations,
    untouched: [...existingById.keys()].filter((id) => !byId.has(id)).sort(),
    issues: graph.issues,
  };
}

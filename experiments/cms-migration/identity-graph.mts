// Logical review keys are not Payload IDs or necessarily valid persistent slugs.
type Relation = { field: string; collection: string; key: string };
type GraphRecord = {
  collection: string;
  key: string;
  relations: readonly Relation[];
  blockers: readonly string[];
  identityStatus: string;
};
type Issue = { id: string; code: string; field?: string };
const fields: Record<string, Record<string, readonly [string, boolean]>> = {
  categories: {},
  entries: { categories: ['categories', true], cover: ['media', false] },
  services: { page: ['entries', false] },
  laboratories: { services: ['services', true], photos: ['media', true] },
  equipment: { laboratory: ['laboratories', false], photo: ['media', false] },
  people: { portrait: ['media', false] },
  partners: { logo: ['media', false] },
  publications: { people: ['people', true] },
  projects: {
    people: ['people', true],
    partners: ['partners', true],
    laboratories: ['laboratories', true],
  },
  media: {},
};

export const identityCollections = Object.freeze(Object.keys(fields));
export const idOf = (item: { collection: string; key: string }) => item.collection + ':' + item.key;
const keyValid = (value: unknown) =>
  typeof value === 'string' && value.length > 0 && value.length <= 500 && !/[\s\\]/u.test(value);
export const stableSlug = (value: unknown) =>
  typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 160;

export function reviewIdentityGraph(records: readonly GraphRecord[]) {
  const byId = new Map<string, GraphRecord>();
  const issues: Issue[] = [];
  const blocked = new Set<string>();
  const fail = (id: string, code: string, field?: string) => {
    issues.push({ id, code, ...(field ? { field } : {}) });
    blocked.add(id);
  };
  for (const record of records) {
    const id = idOf(record);
    if (
      !Object.hasOwn(fields, record.collection) ||
      !keyValid(record.key) ||
      !Array.isArray(record.relations) ||
      !Array.isArray(record.blockers) ||
      !['stable-source', 'review-required'].includes(record.identityStatus)
    ) {
      fail(id, 'invalid-record-contract');
      continue;
    }
    if (byId.has(id)) {
      fail(id, 'duplicate-identity');
      continue;
    }
    byId.set(id, record);
    if (record.blockers.length || record.identityStatus !== 'stable-source') blocked.add(id);
  }
  const edges = new Map<string, string[]>();
  for (const [id, record] of byId) {
    const targets: string[] = [];
    const used = new Map<string, Set<string>>();
    const rules = fields[record.collection];
    for (const relation of record.relations) {
      const rule = relation && rules && Object.hasOwn(rules, relation.field) && rules[relation.field];
      if (!rule) {
        fail(id, 'invalid-relation-field');
        continue;
      }
      const [collection, many] = rule;
      const target = idOf(relation);
      const previous = used.get(relation.field) ?? new Set<string>();
      if (
        relation.collection !== collection ||
        !keyValid(relation.key) ||
        previous.has(target) ||
        (!many && previous.size)
      ) {
        fail(id, 'invalid-or-duplicate-relation', relation.field);
        continue;
      }
      previous.add(target);
      used.set(relation.field, previous);
      if (!byId.has(target)) fail(id, 'missing-target', relation.field);
      else targets.push(target);
    }
    edges.set(id, targets);
  }
  const visited = new Set<string>();
  const active = new Set<string>();
  const order: string[] = [];
  const visit = (id: string): void => {
    if (visited.has(id)) return;
    if (active.has(id)) {
      fail(id, 'dependency-cycle');
      return;
    }
    active.add(id);
    for (const target of edges.get(id) ?? []) {
      visit(target);
      if (blocked.has(target)) blocked.add(id);
    }
    active.delete(id);
    visited.add(id);
    order.push(id);
  };
  for (const id of [...byId.keys()].sort()) visit(id);
  // A structurally invalid plan is never partly accepted.
  return {
    order,
    blocked: order.filter((id) => blocked.has(id) || issues.length > 0),
    issues,
  };
}

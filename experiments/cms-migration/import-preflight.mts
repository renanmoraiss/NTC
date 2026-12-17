import { fingerprint } from './canonical-fingerprint.mts';

type Identity = { id: string; source: string; sourceFingerprint: string; candidateFingerprint: string };
type Operation = Identity & {
  collection: string;
  identityStatus: string;
  state: string;
  pending: readonly string[];
  blockers: readonly string[];
  dependencies: readonly string[];
  lookup: { field: string; value: string | null };
  media?: { sha256: string; bytes: number; mime: string } | null;
};
type Proposal = Identity & {
  status: string;
  kind: string;
  proposedFilename?: string | null;
  proposedSlug?: string | null;
  blockers?: readonly string[];
  byteDigest?: string;
  bytes?: number;
  mime?: string;
};
type Batch = {
  schemaVersion: number;
  readyForImport: boolean;
  contractFingerprint: string;
  proposalFingerprint: string;
  operations: readonly Operation[];
  globalBlockers: readonly string[];
  unresolved: readonly unknown[];
  deferred: readonly unknown[];
  batchFingerprint: string;
  summary: { records: number; blocked: number; authorized: number };
};
type Identities = {
  readyForImport: boolean;
  summary: { authorized: number };
  contractFingerprint: string;
  proposalFingerprint: string;
  proposals: readonly Proposal[];
};
type Row = {
  id: string;
  collection: string;
  candidateFingerprint: string;
  directReasons: string[];
  affectedReasons: string[];
  blockedDependencies: string[];
  state: 'blocked';
};
type Reason = { code: string; directRecords: number; affectedRecords: number };
type Collection = {
  collection: string;
  records: number;
  blocked: number;
  recordsWithBlockedDependencies: number;
};

const hex = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 600;
function requireCondition(condition: unknown): asserts condition {
  if (!condition) throw new Error('Invalid blocked preflight input');
}
function codes(values: readonly string[]): string[] {
  requireCondition(Array.isArray(values) && values.every(text));
  return [...new Set(values)].sort();
}
function index<T extends { id: string }>(items: readonly T[]): Map<string, T> {
  requireCondition(Array.isArray(items));
  const result = new Map<string, T>();
  for (const item of items) {
    requireCondition(item && text(item.id) && !result.has(item.id));
    result.set(item.id, item);
  }
  return result;
}

// Review inventory only, for the internally compiled batch and the matching proposal report.
// Hashes detect inconsistent evidence, not malicious rehashing or authenticity of source data.
export function buildImportPreflight(batch: Batch, identities: Identities) {
  const { summary, batchFingerprint, ...body } = batch;
  requireCondition(
    body.schemaVersion === 1 &&
      body.readyForImport === false &&
      hex(batchFingerprint) &&
      fingerprint(body) === batchFingerprint &&
      hex(body.contractFingerprint) &&
      hex(body.proposalFingerprint) &&
      identities.readyForImport === false &&
      identities.summary.authorized === 0 &&
      identities.contractFingerprint === body.contractFingerprint &&
      identities.proposalFingerprint === body.proposalFingerprint &&
      fingerprint(identities.proposals) === body.proposalFingerprint &&
      Array.isArray(body.unresolved) &&
      Array.isArray(body.deferred),
  );
  const operations = index(body.operations);
  const proposals = index(identities.proposals);
  requireCondition(
    operations.size > 0 &&
      operations.size === proposals.size &&
      summary.records === operations.size &&
      summary.blocked === operations.size &&
      summary.authorized === 0,
  );
  const globalBlockers = codes(body.globalBlockers);
  const rows: Row[] = [];
  const prior = new Map<string, Row>();
  const reasons = new Map<string, Reason>();
  const collections = new Map<string, Collection>();
  let incompatibleMedia = 0;
  let recordsWithPendingFields = 0;
  let recordsWithBlockedDependencies = 0;
  function increment(code: string, field: 'directRecords' | 'affectedRecords') {
    const reason = reasons.get(code) ?? { code, directRecords: 0, affectedRecords: 0 };
    reason[field]++;
    reasons.set(code, reason);
  }
  for (const operation of operations.values()) {
    const proposal = proposals.get(operation.id);
    requireCondition(
      proposal &&
        text(operation.collection) &&
        operation.id.startsWith(operation.collection + ':') &&
        hex(operation.candidateFingerprint) &&
        proposal.candidateFingerprint === operation.candidateFingerprint &&
        proposal.source === operation.source &&
        proposal.sourceFingerprint === operation.sourceFingerprint &&
        proposal.status === operation.identityStatus &&
        ['pending-review', 'conflict-review'].includes(proposal.status) &&
        operation.state === 'blocked',
    );
    const pending = codes(operation.pending);
    const blockers = codes(operation.blockers);
    requireCondition(blockers.includes('not-authorized-for-write'));
    const proposalBlockers = codes(proposal.blockers ?? []);
    const dependencies = codes(operation.dependencies);
    requireCondition(dependencies.length === operation.dependencies.length);
    requireCondition(operation.lookup && ['slug', 'filename'].includes(operation.lookup.field));
    const isMedia = operation.collection === 'media';
    const lookup = isMedia ? proposal.proposedFilename : proposal.proposedSlug;
    requireCondition(
      operation.lookup.field === (isMedia ? 'filename' : 'slug') &&
        operation.lookup.value === lookup &&
        (lookup === null || text(lookup)) &&
        (isMedia
          ? proposal.kind === 'media'
          : ['existing-source-slug', 'proposed-slug'].includes(proposal.kind)),
    );
    const direct = new Set([
      ...pending.map((code) => 'pending:' + code),
      ...blockers.map((code) => 'record:' + code),
      ...proposalBlockers.map((code) => 'proposal:' + code),
    ]);
    if (proposal.status === 'conflict-review') direct.add('identity:conflict-review');
    if (lookup === null) direct.add('identity:missing-lookup');
    if (isMedia) {
      requireCondition(
        operation.media &&
          operation.media.sha256 === proposal.byteDigest &&
          operation.media.bytes === proposal.bytes &&
          operation.media.mime === proposal.mime,
      );
      if (proposalBlockers.includes('format-incompatible')) {
        requireCondition(lookup === null);
        incompatibleMedia++;
      } else requireCondition(lookup !== null);
    }
    const affected = new Set(direct);
    const upstream = new Set<string>();
    for (const dependency of dependencies) {
      const earlier = prior.get(dependency);
      requireCondition(earlier);
      upstream.add(dependency);
      for (const id of earlier.blockedDependencies) upstream.add(id);
      for (const code of earlier.affectedReasons) affected.add(code);
    }
    for (const code of direct) increment(code, 'directRecords');
    for (const code of affected) increment(code, 'affectedRecords');
    if (pending.length) recordsWithPendingFields++;
    if (upstream.size) recordsWithBlockedDependencies++;
    const stats = collections.get(operation.collection) ?? {
      collection: operation.collection,
      records: 0,
      blocked: 0,
      recordsWithBlockedDependencies: 0,
    };
    stats.records++;
    stats.blocked++;
    if (upstream.size) stats.recordsWithBlockedDependencies++;
    collections.set(operation.collection, stats);
    const row: Row = {
      id: operation.id,
      collection: operation.collection,
      candidateFingerprint: operation.candidateFingerprint,
      directReasons: [...direct].sort(),
      affectedReasons: [...affected].sort(),
      blockedDependencies: [...upstream].sort(),
      state: 'blocked',
    };
    rows.push(row);
    prior.set(row.id, row);
  }
  const report = {
    schemaVersion: 1 as const,
    scope: 'blocked-import-review-only' as const,
    batchFingerprint,
    proposalFingerprint: body.proposalFingerprint,
    globalBlockers,
    unresolvedFingerprint: fingerprint(body.unresolved),
    deferredFingerprint: fingerprint(body.deferred),
    records: rows,
    reasons: [...reasons.values()].sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0)),
    collections: [...collections.values()].sort((a, b) =>
      a.collection < b.collection ? -1 : a.collection > b.collection ? 1 : 0,
    ),
    summary: {
      records: rows.length,
      blocked: rows.length,
      authorized: 0 as const,
      recordsWithPendingFields,
      recordsWithBlockedDependencies,
      incompatibleMedia,
      unresolved: body.unresolved.length,
      deferred: body.deferred.length,
    },
    readyForImport: false as const,
  };
  return { ...report, preflightFingerprint: fingerprint(report) };
}

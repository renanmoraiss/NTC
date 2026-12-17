type Row = Record<string, unknown>;
type ReviewRecord = { id: string; candidateFingerprint: string };
export type ReviewIntent = {
  batchFingerprint: string;
  decision: 'approve' | 'reject';
  records: ReviewRecord[];
};

const hex = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

function exact(value: unknown, keys: readonly string[]): value is Row {
  return (
    value !== null &&
    typeof value === 'object' &&
    Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).length === keys.length &&
    keys.every((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return descriptor !== undefined && Object.hasOwn(descriptor, 'value');
    })
  );
}

// Validate and copy the untrusted intent. This does not authenticate or authorize anyone.
export function parseImportReviewIntent(intent: unknown): ReviewIntent | null {
  if (
    !exact(intent, ['batchFingerprint', 'decision', 'records']) ||
    !hex(intent.batchFingerprint) ||
    (intent.decision !== 'approve' && intent.decision !== 'reject') ||
    !Array.isArray(intent.records) ||
    intent.records.length === 0 ||
    intent.records.length > 1000 ||
    Object.keys(intent.records).length !== intent.records.length
  )
    return null;
  const records: ReviewRecord[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < intent.records.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(intent.records, String(index));
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) return null;
    const record: unknown = descriptor.value;
    if (
      !exact(record, ['id', 'candidateFingerprint']) ||
      typeof record.id !== 'string' ||
      !record.id ||
      record.id.length > 600 ||
      !hex(record.candidateFingerprint) ||
      seen.has(record.id)
    )
      return null;
    seen.add(record.id);
    records.push({ id: record.id, candidateFingerprint: record.candidateFingerprint });
  }
  return { batchFingerprint: intent.batchFingerprint, decision: intent.decision, records };
}

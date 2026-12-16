import { validReferenceId } from './native-draft-structure-contract.mts';
import { parseSqlPositiveSafeInteger } from './native-sql-numeric-contract.mts';

type Row = Record<string, unknown>;
type Result = { rowCount: number | null; rows: unknown[] };
type LinkRow = Row & { id: number; logical_key: string; physical_key: string };
const isRow = (value: unknown): value is Row =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

// Preserve shared row identity across both indexes for the existing reverse check.
export function indexDependencyLinks(result: Result, expectedCount: number):
  { byLogical: Map<string, LinkRow>; byPhysical: Map<string, LinkRow> } | null {
  if (result.rowCount !== expectedCount || result.rows.length !== expectedCount) return null;
  const byLogical = new Map<string, LinkRow>();
  const byPhysical = new Map<string, LinkRow>();
  const seen = new Set<number>();
  for (const row of result.rows) {
    if (!isRow(row) || !validReferenceId(row.id) || seen.has(row.id) ||
        typeof row.logical_key !== 'string' || typeof row.physical_key !== 'string' ||
        byLogical.has(row.logical_key) || byPhysical.has(row.physical_key)) return null;
    const link = { ...row, id: row.id, logical_key: row.logical_key, physical_key: row.physical_key };
    seen.add(link.id);
    byLogical.set(link.logical_key, link);
    byPhysical.set(link.physical_key, link);
  }
  return { byLogical, byPhysical };
}

// A count is insufficient: require the exact independently expected identities.
export function indexDependencyDocuments(result: Result, ids: readonly number[]): Map<number, Row> | null {
  if (result.rowCount !== ids.length || result.rows.length !== ids.length) return null;
  const remaining = new Set(ids);
  if (remaining.size !== ids.length || !ids.every(validReferenceId)) return null;
  const indexed = new Map<number, Row>();
  for (const row of result.rows) {
    if (!isRow(row) || !validReferenceId(row.id) || !remaining.delete(row.id)) return null;
    indexed.set(row.id, row);
  }
  return remaining.size === 0 ? indexed : null;
}

// Historical PostgreSQL numeric projections are strings, not transport numbers.
// Keep optional focal coordinates null; the historical semantic projector still
// checks every other field and computes the existing fingerprint.
export function normalizeDependencyMedia(value: unknown): Row | null {
  if (!isRow(value)) return null;
  const actual = { ...value };
  for (const key of ['filesize', 'width', 'height']) {
    const parsed = parseSqlPositiveSafeInteger(actual[key]);
    if (parsed === null) return null;
    actual[key] = parsed;
  }
  for (const key of ['focalX', 'focalY']) {
    const raw = actual[key];
    if (raw === null) continue;
    if (typeof raw !== 'string' || raw !== raw.trim() || !/^[0-9]+(?:\.[0-9]+)?$/.test(raw)) return null;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) return null;
    actual[key] = parsed;
  }
  return actual;
}

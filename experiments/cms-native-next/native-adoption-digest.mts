import { ADOPTION_EVIDENCE_PROFILE as profile } from './native-adoption-pin.mts';
import type { ConsistentReadClient } from './native-consistent-read.mts';
import type { DraftStructure } from './native-draft-structure-contract.mts';

export type AdoptionDigestEvidence = {
  profile: typeof profile;
  baseDigest: string;
  snapshotDigest: string;
  matches: boolean;
};

// Preserve the versioned PostgreSQL JSONB hash profile, not a JavaScript hash.
// Source scalars are serialized as received; source dates are opaque strings.
async function digest(client: ConsistentReadClient, id: number, revision: number,
  scalars: unknown, structure: DraftStructure): Promise<string> {
  const result = await client.query(
    "SELECT encode(sha256(convert_to(($1::jsonb)::text, 'UTF8')), 'hex') AS digest",
    [JSON.stringify({ profile, id, revision, scalars, structure })],
  );
  const row = result.rows[0];
  if (result.rowCount !== 1 || result.rows.length !== 1 || !row ||
      typeof row !== 'object' || !('digest' in row) || typeof row.digest !== 'string' ||
      row.digest.length !== 64 || !/^[a-f0-9]{64}$/.test(row.digest))
    throw new Error('Impressão digital de adoção indisponível.');
  return row.digest;
}

// The caller supplies a consistent snapshot. Equality is evidence, not permission.
export async function compareAdoptionDigests(client: ConsistentReadClient, id: number,
  revision: number, baseScalars: unknown, base: DraftStructure,
  snapshotScalars: unknown, snapshot: DraftStructure): Promise<AdoptionDigestEvidence> {
  const baseDigest = await digest(client, id, revision, baseScalars, base);
  const snapshotDigest = await digest(client, id, revision, snapshotScalars, snapshot);
  return { profile, baseDigest, snapshotDigest, matches: baseDigest === snapshotDigest };
}

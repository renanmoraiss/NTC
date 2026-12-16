// Shared read-only snapshot check for historical evidence readers.
// This is a structural query contract, not an authorization or transaction opener.
export type ConsistentReadClient = {
  query(sql: string, values?: string[]): Promise<{ rowCount: number | null; rows: unknown[] }>;
};

export async function hasConsistentReadSnapshot(client: ConsistentReadClient): Promise<boolean> {
  const result = await client.query(
    "SELECT current_setting('transaction_isolation') AS isolation, current_setting('transaction_read_only') AS read_only",
  );
  if (result.rowCount !== 1 || result.rows.length !== 1) return false;
  const row = result.rows[0];
  if (!row || typeof row !== 'object' || !('isolation' in row) || !('read_only' in row)) return false;
  return (row.isolation === 'repeatable read' || row.isolation === 'serializable') && row.read_only === 'on';
}

export type AdminIdentity = { id: string | number; email: string; collection: 'users'; _strategy: 'ntc-native-mfa' };
type IdentityClient = { query(sql: string, values: (string | number)[]): Promise<{ rows: unknown[] }> };
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

// Called exclusively inside the server-side MFA authorization transaction.
export async function readNativeAdminIdentity(client: IdentityClient, actor: unknown): Promise<AdminIdentity | null> {
  if (!record(actor)) return null;
  const id = actor.id;
  if (!(typeof id === 'number' && Number.isSafeInteger(id) && id > 0) &&
      !(typeof id === 'string' && id.length > 0 && id.trim() === id)) return null;
  const result = await client.query('SELECT email FROM public.users WHERE id = $1', [id]);
  if (result.rows.length !== 1) return null;
  const row = result.rows[0];
  if (!record(row) || typeof row.email !== 'string') return null;
  return { id, email: row.email, collection: 'users', _strategy: 'ntc-native-mfa' };
}

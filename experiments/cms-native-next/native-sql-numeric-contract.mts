// PostgreSQL numeric columns read as text; never coerce unknown values.
export function parseSqlPositiveSafeInteger(value: unknown): number | null {
  if (typeof value !== 'string' || !/^[1-9][0-9]*$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

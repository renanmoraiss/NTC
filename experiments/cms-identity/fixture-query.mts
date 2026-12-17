import assert from 'node:assert/strict';

// Only for the isolated psql proof, never for application queries or HTTP input.
export function bindFixtureQuery(sql: string, targetSchema: string, values: readonly unknown[]) {
  assert.match(targetSchema, /^ntc_identity_test_[a-f0-9]{16}(?:_restore)?$/);
  const literal = (value: unknown): string => {
    if (Buffer.isBuffer(value)) return "decode('" + value.toString('hex') + "', 'hex')";
    assert.ok(typeof value === 'string', 'Parâmetro da fixture inválido.');
    assert.match(value, /^(?:[0-9a-f-]{36}|[0-9]+|enrollment|authentication)$/);
    return "'" + value + "'";
  };
  return sql
    .replaceAll('ntc_identity.', targetSchema + '.')
    .replace(/\$(\d+)/g, (_, n: string) => literal(values[Number(n) - 1]));
}

export function parseFixturePayload(payload: string, commandTag: boolean) {
  if (commandTag) {
    assert.ok(payload === 'COMMIT' || payload === 'ROLLBACK', 'Command tag inválido.');
    return { rows: [], command: payload };
  }
  const rows = payload.split('\n').filter(Boolean).map((line): Record<string, unknown> => {
    const value: unknown = JSON.parse(line);
    assert.ok(value !== null && typeof value === 'object' && !Array.isArray(value));
    return value as Record<string, unknown>;
  });
  for (const row of rows) {
    for (const field of ['nonce', 'ciphertext', 'auth_tag']) {
      const value = row[field];
      if (typeof value === 'string') {
        assert.match(value, /^\\x(?:[a-f0-9]{2})*$/);
        row[field] = Buffer.from(value.slice(2), 'hex');
      }
    }
  }
  return { rows };
}

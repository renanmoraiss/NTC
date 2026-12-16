// Contratos de entrada; não autenticam o ator nem concedem autorização.
export type NativeAccountChange = {
  actorId: number;
  targetId: number;
} & (
  | { field: 'role'; value: 'administrator' | 'editor' | 'author' }
  | { field: 'status'; value: 'active' | 'suspended' }
);
export type NativeLoginInput = { email: string; password: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && (typeof value === 'object' || typeof value === 'function');
}

function validId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
}

export function readNativeAccountChange(input: unknown): NativeAccountChange | null {
  if (!isRecord(input) || Object.keys(input).sort().join(',') !== 'actorId,field,targetId,value') {
    return null;
  }
  const { actorId, targetId, field, value } = input;
  if (!validId(actorId) || !validId(targetId)) return null;
  if (field === 'role' && (value === 'administrator' || value === 'editor' || value === 'author')) {
    return { actorId, targetId, field, value };
  }
  if (field === 'status' && (value === 'active' || value === 'suspended')) {
    return { actorId, targetId, field, value };
  }
  return null;
}

export function readNativeLoginInput(input: unknown): NativeLoginInput | null {
  if (!isRecord(input) || Object.keys(input).sort().join(',') !== 'email,password') return null;
  const { email, password } = input;
  if (typeof email !== 'string' || typeof password !== 'string' || email.length > 254 || password.length > 256) {
    return null;
  }
  return { email: email.trim().toLowerCase(), password };
}

export function isNativeSessionToken(token: unknown): token is string {
  return typeof token === 'string' && token.length <= 8192 && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token);
}

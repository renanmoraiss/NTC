export const maxBytes = 5 * 1024 * 1024;
export type MediaRightsRecord = { id: number; title: string; alt: string; sha256: string; rights: 'authorized' | 'restricted'; round: number; decisionAllowed: boolean };
export type MediaRightsCommand = { command: 'get'; id: number } | { command: 'decide'; id: number; sha256: string; round: number; decision: 'authorize' | 'revoke'; confirmed: true };
export type MediaReceipt = { id: number; status: 'published'; rights: 'authorized'; mimeType: 'image/png'; size: number; sha256: string };
export type RightsStatus = 'initializing' | 'idle' | 'loading' | 'loaded' | 'decided' | 'invalid' | 'denied';
export type UploadStatus = 'initializing' | 'idle' | 'loading' | 'saved' | 'repeated' | 'invalid' | 'conflict' | 'limited' | 'denied';
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const digest = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const integer = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value);

// Projeções da interface; não substituem a autorização do servidor.
export function validRecord(data: unknown, id: number): data is MediaRightsRecord {
  return record(data) && data.id === id && integer(data.id) && data.id > 0 && data.id <= 2147483647 &&
    typeof data.title === 'string' && typeof data.alt === 'string' && digest(data.sha256) &&
    (data.rights === 'authorized' || data.rights === 'restricted') && integer(data.round) &&
    data.round >= 0 && data.round <= 2147483647 && typeof data.decisionAllowed === 'boolean';
}

export function validReceipt(data: unknown): data is MediaReceipt {
  return record(data) && integer(data.id) && data.id > 0 && data.status === 'published' &&
    data.rights === 'authorized' && data.mimeType === 'image/png' && integer(data.size) &&
    data.size > 0 && data.size <= maxBytes && digest(data.sha256);
}

export function matchesDecision(result: MediaRightsRecord, command: MediaRightsCommand): boolean {
  return result.id === command.id && (command.command === 'get' ||
    (result.round === command.round + 1 && result.sha256 === command.sha256 &&
      result.rights === (command.decision === 'authorize' ? 'authorized' : 'restricted')));
}

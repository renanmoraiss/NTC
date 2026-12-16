import { validPublication, type Draft, type PublicationPlan } from './draft-editor-contract.mts';
import { validReferenceId } from '../../native-draft-structure-contract.mts';

export type WithdrawPlan = PublicationPlan & { publishedRevision: number };
export type PublishedReceipt = WithdrawPlan & { status: 'published' };
export type Suspension = { draft: Draft | null; binding: string; reason?: 'conflict' | 'uncertain' };
export type EditorStatus = 'initializing' | 'idle' | 'loading' | 'loaded' | 'resumed' | 'newReady' | 'newResumed' | 'newConflict' | 'newUncertain' | 'reconciled' | 'repairPlan' | 'repaired' | 'returnPlan' | 'returned' | 'publishPlan' | 'published' | 'withdrawPlan' | 'withdrawn' | 'saved' | 'restored' | 'submitted' | 'approved' | 'rejected' | 'preview' | 'media' | 'mediaSelected' | 'history' | 'publicationHistory' | 'comparison' | 'conflict' | 'invalid' | 'denied' | 'revalidating' | 'suspended' | 'suspendedConflict' | 'suspendedError';

export function responseRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function validBinding(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

export function validWithdrawPlan(value: unknown, slug: string): value is WithdrawPlan {
  if (!responseRecord(value)) return false;
  const published = value.publishedRevision;
  return validPublication(value, slug) && validReferenceId(published) && published > value.revision;
}

export function validPublishedReceipt(value: unknown, slug: string): value is PublishedReceipt {
  return responseRecord(value) && value.status === 'published' && validWithdrawPlan(value, slug);
}

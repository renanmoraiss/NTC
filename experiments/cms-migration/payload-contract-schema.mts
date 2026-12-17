import { createContentCollections } from '../cms-content/content-model-core.mts';
import * as draftContract from '../cms-native-next/native-draft-structure-contract.mts';

// The review needs content definitions, not an identity boundary or a loader hook.
// Keep the asynchronous contract for existing migration callers.
export async function loadContentCollections() {
  return createContentCollections();
}

export async function loadDraftStructureContract() {
  return draftContract;
}

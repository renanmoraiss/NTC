import { reviewIdentityGraph } from './identity-plan.mjs';
import { buildPayloadContractCore } from './payload-contract-core.mts';
export { fingerprint } from './canonical-fingerprint.mts';
export { reviewBody } from './payload-contract-validation.mts';

// Compatibility adapter: retain the real historical graph review.
export function buildPayloadContract(plan, collections, pages, posts, manifest) {
  return buildPayloadContractCore(plan, collections, pages, posts, manifest, reviewIdentityGraph);
}

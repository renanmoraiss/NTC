import { reviewIdentityGraph } from './identity-graph.mts';
import { buildPayloadContractCore } from './payload-contract-core.mts';
export { fingerprint } from './canonical-fingerprint.mts';
export { reviewBody } from './payload-contract-validation.mts';

type PayloadContractInputs = Parameters<typeof buildPayloadContractCore>;

// Compatibility adapter: retain the real historical graph review.
export function buildPayloadContract(
  plan: PayloadContractInputs[0],
  collections: PayloadContractInputs[1],
  pages: PayloadContractInputs[2],
  posts: PayloadContractInputs[3],
  manifest: PayloadContractInputs[4],
) {
  return buildPayloadContractCore(plan, collections, pages, posts, manifest, reviewIdentityGraph);
}

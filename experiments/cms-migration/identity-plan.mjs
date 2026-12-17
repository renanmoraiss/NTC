import { buildImportReview } from './import-review.mjs';
import { buildIdentityPlanCore } from './identity-plan-core.mts';
export { reviewIdentityGraph } from './identity-graph.mts';

// Keep the actual historical catalog review at the compatibility boundary.
export function buildIdentityPlan(input) {
  return buildIdentityPlanCore(input, () =>
    buildImportReview(input.catalog, input.infrastructure, input.categoryTitles),
  );
}

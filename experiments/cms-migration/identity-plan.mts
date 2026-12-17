import { buildImportReview } from './import-review.mts';
import { buildIdentityPlanCore } from './identity-plan-core.mts';
export { reviewIdentityGraph } from './identity-graph.mts';

type BaselineSources = Parameters<typeof buildImportReview>;
type IdentityPlanInput = Parameters<typeof buildIdentityPlanCore>[0] & {
  catalog: BaselineSources[0];
  infrastructure: BaselineSources[1];
  categoryTitles: BaselineSources[2];
};

// Keep the actual historical catalog review at the compatibility boundary.
export function buildIdentityPlan(input: IdentityPlanInput) {
  return buildIdentityPlanCore(input, () =>
    buildImportReview(input.catalog, input.infrastructure, input.categoryTitles),
  );
}

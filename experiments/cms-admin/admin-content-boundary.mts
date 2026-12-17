import { composeAdminContentBoundary } from './admin-content-boundary-core.mts';

type Boundary = {
  admin: object;
  collections: { slug: string; admin?: object }[];
};

// The model and translation are bound by trusted framework code, not by requests.
export function createAdminContentAdapter<B extends Boundary, T>(
  createBoundary: () => B,
  pt: T,
) {
  return function createAdminContentBoundary() {
    return composeAdminContentBoundary<B['collections'][number], B['admin'], T, B>(
      createBoundary(),
      pt,
    );
  };
}

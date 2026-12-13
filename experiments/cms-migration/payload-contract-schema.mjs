import { registerHooks } from 'node:module';

export async function loadContentCollections() {
  const model = new URL('../cms-content/content-model.mjs', import.meta.url);
  const boundary = new URL('../cms-identity/native-mfa-boundary.mjs', import.meta.url);
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL === model.href && specifier === './native-mfa-boundary.mjs')
        return nextResolve(boundary.href, context);
      return nextResolve(specifier, context);
    },
  });
  try {
    const { createContentCollections } = await import(model.href);
    return createContentCollections();
  } finally {
    hooks.deregister();
  }
}

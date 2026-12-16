import { registerHooks } from 'node:module';

async function loadCandidateModule(module) {
  const model = new URL('../cms-content/content-model.mjs', import.meta.url);
  const boundary = new URL('../cms-identity/native-mfa-boundary.mjs', import.meta.url);
  const draft = new URL('../cms-native-next/native-draft-structure-contract.mjs', import.meta.url);
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL === model.href && specifier === './native-mfa-boundary.mjs')
        return nextResolve(boundary.href, context);
      if (context.parentURL === draft.href && specifier === './content-model.mjs')
        return nextResolve(model.href, context);
      return nextResolve(specifier, context);
    },
  });
  try {
    return await import(module === 'draft' ? draft.href : model.href);
  } finally {
    hooks.deregister();
  }
}

export async function loadContentCollections() {
  const { createContentCollections } = await loadCandidateModule('model');
  return createContentCollections();
}

export async function loadDraftStructureContract() {
  return loadCandidateModule('draft');
}

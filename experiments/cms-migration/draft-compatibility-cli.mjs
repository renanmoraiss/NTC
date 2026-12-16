import { loadDraftCompatibilityReport } from './draft-compatibility.mjs';

console.log(JSON.stringify(await loadDraftCompatibilityReport(), null, 2));

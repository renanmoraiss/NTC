import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runWorkflowSecurityGuard } from './github-actions-guard.mts';

export { APPROVED_ACTIONS, validateWorkflowSecurity } from './github-actions-guard.mts';

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runWorkflowSecurityGuard();
}

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runVerifyPostgresEvidence } from './verify-postgres-evidence.mts';

export { verifyEvidence } from './verify-postgres-evidence.mts';

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runVerifyPostgresEvidence();
}

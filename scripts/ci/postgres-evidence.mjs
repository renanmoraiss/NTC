import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runPostgresEvidence } from './postgres-evidence.mts';

export { buildReport, renderMarkdown, stages } from './postgres-evidence.mts';

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runPostgresEvidence();
}

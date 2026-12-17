import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runMandatoryQualityGate } from './mandatory-quality-gate.mts';

export { evaluateGate } from './mandatory-quality-gate.mts';

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runMandatoryQualityGate();
}

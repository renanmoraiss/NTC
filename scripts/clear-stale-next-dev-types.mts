import { rmSync } from 'node:fs';
import { resolve } from 'node:path';

// Remova apenas os tipos temporários de desenvolvimento antes de regenerar os atuais.
export function clearStaleNextDevTypes(root = resolve(import.meta.dirname, '..')): void {
  rmSync(resolve(root, 'web/.next/dev/types'), { recursive: true, force: true });
}

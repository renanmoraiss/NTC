import { rmSync } from 'node:fs';
import { resolve } from 'node:path';

// os validadores gerados pelo next dev podem referenciar rotas que já foram excluídas.
// remova apenas os tipos temporários de desenvolvimento antes de regenerar os tipos atuais.
const generatedDevTypes = resolve(import.meta.dirname, '../web/.next/dev/types');
rmSync(generatedDevTypes, { recursive: true, force: true });

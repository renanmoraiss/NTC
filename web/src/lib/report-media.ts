import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { reportPhotoPath } from './report-infrastructure';

/** As fotos do relatório são importadas localmente, sem requisições externas. */
export function availableReportPhoto(id: number): string | undefined {
  const src = reportPhotoPath(id);
  if (
    existsSync(resolve(process.cwd(), 'public', src.slice(1))) ||
    existsSync(resolve(process.cwd(), 'web/public', src.slice(1)))
  ) {
    return src;
  }
  return undefined;
}

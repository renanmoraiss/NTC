import * as migration_20261213_021805_content_import from './20261213_021805_content_import.js';
import * as migration_20261213_063506_import_provenance from './20261213_063506_import_provenance.js';

export const migrations = [
  {
    up: migration_20261213_021805_content_import.up,
    down: migration_20261213_021805_content_import.down,
    name: '20261213_021805_content_import',
  },
  {
    up: migration_20261213_063506_import_provenance.up,
    down: migration_20261213_063506_import_provenance.down,
    name: '20261213_063506_import_provenance',
  },
];

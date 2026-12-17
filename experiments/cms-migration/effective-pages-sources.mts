import {
  readMigrationCatalog,
  readMigrationInfrastructure,
  readMigrationComponents,
  type MigrationNode,
} from './migration-source-files.mts';
import type { EffectivePageSources } from './effective-pages.mts';
import { laboratoryPages } from '../../web/src/lib/laboratory-pages.ts';
import { characterizationServices } from '../../web/src/lib/material-characterization.ts';
import { researchDevelopmentAreas } from '../../web/src/lib/research-development.ts';
import { technicalVisuals } from '../../web/src/lib/technical-visuals.ts';
import { currentTeam } from '../../web/src/lib/current-team.ts';
import { partnerRecords } from '../../web/src/lib/records.ts';
import { getPublicationRecords } from '../../web/src/lib/publications.ts';

export function loadEffectivePageSources() {
  const root = new URL('../../', import.meta.url);
  const components = readMigrationComponents(root, [
    'institutional-page',
    'laboratory-content',
    'material-characterization-content',
    'research-development-content',
    'report-infrastructure',
  ]);
  return {
    catalog: readMigrationCatalog(root),
    infrastructure: readMigrationInfrastructure(root),
    laboratories: laboratoryPages,
    characterization: characterizationServices,
    research: researchDevelopmentAreas,
    visuals: technicalVisuals,
    currentTeam,
    partners: partnerRecords,
    publications: getPublicationRecords,
    components,
  } satisfies EffectivePageSources<MigrationNode[]>;
}

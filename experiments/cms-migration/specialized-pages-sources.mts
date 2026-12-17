import {
  readMigrationCatalog,
  readMigrationInfrastructure,
  readMigrationComponents,
  readMigrationManifest,
  type MigrationNode,
} from './migration-source-files.mts';
import type { SpecializedPageSources } from './specialized-pages.mts';
import { currentTeam } from '../../web/src/lib/current-team.ts';
import { formerTeam, formerTeamGroups, formerTeamSummaries } from '../../web/src/lib/team-history.ts';
import {
  partnerRecords,
  partnerCategoryNames,
  partnerCategoryDescriptions,
} from '../../web/src/lib/records.ts';
import { getPublicationRecords } from '../../web/src/lib/publications.ts';
import { getLaboratoryPresentation } from '../../web/src/lib/laboratory-presentation.ts';
import {
  laboratoryHref,
  reportPhotoPath,
  type ReportLaboratory,
} from '../../web/src/lib/report-infrastructure.ts';

export async function loadSpecializedPageSources() {
  const root = new URL('../../', import.meta.url);
  const components = readMigrationComponents(root, [
    'institutional-page',
    'about-page',
    'records-directory',
    'report-infrastructure',
  ]);
  return {
    catalog: readMigrationCatalog(root),
    infrastructure: readMigrationInfrastructure(root),
    manifest: readMigrationManifest(root),
    components,
    currentTeam,
    formerTeam,
    formerGroups: formerTeamGroups,
    formerSummaries: formerTeamSummaries,
    partners: partnerRecords,
    partnerNames: partnerCategoryNames,
    partnerDescriptions: partnerCategoryDescriptions,
    getLaboratoryPresentation,
    laboratoryHref,
    reportPhotoPath,
    publications: getPublicationRecords,
  } satisfies SpecializedPageSources<ReportLaboratory, MigrationNode[]>;
}

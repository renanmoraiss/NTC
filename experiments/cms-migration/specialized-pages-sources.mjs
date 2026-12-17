import { readFileSync } from 'node:fs';
import { currentTeam } from '../../web/src/lib/current-team.ts';
import { formerTeam, formerTeamGroups, formerTeamSummaries } from '../../web/src/lib/team-history.ts';
import {
  partnerRecords,
  partnerCategoryNames,
  partnerCategoryDescriptions,
} from '../../web/src/lib/records.ts';
import { getPublicationRecords } from '../../web/src/lib/publications.ts';
import { getLaboratoryPresentation } from '../../web/src/lib/laboratory-presentation.ts';
import { laboratoryHref, reportPhotoPath } from '../../web/src/lib/report-infrastructure.ts';

export async function loadSpecializedPageSources() {
  const root = new URL('../../', import.meta.url);
  const read = (path) => readFileSync(new URL(path, root), 'utf8');
  const components = Object.fromEntries(
    ['institutional-page', 'about-page', 'records-directory', 'report-infrastructure'].map(
      (name) => [name, read('web/src/components/' + name + '.tsx')],
    ),
  );
  return {
    catalog: JSON.parse(read('web/src/data/site-content.json')),
    infrastructure: JSON.parse(read('web/src/data/report-infrastructure.json')),
    manifest: JSON.parse(read('web/tests/fixtures/asset-manifest.json')),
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
  };
}

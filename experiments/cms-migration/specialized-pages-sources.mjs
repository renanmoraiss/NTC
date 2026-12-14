import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { currentTeam } from '../../web/src/lib/current-team.ts';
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
  const history = new URL('web/src/lib/team-history.ts', root);
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        context.parentURL === history.href &&
        (specifier === './current-team' || specifier === './records')
      ) {
        return nextResolve(new URL(specifier + '.ts', history).href, context);
      }
      return nextResolve(specifier, context);
    },
  });
  let team;
  try {
    team = await import(history.href);
  } finally {
    hooks.deregister();
  }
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
    formerTeam: team.formerTeam,
    formerGroups: team.formerTeamGroups,
    formerSummaries: team.formerTeamSummaries,
    partners: partnerRecords,
    partnerNames: partnerCategoryNames,
    partnerDescriptions: partnerCategoryDescriptions,
    getLaboratoryPresentation,
    laboratoryHref,
    reportPhotoPath,
    publications: getPublicationRecords,
  };
}

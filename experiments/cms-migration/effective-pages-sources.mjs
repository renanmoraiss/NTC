import { readFileSync } from 'node:fs';
import { laboratoryPages } from '../../web/src/lib/laboratory-pages.ts';
import { characterizationServices } from '../../web/src/lib/material-characterization.ts';
import { researchDevelopmentAreas } from '../../web/src/lib/research-development.ts';
import { technicalVisuals } from '../../web/src/lib/technical-visuals.ts';
import { currentTeam } from '../../web/src/lib/current-team.ts';
import { partnerRecords } from '../../web/src/lib/records.ts';
import { getPublicationRecords } from '../../web/src/lib/publications.ts';

export function loadEffectivePageSources() {
  const root = new URL('../../', import.meta.url);
  const read = (path) => readFileSync(new URL(path, root), 'utf8');
  const components = Object.fromEntries(
    [
      'institutional-page',
      'laboratory-content',
      'material-characterization-content',
      'research-development-content',
      'report-infrastructure',
    ].map((name) => [name, read('web/src/components/' + name + '.tsx')]),
  );
  return {
    catalog: JSON.parse(read('web/src/data/site-content.json')),
    infrastructure: JSON.parse(read('web/src/data/report-infrastructure.json')),
    laboratories: laboratoryPages,
    characterization: characterizationServices,
    research: researchDevelopmentAreas,
    visuals: technicalVisuals,
    currentTeam,
    partners: partnerRecords,
    publications: getPublicationRecords,
    components,
  };
}

// Reconciliação de referências institucionais, sem gravação ou publicação.
type PersonSource = { slug?: unknown; name: unknown; photo?: unknown };
type CatalogNode = {
  type: string;
  tag?: string;
  attrs?: Readonly<Record<string, unknown>>;
  children?: readonly CatalogNode[];
};
type Input = {
  currentTeam: readonly PersonSource[];
  teamRecords: readonly PersonSource[];
  formerTeam: readonly (PersonSource & { group: string })[];
  partnerRecords: readonly { label: unknown; category: string; image: unknown }[];
  publications: readonly {
    number: unknown;
    title: unknown;
    source: unknown;
    year: unknown;
    authors: readonly { name: unknown }[];
  }[];
  editorialSlugs: readonly string[];
  technicalSlugs: readonly string[];
  catalog: { pages: readonly { slug: string; nodes?: readonly CatalogNode[] }[] };
  infrastructure: { labs: readonly { slug: string; techniques: readonly string[] }[] };
  manifest: readonly { filename: string }[];
};
type Person = { key: string; membership: 'current' | 'former' | 'unverified'; sources: string[] };
type Issue = { code: string; source: string };
type PendingPerson = {
  source: string;
  group: string;
  reason: 'missing-stable-identity' | 'missing-profile';
};
type Partner = { source: string; category: string; identityStatus: 'review-required' };
type Publication = {
  source: string;
  number: number;
  year: number;
  authorCount: number;
  personRelations: string[];
};
type Service = { key: string; source: string; laboratories: string[] };
type Project = { source: string; identityStatus: 'review-required' };

export function reconcileInstitutional(input: Input) {
  const issues: Issue[] = [];
  const people = new Map<string, Person>();
  const partners: Partner[] = [];
  const publications: Publication[] = [];
  const services: Service[] = [];
  const projects: Project[] = [];
  const pendingPeople: PendingPerson[] = [];
  const media = new Set(input.manifest.map((item) => item.filename));
  const issue = (code: string, source: string) => issues.push({ code, source });
  const text = (value: unknown): value is string =>
    typeof value === 'string' && value.trim().length > 0;
  const slug = (value: unknown): value is string =>
    text(value) && value.length <= 160 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
  const nameKey = (value: string) =>
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase('pt-BR')
      .trim();
  const photo = (value: unknown, source: string) => {
    if (
      typeof value !== 'string' ||
      !value.startsWith('/images/') ||
      !media.has('web/public' + value)
    )
      issue('media-not-in-manifest', source);
  };
  const currentNames = new Map<string, string>();
  for (const [index, item] of input.currentTeam.entries()) {
    const source = `currentTeam/${index}`;
    if (!slug(item.slug) || !text(item.name)) {
      issue('invalid-current-person', source);
      continue;
    }
    if (people.has(item.slug)) {
      issue('duplicate-current-slug', source);
      continue;
    }
    const name = nameKey(item.name);
    if (currentNames.has(name)) issue('same-name-review', source);
    currentNames.set(name, item.slug);
    people.set(item.slug, { key: item.slug, membership: 'current', sources: [source] });
    photo(item.photo, source + '/photo');
  }
  const historyKeys = new Set<string>();
  for (const [index, item] of input.teamRecords.entries()) {
    const source = `teamRecords/${index}`;
    if (!slug(item.slug) || !text(item.name)) {
      issue('invalid-historical-profile', source);
      continue;
    }
    if (historyKeys.has(item.slug)) {
      issue('duplicate-historical-slug', source);
      continue;
    }
    historyKeys.add(item.slug);
    const existing = people.get(item.slug);
    if (existing) {
      existing.sources.push(source);
      if (currentNames.get(nameKey(item.name)) !== item.slug) issue('identity-name-review', source);
    } else {
      if (currentNames.has(nameKey(item.name))) issue('same-name-review', source);
      people.set(item.slug, { key: item.slug, membership: 'unverified', sources: [source] });
    }
  }
  const formerKeys = new Set<string>();
  const formerNames = new Set<string>();
  for (const [index, item] of input.formerTeam.entries()) {
    const source = `formerTeam/${index}`;
    if (
      !text(item.name) ||
      !['graduacao', 'mestrado', 'doutorado', 'pos-doutorado', 'outros'].includes(item.group)
    ) {
      issue('invalid-former-person', source);
      continue;
    }
    const name = nameKey(item.name);
    if (formerNames.has(name)) issue('same-former-name-review', source);
    formerNames.add(name);
    if (currentNames.has(name)) issue('former-current-name-overlap', source);
    if (!item.slug) {
      pendingPeople.push({ source, group: item.group, reason: 'missing-stable-identity' });
      continue;
    }
    if (!slug(item.slug) || formerKeys.has(item.slug)) {
      issue('invalid-or-duplicate-former-slug', source);
      continue;
    }
    formerKeys.add(item.slug);
    const existing = people.get(item.slug);
    if (!existing) {
      issue('former-profile-not-found', source);
      pendingPeople.push({ source, group: item.group, reason: 'missing-profile' });
    } else {
      existing.sources.push(source);
      if (existing.membership === 'current') issue('former-current-slug-overlap', source);
      else existing.membership = 'former';
    }
  }
  const labels = new Set<string>();
  for (const [index, item] of input.partnerRecords.entries()) {
    const source = `partnerRecords/${index}`;
    if (!text(item.label) || !['industrias', 'academico', 'instituicoes'].includes(item.category)) {
      issue('invalid-partner', source);
      continue;
    }
    const key = nameKey(item.label);
    if (labels.has(key)) issue('duplicate-partner-label', source);
    else {
      labels.add(key);
      partners.push({ source, category: item.category, identityStatus: 'review-required' });
    }
    photo(item.image, source + '/image');
  }
  const publicationNumbers = new Set<number>();
  for (const [index, item] of input.publications.entries()) {
    const source = `publicacoes/${index}`;
    if (
      typeof item.number !== 'number' ||
      !Number.isSafeInteger(item.number) ||
      item.number < 1 ||
      !text(item.title) ||
      !text(item.source) ||
      typeof item.year !== 'number' ||
      !Number.isInteger(item.year) ||
      item.year < 1800 ||
      item.year > 2100 ||
      !Array.isArray(item.authors) ||
      !item.authors.length ||
      !item.authors.every((author) => text(author.name))
    ) {
      issue('invalid-publication', source);
      continue;
    }
    if (publicationNumbers.has(item.number)) {
      issue('duplicate-publication-number', source);
      continue;
    }
    publicationNumbers.add(item.number);
    publications.push({
      source,
      number: item.number,
      year: item.year,
      authorCount: item.authors.length,
      personRelations: [],
    });
  }
  const catalog = new Set(input.catalog.pages.map((page) => page.slug));
  const editorial = new Set(input.editorialSlugs);
  for (const key of editorial) {
    if (!catalog.has(key)) issue('editorial-source-without-page', key);
  }
  const technical = new Set(input.technicalSlugs);
  for (const key of technical) {
    if (!catalog.has(key) || !editorial.has(key)) issue('technical-source-without-page', key);
    services.push({ key, source: 'laboratoryPages/' + key, laboratories: [] });
  }
  for (const [index, lab] of input.infrastructure.labs.entries()) {
    for (const key of lab.techniques) {
      const service = services.find((item) => item.key === key);
      if (!service) issue('unknown-laboratory-technique', `labs/${index}`);
      else if (service.laboratories.includes(lab.slug))
        issue('duplicate-laboratory-technique', `labs/${index}`);
      else service.laboratories.push(lab.slug);
    }
  }
  const projectPage = input.catalog.pages.find((page) => page.slug === 'projetos');
  const section = projectPage?.nodes?.find(
    (node) => node.type === 'element' && node.tag === 'section',
  );
  const rows =
    section?.children?.filter(
      (node) => node.type === 'element' && node.attrs?.['data-layout'] === 'row',
    ) ?? [];
  const entries =
    rows[0]?.children?.filter(
      (node) => node.type === 'element' && node.attrs?.['data-layout'] === 'column',
    ) ?? [];
  if (entries.length !== 6) issue('project-layout-review', 'catalog/projetos');
  else {
    for (const [index] of entries.entries())
      projects.push({ source: `projetos/first-row/${index}`, identityStatus: 'review-required' });
  }
  return {
    readyForImport: false as const,
    people: [...people.values()],
    pendingPeople,
    partners,
    publications,
    services,
    projects,
    editorialSources: [...editorial],
    issues,
  };
}

import inventory from '@/data/legacy-taxonomies.json';

export type LegacyType = keyof typeof inventory;
const registered = inventory as Record<string, string[]>;
export function legacyItemExists(kind: string, slug: string): boolean {
  return registered[kind]?.includes(slug) ?? false;
}
export function legacyItems(kind: string): string[] {
  return registered[kind] ?? [];
}
export function legacyLabel(slug: string): string {
  const explicit: Record<string, string> = {
    unifei: 'UNIFEI',
    ita: 'ITA',
    ccm: 'CCM',
    embraer: 'Embraer',
    helibras: 'Helibras',
    alstom: 'Alstom',
    fmc: 'FMC',
    alltec: 'Alltec',
    arkema: 'Arkema',
    technipfmc: 'TechnipFMC',
    unesp: 'UNESP',
    altair: 'Altair',
    sapepe: 'SAPEPE',
  };
  return (
    explicit[slug] ?? slug.replaceAll('-', ' ').replace(/\b\p{L}/gu, (char) => char.toUpperCase())
  );
}

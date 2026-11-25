import data from '../data/report-infrastructure.json' with { type: 'json' };

export type ReportPhoto = Readonly<{ id: number; caption: string }>;

export type ReportEquipment = Readonly<{
  item: number;
  name: string;
  brand?: string;
  model?: string;
  year?: number;
  photo: number;
  notes?: string;
}>;

export type ReportLaboratory = Readonly<{
  slug: string;
  code: string;
  name: string;
  area: string;
  description: string;
  installations: string;
  pnipe?: string;
  pages: string;
  photos: readonly ReportPhoto[];
  techniques: readonly string[];
  equipment: readonly ReportEquipment[];
}>;

export const physicalLaboratories: readonly ReportLaboratory[] = data.labs;
export const commonEquipment: readonly ReportEquipment[] = data.common;
export const hangarPhotos: readonly ReportPhoto[] = data.hangarPhotos;
export const specificSoftware = data.software;

export function laboratoryTitle(lab: ReportLaboratory): string {
  return `${lab.code} — ${lab.name}`;
}

export function laboratoryHref(lab: ReportLaboratory): string {
  return `/laboratorios/${lab.slug}/`;
}

export function reportPhotoPath(id: number): string {
  return `/images/relatorio-ntc/foto-${String(id).padStart(3, '0')}.webp`;
}

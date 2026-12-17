import data from '../data/report-infrastructure.json' with { type: 'json' };
import {
  isInfrastructureReport,
  type InfrastructureEquipment,
  type InfrastructureLaboratory,
  type InfrastructurePhoto,
  type InfrastructureSoftware,
} from '../data/infrastructure-contract.ts';

export type ReportPhoto = Readonly<InfrastructurePhoto>;
export type ReportEquipment = Readonly<InfrastructureEquipment>;
export type ReportLaboratory = Readonly<
  Omit<InfrastructureLaboratory, 'photos' | 'techniques' | 'equipment'> & {
    photos: readonly ReportPhoto[];
    techniques: readonly string[];
    equipment: readonly ReportEquipment[];
  }
>;

const report: unknown = data;
if (!isInfrastructureReport(report)) throw new Error('Invalid local infrastructure report');

export const physicalLaboratories: readonly ReportLaboratory[] = report.labs;
export const commonEquipment: readonly ReportEquipment[] = report.common;
export const hangarPhotos: readonly ReportPhoto[] = report.hangarPhotos;
export const specificSoftware: InfrastructureSoftware[] = report.software;

export function laboratoryTitle(lab: ReportLaboratory): string {
  return `${lab.code} — ${lab.name}`;
}

export function laboratoryHref(lab: ReportLaboratory): string {
  return `/laboratorios/${lab.slug}/`;
}

export function reportPhotoPath(id: number): string {
  return `/images/relatorio-ntc/foto-${String(id).padStart(3, '0')}.webp`;
}

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  commonEquipment,
  laboratoryHref,
  physicalLaboratories,
  reportPhotoPath,
  specificSoftware,
} from '@/lib/report-infrastructure';
import { getLaboratoryPresentation, selectedReportPhotos } from '@/lib/laboratory-presentation';
import { homeContent } from '@/lib/institutional-content';
import { navigationDestinations } from '@/lib/navigation';
import { searchLocalContent } from '@/lib/search';

const root = resolve(process.cwd(), '..');

describe('infraestrutura documentada no relatório fotográfico do NTC', () => {
  it('distingue seis laboratórios físicos e quatro áreas técnicas', () => {
    expect(physicalLaboratories.map((lab) => lab.code)).toEqual([
      'LATReo',
      'LAMan',
      'LP3D',
      'LEMF',
      'LPCI',
      'LPCII',
    ]);
    expect(physicalLaboratories.map((lab) => lab.equipment.length)).toEqual([19, 17, 9, 8, 6, 8]);
    expect(physicalLaboratories.filter((lab) => lab.pnipe)).toHaveLength(5);
    expect(physicalLaboratories.find((lab) => lab.slug === 'lp3d')?.pnipe).toBeUndefined();
    expect(homeContent.laboratories.map((item) => item.path)).toEqual([
      'analise-termica/',
      'processamento-e-fabricacao/',
      'ensaios-mecanicos/',
      'ensaios-nao-destrutivos/',
    ]);
    expect(commonEquipment).toHaveLength(4);
    expect(specificSoftware).toHaveLength(9);
    for (const lab of physicalLaboratories) {
      expect(new Set(lab.equipment.map((item) => item.item)).size).toBe(lab.equipment.length);
      expect(navigationDestinations.some((item) => item.href === laboratoryHref(lab))).toBe(true);
      expect(
        searchLocalContent(lab.code, 'page').some((item) => item.href === laboratoryHref(lab)),
      ).toBe(true);
    }
  });

  it('preserva a distinção entre aquisição, disponibilidade e equipamento emprestado', () => {
    const laman = physicalLaboratories.find((lab) => lab.slug === 'laman');
    expect(laman?.equipment.find((item) => item.model === 'OKM650')?.year).toBe(2025);
    const lpci = physicalLaboratories.find((lab) => lab.slug === 'lpci');
    expect(lpci?.equipment.find((item) => item.model === 'USC-00')?.notes).toContain('emprestado');
    expect(
      searchLocalContent('OKM650', 'page').some((item) => item.href === '/laboratorios/laman/'),
    ).toBe(true);
  });

  it('limita a apresentação pública a oito fotografias selecionadas', () => {
    expect(selectedReportPhotos).toHaveLength(8);
    expect(new Set(selectedReportPhotos).size).toBe(8);
    for (const lab of physicalLaboratories) {
      const presentation = getLaboratoryPresentation(lab);
      expect(presentation.focus).toHaveLength(3);
      expect(presentation.highlights.length).toBeLessThanOrEqual(4);
      expect(presentation.photos.length).toBeLessThanOrEqual(2);
      expect(presentation.photos.every((id) => lab.photos.some((photo) => photo.id === id))).toBe(
        true,
      );
    }
    const manifest = JSON.parse(
      readFileSync(resolve(root, 'web/tests/fixtures/asset-manifest.json'), 'utf8'),
    ) as { filename: string; sha256?: string }[];
    for (const id of selectedReportPhotos) {
      const path = 'web/public' + reportPhotoPath(id);
      const listed = manifest.some((asset) => asset.filename === path && asset.sha256);
      expect(existsSync(resolve(root, path)), path).toBe(listed);
    }
  });
});

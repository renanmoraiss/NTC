import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  commonEquipment,
  hangarPhotos,
  laboratoryHref,
  physicalLaboratories,
  reportPhotoPath,
  specificSoftware,
} from '@/lib/report-infrastructure';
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
    expect(commonEquipment).toHaveLength(4);
    expect(specificSoftware).toHaveLength(9);
    for (const lab of physicalLaboratories) {
      expect(new Set(lab.equipment.map((item) => item.item)).size).toBe(lab.equipment.length);
      expect(
        homeContent.laboratories.some((item) => '/' + item.path === laboratoryHref(lab)),
      ).toBe(true);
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

  it('exige que as 92 fotografias do relatório estejam incorporadas ao manifesto local', () => {
    const photos = [
      ...hangarPhotos.map((photo) => photo.id),
      ...physicalLaboratories.flatMap((lab) => [
        ...lab.photos.map((photo) => photo.id),
        ...lab.equipment.map((item) => item.photo),
      ]),
      ...commonEquipment.map((item) => item.photo),
    ];
    expect(photos).toHaveLength(92);
    expect(new Set(photos).size).toBe(92);
    const manifest = JSON.parse(
      readFileSync(resolve(root, 'web/tests/fixtures/asset-manifest.json'), 'utf8'),
    ) as { filename: string; sha256?: string }[];
    const missing = photos
      .map((id) => 'web/public' + reportPhotoPath(id))
      .filter(
        (path) =>
          !existsSync(resolve(root, path)) ||
          !manifest.some((asset) => asset.filename === path && asset.sha256),
      );
    expect(
      missing,
      'Importe o pacote de fotografias e atualize o manifesto antes do merge.',
    ).toEqual([]);
  });
});

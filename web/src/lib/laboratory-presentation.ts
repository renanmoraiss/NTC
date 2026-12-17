import type { ReportLaboratory } from './report-infrastructure.ts';

type Presentation = Readonly<{
  shortName: string;
  focus: readonly string[];
  highlights: readonly string[];
  photos: readonly number[];
}>;

export const laboratoryPresentation: Readonly<Record<string, Presentation>> = {
  latreo: {
    shortName: 'Análise térmica e reológica',
    focus: [
      'Caracterização térmica',
      'Reologia de polímeros',
      'Metrologia e controle de qualidade',
    ],
    highlights: [
      'DSC TA Instruments Q20',
      'DMA e TMA',
      'Reômetro AR2000',
      'Medição por coordenadas CNC',
    ],
    photos: [103],
  },
  laman: {
    shortName: 'Manutenção aeronáutica',
    focus: ['Manutenção e reparos', 'Usinagem e preparação de amostras', 'Inspeção não destrutiva'],
    highlights: ['Centro de usinagem OKAMURA OKM650', 'Router CNC', 'Hot bonder para compósitos'],
    photos: [131],
  },
  lp3d: {
    shortName: 'Prototipagem 3D',
    focus: ['Manufatura aditiva FDM e SLA', 'Impressão com fibra contínua', 'Deposição robótica'],
    highlights: [
      'Markforged Mark Two',
      'Phrozen Mega 8K',
      'Célula robótica KUKA',
      'Impressoras desenvolvidas pelo NTC',
    ],
    photos: [156, 157],
  },
  lemf: {
    shortName: 'Ensaios mecânicos e fadiga',
    focus: ['Ensaios estáticos e dinâmicos', 'Vibração e fadiga', 'Monitoramento e inspeção'],
    highlights: [
      'Máquina universal Instron 8801',
      'Ultrassom phased array',
      'Bancada de vibração',
      'Correlação digital de imagens',
    ],
    photos: [170],
  },
  lpci: {
    shortName: 'Processamento de compósitos I',
    focus: ['Enrolamento filamentar', 'Moldagem por compressão', 'RTM Light'],
    highlights: [
      'Enrolamento filamentar F2000',
      'Prensa hidráulica de 100 toneladas',
      'Máquina RTM Light',
    ],
    photos: [185],
  },
  lpcii: {
    shortName: 'Processamento de compósitos II',
    focus: ['Laminação manual', 'Laminação de prepreg', 'Cura fora de autoclave'],
    highlights: ['Estufa de cura', 'Sistema de vácuo', 'Forno a vácuo', 'Armazenamento de prepreg'],
    photos: [196],
  },
};

export function getLaboratoryPresentation(lab: ReportLaboratory): Presentation {
  const presentation = laboratoryPresentation[lab.slug];
  if (!presentation) throw new Error('Apresentação não cadastrada: ' + lab.slug);
  return presentation;
}

export const selectedReportPhotos = [
  78,
  ...Object.values(laboratoryPresentation).flatMap((item) => item.photos),
];

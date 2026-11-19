export type CharacterizationService = {
  title: string;
  description: string;
  techniques: readonly string[];
};

export const characterizationServices: readonly CharacterizationService[] = [
  {
    title: 'Análise Físico-Química',
    description: 'Avaliação das propriedades físicas e químicas dos materiais.',
    techniques: [
      'FTIR',
      'Digestão Ácida',
      'Estereoscopia óptica',
      'Microscopia óptica',
      'Microscopia Eletrônica de Varredura (MEV)',
      'Reometria de torque',
      'Viscosimetria',
    ],
  },
  {
    title: 'Análise Térmica',
    description: 'Avaliação do comportamento dos materiais em função da temperatura.',
    techniques: [
      'Calorimetria Exploratória Diferencial (DSC)',
      'Termogravimetria (TGA)',
      'Análise Dinâmico-mecânica (DMA)',
      'Análise Termomecânica (TMA)',
      'Reometria de Torque',
    ],
  },
  {
    title: 'Análise Mecânica',
    description: 'Avaliação das propriedades mecânicas dos materiais.',
    techniques: ['Tração', 'Compressão', 'Flexão', 'Torção', 'Cisalhamento', 'Fadiga', 'Impacto'],
  },
  {
    title: 'Qualidade e Especificação',
    description: 'Técnicas de identificação de danos e imperfeições nos materiais.',
    techniques: ['Ultrassonografia', 'Líquidos Penetrantes', 'Microscopia óptica e eletrônica'],
  },
];

import type { Metadata } from 'next';
import CuratedPage from '@/components/curated-page';
export const metadata: Metadata = { title: 'Modernização do NTC 2025–2026' };
export default function ModernizationPage() {
  return (
    <CuratedPage
      data={{
        title: 'Modernização do NTC 2025–2026',
        eyebrow: 'Projeto de estruturação e consolidação',
        introduction:
          'Com apoio da FAPEMIG, o Núcleo de Tecnologia em Compósitos da UNIFEI desenvolve ações para ampliar sua infraestrutura e aperfeiçoar a prestação de serviços tecnológicos em materiais e estruturas.',
        sections: [
          {
            title: 'Infraestrutura',
            paragraphs: [
              'O relatório de acompanhamento registra a aquisição de um centro de usinagem CNC de quatro eixos, já utilizado no laboratório, além de recursos de digitalização, modelagem e suporte ao desenvolvimento de peças e dispositivos.',
            ],
          },
          {
            title: 'Qualidade e processos',
            paragraphs: [
              'A consolidação do laboratório inclui estruturação de políticas, procedimentos operacionais, gestão da qualidade e governança, com referência aos requisitos da ABNT NBR ISO/IEC 17025:2017. O processo de acreditação permanecia em preparação no período relatado.',
            ],
          },
          {
            title: 'Atendimento tecnológico',
            paragraphs: [
              'As iniciativas buscam aumentar a capacidade de resposta às demandas de ensaios e desenvolvimento tecnológico de empresas da região e de outros estados brasileiros.',
            ],
          },
          {
            title: 'Status e disponibilidade',
            paragraphs: [
              'Esta apresentação resume o acompanhamento de 2025–2026. Dados de funcionamento, equipamento e oferta de serviços devem ser confirmados pela coordenação antes de publicação definitiva.',
            ],
          },
        ],
        attribution:
          'Relatório de Monitoramento de Metas, projeto APQ00853-25, período 20/09/2025–20/09/2026, especialmente resposta 18 (resultados previstos para divulgação)',
        related: [
          { label: 'Equipamentos', href: '/equipamentos/' },
          { label: 'Projetos', href: '/projetos/' },
          { label: 'Qualidade e imparcialidade', href: '/gestao-da-qualidade/' },
        ],
      }}
    />
  );
}

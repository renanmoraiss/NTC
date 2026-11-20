import type { Metadata } from 'next';
import CuratedPage from '@/components/curated-page';
export const metadata: Metadata = { title: 'Modernização do NTC 2025–2026' };
export default function ModernizationPage() {
  return (
    <CuratedPage
      data={{
        presentation: 'programme',
        title: 'Modernização do NTC 2025–2026',
        eyebrow: 'Projeto de estruturação e consolidação',
        introduction:
          'Com apoio da FAPEMIG, trabalhamos na ampliação da infraestrutura e no aprimoramento dos serviços tecnológicos em materiais e estruturas.',
        sections: [
          {
            title: 'Infraestrutura',
            paragraphs: [
              'A modernização inclui um centro de usinagem CNC de quatro eixos, já utilizado no laboratório, além de recursos de digitalização e modelagem para desenvolver peças e dispositivos.',
            ],
          },
          {
            title: 'Qualidade e processos',
            paragraphs: [
              'Trabalhamos na estruturação de políticas, procedimentos operacionais e práticas de gestão da qualidade, com referência à ABNT NBR ISO/IEC 17025:2017. Em 2026, a acreditação ainda estava em fase de preparação.',
            ],
          },
          {
            title: 'Atendimento tecnológico',
            paragraphs: [
              'Buscamos ampliar a capacidade de atendimento a demandas de ensaios e desenvolvimento tecnológico de empresas de Minas Gerais e de outros estados.',
            ],
          },
          {
            title: 'Status e disponibilidade',
            paragraphs: [
              'Esta página apresenta o andamento do projeto em 2025–2026. Para confirmar o funcionamento de equipamentos e a disponibilidade de serviços, entre em contato com nossa equipe.',
            ],
          },
        ],
      }}
    />
  );
}

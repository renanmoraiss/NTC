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
          'Com apoio da FAPEMIG, ampliamos a infraestrutura laboratorial e aprimoramos os serviços tecnológicos em materiais e estruturas.',
        sections: [
          {
            title: 'Infraestrutura',
            paragraphs: [
              'A modernização inclui um centro de usinagem CNC de quatro eixos, já utilizado no laboratório, além de recursos de digitalização, modelagem e desenvolvimento de peças e dispositivos.',
            ],
          },
          {
            title: 'Qualidade e processos',
            paragraphs: [
              'A consolidação do laboratório inclui estruturação de políticas, procedimentos operacionais, gestão da qualidade e governança, com referência aos requisitos da ABNT NBR ISO/IEC 17025:2017. Em 2026, o processo de acreditação permanecia em preparação.',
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
              'Para confirmar o andamento das atividades e a disponibilidade de equipamentos e serviços, entre em contato com nossa equipe.',
            ],
          },
        ],
      }}
    />
  );
}

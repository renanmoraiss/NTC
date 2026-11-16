import type { Metadata } from 'next';
import CuratedPage from '@/components/curated-page';
export const metadata: Metadata = { title: 'Gestão da Qualidade e Imparcialidade' };
export default function QualityPage() {
  return (
    <CuratedPage
      data={{
        title: 'Gestão da Qualidade e Imparcialidade',
        eyebrow: 'Compromissos institucionais · documentos de 18/10/2026',
        introduction:
          'O NTC orienta suas atividades laboratoriais por princípios de competência técnica, confiabilidade dos resultados, ética, imparcialidade e proteção de informações de clientes.',
        sections: [
          {
            title: 'Política da Qualidade',
            paragraphs: [
              'Os compromissos estabelecidos nos documentos institucionais abrangem métodos adequados, equipamentos controlados, pessoal qualificado, rastreabilidade metrológica e melhoria contínua.',
            ],
            items: [
              'Confiabilidade e validade dos resultados.',
              'Capacitação técnica da equipe.',
              'Tratamento de riscos, não conformidades e ações de melhoria.',
              'Análise dos requisitos e necessidades dos clientes.',
            ],
          },
          {
            title: 'Imparcialidade',
            paragraphs: [
              'As decisões técnicas devem ser fundamentadas em evidências objetivas e não sofrer pressões comerciais, pessoais, financeiras ou institucionais. Possíveis conflitos de interesse devem ser identificados e tratados.',
            ],
          },
          {
            title: 'Confidencialidade',
            paragraphs: [
              'As informações técnicas, comerciais e científicas confiadas ao NTC são tratadas de forma restrita, observando autorizações e obrigações legais. A divulgação de resultados e dados de clientes depende das condições aplicáveis e da autorização pertinente.',
            ],
          },
          {
            title: 'Adequação normativa e acreditação',
            paragraphs: [
              'O relatório de acompanhamento de 2026 registra ações de adequação do sistema de gestão aos requisitos da ABNT NBR ISO/IEC 17025:2017 e preparação para a acreditação. Essa informação não equivale à conclusão do processo nem autoriza apresentar o NTC como laboratório acreditado.',
            ],
          },
        ],
        attribution:
          'NTC–POL–001 Política da Qualidade; NTC–POL–002 Política de Imparcialidade e Confidencialidade, revisão 00 de 18/10/2026; Relatório de Monitoramento de Metas 2025–2026',
        related: [
          { label: 'Como solicitar serviços', href: '/como-solicitar-servicos/' },
          { label: 'Conhecer o NTC', href: '/quem-somos/' },
        ],
      }}
    />
  );
}

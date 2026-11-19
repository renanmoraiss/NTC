import type { Metadata } from 'next';
import CuratedPage from '@/components/curated-page';

export const metadata: Metadata = { title: 'Gestão da Qualidade e Imparcialidade' };

export default function QualityPage() {
  return (
    <CuratedPage
      data={{
        presentation: 'principles',
        title: 'Gestão da Qualidade e Imparcialidade',
        eyebrow: 'Compromissos institucionais e imparcialidade',
        introduction:
          'Nossa gestão prioriza a competência técnica, a confiabilidade dos resultados e a melhoria contínua. A imparcialidade, a ética e a confidencialidade orientam o atendimento e os serviços laboratoriais.',
        sections: [
          {
            title: 'Política da Qualidade',
            paragraphs: [
              'Nossa política de qualidade abrange métodos adequados, controle de equipamentos, qualificação profissional, rastreabilidade metrológica e melhoria contínua.',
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
              'As decisões técnicas devem ser fundamentadas em evidências objetivas, sem pressões comerciais, pessoais, financeiras ou institucionais.',
              'Possíveis conflitos de interesse devem ser identificados e tratados.',
            ],
          },
          {
            title: 'Confidencialidade',
            paragraphs: [
              'As informações técnicas, comerciais e científicas confiadas ao NTC são tratadas de forma restrita, observando autorizações e obrigações legais.',
              'A divulgação de resultados e dados de clientes depende das condições aplicáveis e da autorização pertinente.',
            ],
          },
          {
            title: 'Adequação normativa e acreditação',
            paragraphs: [
              'Em 2026, desenvolvemos ações de adequação do sistema de gestão aos requisitos da ABNT NBR ISO/IEC 17025:2017 e de preparação para a acreditação.',
              'A preparação não representa conclusão do processo nem acreditação concedida.',
            ],
          },
        ],
      }}
    />
  );
}
